// Sample call replay (SPEC §11). Feeds a scripted transcript through the
// real pipeline (coach, deep, promise capture, summary) on the script's
// timestamps, so judges see real Nexus calls and real model badges without
// a phone call. Framework-agnostic: the Live screen wires the events to UI.
import { createApi, type ApiClient } from "./api.js";
import type {
  Card,
  Category,
  Line,
  Promise_,
  RouteLog,
  Speaker,
  SummaryResponse,
  TranscriptLine,
} from "./types.js";

export interface SampleLine {
  /** Seconds from call start. */
  t: number;
  speaker: Speaker;
  text: string;
}

export interface SampleCall {
  company: string;
  category: Category;
  goal: string;
  lines: SampleLine[];
}

export interface ReplayEvents {
  onLine?: (line: Line) => void;
  onCard?: (card: Card) => void;
  onPromise?: (promise: Promise_) => void;
  onRoute?: (log: RouteLog) => void;
  onRefNumber?: (ref: string) => void;
  onStatus?: (status: "playing" | "done" | "error", error?: unknown) => void;
}

export interface ReplayOptions {
  /** 1 = real time. Higher replays faster; the pipeline calls stay real. */
  speed?: number;
  api?: ApiClient;
  /** ISO date for due-date resolution; defaults to today. */
  today?: string;
  /** Epoch ms the call is treated as starting at; defaults to now. */
  startedAt?: number;
}

export interface ReplayResult {
  lines: Line[];
  cards: Card[];
  promises: Promise_[];
  refNumbers: string[];
  routeLog: RouteLog[];
  summary: SummaryResponse | null;
}

/** Words that trigger an immediate deep check (SPEC §5.2). */
export const DEEP_TRIGGER_WORDS = [
  "policy",
  "unable",
  "can't",
  "cannot",
  "terms",
  "fee",
  "non-refundable",
  "escalate",
  "supervisor",
  "manager",
  "cancel",
];

export function hasDeepTrigger(text: string): boolean {
  const lower = text.toLowerCase();
  return DEEP_TRIGGER_WORDS.some((w) => lower.includes(w));
}

/** True when a newly extracted promise restates one already captured. */
export function promiseAlreadyCaptured(existing: Promise_[], text: string): boolean {
  const normalize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length > 2),
    );
  const incoming = normalize(text);
  return existing.some((p) => {
    const known = normalize(p.text);
    let shared = 0;
    for (const t of incoming) if (known.has(t)) shared++;
    return shared / Math.max(1, Math.min(incoming.size, known.size)) >= 0.6;
  });
}

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class SampleReplay {
  private stopped = false;
  private coachInFlight = false;
  private coachPending: Line | null = null;

  constructor(
    private sample: SampleCall,
    private events: ReplayEvents = {},
    private options: ReplayOptions = {},
  ) {}

  stop(): void {
    this.stopped = true;
  }

  async start(): Promise<ReplayResult> {
    const api = this.options.api ?? createApi();
    const speed = this.options.speed ?? 1;
    const startedAt = this.options.startedAt ?? Date.now();
    const today = this.options.today ?? new Date(startedAt).toISOString().slice(0, 10);

    const lines: Line[] = [];
    const cards: Card[] = [];
    const promises: Promise_[] = [];
    const refNumbers: string[] = [];
    const routeLog: RouteLog[] = [];
    const shownTitles: string[] = [];
    let lastDeepT = -25;

    const logRoute = (log: RouteLog) => {
      routeLog.push(log);
      this.events.onRoute?.(log);
    };

    const runCoach = async (line: Line): Promise<void> => {
      if (line.text.trim().split(/\s+/).length < 3) return;
      if (this.coachInFlight) {
        this.coachPending = line; // queue only the latest (SPEC §5.2)
        return;
      }
      this.coachInFlight = true;
      try {
        const recent: TranscriptLine[] = lines
          .filter((l) => l.id !== line.id)
          .slice(-8)
          .map((l) => ({ speaker: l.speaker, text: l.text }));
        const res = await api.coach({
          goal: this.sample.goal,
          company: this.sample.company,
          category: this.sample.category,
          today,
          recent,
          newLine: line.text,
          openPromises: promises.map((p) => p.text),
        });
        logRoute({ id: nextId("route"), at: res.meta.at, lane: "coach", model: res.meta.model, latencyMs: res.meta.latencyMs, ok: true });
        if (line.speaker === "unknown" && res.speaker !== "unknown") line.speaker = res.speaker;
        if (res.card && !cards.some((c) => c.say === res.card!.say)) {
          const card: Card = {
            id: nextId("card"),
            callId: "sample",
            t: line.t,
            kind: res.card.kind,
            say: res.card.say,
            why: res.card.why,
            model: res.meta.model,
            latencyMs: res.meta.latencyMs,
          };
          cards.push(card);
          this.events.onCard?.(card);
        }
        if (res.promise && !promiseAlreadyCaptured(promises, res.promise.text)) {
          const promise: Promise_ = {
            id: nextId("promise"),
            caseId: "sample",
            callId: "sample",
            text: res.promise.text,
            quote: res.promise.quote,
            who: res.promise.who,
            saidAt: startedAt + line.t,
            dueText: res.promise.due_text,
            dueISO: res.promise.due_iso,
            status: "waiting",
            source: "auto",
          };
          promises.push(promise);
          this.events.onPromise?.(promise);
        }
        if (res.ref_number && !refNumbers.includes(res.ref_number)) {
          refNumbers.push(res.ref_number);
          this.events.onRefNumber?.(res.ref_number);
        }
      } catch (err) {
        logRoute({ id: nextId("route"), at: Date.now(), lane: "coach", model: "no-response", latencyMs: 0, ok: false });
        this.events.onStatus?.("error", err);
      } finally {
        this.coachInFlight = false;
        const pending = this.coachPending;
        this.coachPending = null;
        if (pending && !this.stopped) await runCoach(pending);
      }
    };

    const runDeep = async (): Promise<void> => {
      const t0 = performance.now();
      try {
        const res = await api.deep({
          goal: this.sample.goal,
          company: this.sample.company,
          lines: lines.slice(-40).map((l) => ({ speaker: l.speaker, text: l.text })),
          shownTitles,
        });
        logRoute({ id: nextId("route"), at: res.meta.at, lane: "deep", model: res.meta.model, latencyMs: res.meta.latencyMs, ok: true });
        for (const item of res.items) {
          if (shownTitles.some((t) => t.toLowerCase() === item.title.toLowerCase())) continue;
          shownTitles.push(item.title);
          const card: Card = {
            id: nextId("card"),
            callId: "sample",
            t: lines.length > 0 ? lines[lines.length - 1].t : 0,
            kind: item.kind,
            title: item.title,
            say: item.say,
            why: item.why,
            model: res.meta.model,
            latencyMs: res.meta.latencyMs,
          };
          cards.push(card);
          this.events.onCard?.(card);
        }
      } catch (err) {
        logRoute({ id: nextId("route"), at: Date.now(), lane: "deep", model: "no-response", latencyMs: Math.round(performance.now() - t0), ok: false });
        this.events.onStatus?.("error", err);
      }
    };

    this.events.onStatus?.("playing");
    let previousT = 0;
    for (const sampleLine of this.sample.lines) {
      if (this.stopped) break;
      await sleep(Math.max(0, ((sampleLine.t - previousT) * 1000) / speed));
      previousT = sampleLine.t;
      if (this.stopped) break;

      const line: Line = {
        id: nextId("line"),
        callId: "sample",
        t: sampleLine.t * 1000,
        speaker: sampleLine.speaker,
        text: sampleLine.text,
      };
      lines.push(line);
      this.events.onLine?.(line);

      await runCoach(line);

      const callSeconds = sampleLine.t;
      if (hasDeepTrigger(sampleLine.text) || callSeconds - lastDeepT >= 25) {
        lastDeepT = callSeconds;
        await runDeep();
      }
    }

    let summary: SummaryResponse | null = null;
    if (!this.stopped && lines.length > 0) {
      try {
        summary = await api.summary({
          goal: this.sample.goal,
          company: this.sample.company,
          lines: lines.map((l) => ({ speaker: l.speaker, text: l.text })),
          promises: promises.map((p) => ({
            text: p.text,
            quote: p.quote,
            who: p.who,
            saidAt: p.saidAt,
            dueText: p.dueText,
            dueISO: p.dueISO,
          })),
        });
        logRoute({ id: nextId("route"), at: summary.meta.at, lane: "summary", model: summary.meta.model, latencyMs: summary.meta.latencyMs, ok: true });
        for (const ref of summary.ref_numbers) {
          if (!refNumbers.includes(ref)) refNumbers.push(ref);
        }
      } catch (err) {
        logRoute({ id: nextId("route"), at: Date.now(), lane: "summary", model: "no-response", latencyMs: 0, ok: false });
        this.events.onStatus?.("error", err);
      }
    }

    this.events.onStatus?.("done");
    return { lines, cards, promises, refNumbers, routeLog, summary };
  }
}
