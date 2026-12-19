// Live-call pipeline (SPEC §5, §7.3). Streamed final transcript lines run
// through the same coach/deep/promise/summary lanes as the sample replay,
// with the same queueing rules: coach debounced 600 ms per final line,
// latest-wins while a coach call is in flight, deep on trigger words or
// every 25 s of call time. Framework-agnostic and Dexie-free like
// replay.ts; the Live screen wires events to storage and UI.
import { createApi, type ApiClient } from "./api.js";
import { hasDeepTrigger, promiseAlreadyCaptured, type ReplayEvents } from "./replay.js";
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

export interface LivePipelineEvents extends ReplayEvents {
  onSpeaker?: (lineId: string, speaker: Speaker) => void;
}

export interface LivePipelineOptions {
  goal: string;
  company: string;
  category: Category;
  startedAt: number;
  events?: LivePipelineEvents;
  api?: ApiClient;
  today?: string;
  initial?: {
    lines: Line[];
    cards: Card[];
    promises: Promise_[];
    refNumbers: string[];
    shownTitles: string[];
  };
}

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

export class LivePipeline {
  private lines: Line[] = [];
  private cards: Card[] = [];
  private promises: Promise_[] = [];
  private refNumbers: string[] = [];
  private shownTitles: string[] = [];
  private lastDeepSeconds = -25;
  private coachInFlight = false;
  private coachPending: Line | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private muted = false;
  private stopped = false;
  private deepInFlight = false;

  constructor(private options: LivePipelineOptions) {
    if (options.initial) {
      this.lines = [...options.initial.lines];
      this.cards = [...options.initial.cards];
      this.promises = [...options.initial.promises];
      this.refNumbers = [...options.initial.refNumbers];
      this.shownTitles = [...options.initial.shownTitles];
      const last = this.lines[this.lines.length - 1];
      if (last) this.lastDeepSeconds = last.t / 1000;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  stop(): void {
    this.stopped = true;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
  }

  get lineCount(): number {
    return this.lines.length;
  }

  private get api(): ApiClient {
    return this.options.api ?? createApi();
  }

  private get events(): LivePipelineEvents {
    return this.options.events ?? {};
  }

  private get today(): string {
    return this.options.today ?? new Date(this.options.startedAt).toISOString().slice(0, 10);
  }

  private logRoute(log: RouteLog) {
    this.events.onRoute?.(log);
  }

  /** Record one final transcript line and run the lanes for it. */
  addFinalLine(line: Line): void {
    const existing = this.lines.findIndex((l) => l.id === line.id);
    if (existing >= 0) this.lines[existing] = line;
    else this.lines.push(line);
    this.events.onLine?.(line);
    if (this.stopped || this.muted) return;

    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.runCoach(line);
    }, 600);

    const callSeconds = line.t / 1000;
    if (hasDeepTrigger(line.text) || callSeconds - this.lastDeepSeconds >= 25) {
      this.lastDeepSeconds = callSeconds;
      void this.runDeep();
    }
  }

  private async runCoach(line: Line): Promise<void> {
    if (this.stopped || this.muted) return;
    if (line.text.trim().split(/\s+/).length < 3) return;
    if (this.coachInFlight) {
      this.coachPending = line;
      return;
    }
    this.coachInFlight = true;
    try {
      const recent: TranscriptLine[] = this.lines
        .filter((l) => l.id !== line.id)
        .slice(-8)
        .map((l) => ({ speaker: l.speaker, text: l.text }));
      const res = await this.api.coach({
        goal: this.options.goal,
        company: this.options.company,
        category: this.options.category,
        today: this.today,
        recent,
        newLine: line.text,
        openPromises: this.promises.map((p) => p.text),
      });
      this.logRoute({
        id: nextId("route"),
        at: res.meta.at,
        lane: "coach",
        model: res.meta.model,
        latencyMs: res.meta.latencyMs,
        ok: true,
      });
      if (line.speaker === "unknown" && res.speaker !== "unknown") {
        // Continuity guard: speech recognition splits one utterance
        // across lines. A line that continues the previous line (close
        // in time, previous line not sentence-final, or starts
        // lowercase) keeps the previous speaker; the coach model alone
        // flips mid-sentence too easily.
        const idx = this.lines.findIndex((l) => l.id === line.id);
        const prev = idx > 0 ? this.lines[idx - 1] : undefined;
        const continues =
          prev !== undefined &&
          prev.speaker !== "unknown" &&
          line.t - prev.t < 4000 &&
          (!/[.?!]["']?\s*$/.test(prev.text.trim()) ||
            /^[a-z]/.test(line.text.trim()));
        line.speaker = continues ? prev.speaker : res.speaker;
        this.events.onSpeaker?.(line.id, line.speaker);
      }
      if (res.card && !this.cards.some((c) => c.say === res.card!.say)) {
        const card: Card = {
          id: nextId("card"),
          callId: line.callId,
          t: line.t,
          kind: res.card.kind,
          say: res.card.say,
          why: res.card.why,
          model: res.meta.model,
          latencyMs: res.meta.latencyMs,
        };
        this.cards.push(card);
        this.events.onCard?.(card);
      }
      if (res.promise && !promiseAlreadyCaptured(this.promises, res.promise.text)) {
        const promise: Promise_ = {
          id: nextId("promise"),
          caseId: "",
          callId: line.callId,
          text: res.promise.text,
          quote: res.promise.quote,
          who: res.promise.who,
          saidAt: this.options.startedAt + line.t,
          dueText: res.promise.due_text,
          dueISO: res.promise.due_iso,
          status: "waiting",
          source: "auto",
        };
        this.promises.push(promise);
        this.events.onPromise?.(promise);
      }
      if (res.ref_number && !this.refNumbers.includes(res.ref_number)) {
        this.refNumbers.push(res.ref_number);
        this.events.onRefNumber?.(res.ref_number);
      }
    } catch (err) {
      this.logRoute({
        id: nextId("route"),
        at: Date.now(),
        lane: "coach",
        model: "no-response",
        latencyMs: 0,
        ok: false,
      });
      this.events.onStatus?.("error", err);
    } finally {
      this.coachInFlight = false;
      const pending = this.coachPending;
      this.coachPending = null;
      if (pending && !this.stopped) await this.runCoach(pending);
    }
  }

  private async runDeep(): Promise<void> {
    if (this.stopped || this.muted || this.deepInFlight) return;
    this.deepInFlight = true;
    const t0 = performance.now();
    try {
      const res = await this.api.deep({
        goal: this.options.goal,
        company: this.options.company,
        lines: this.lines.slice(-40).map((l) => ({ speaker: l.speaker, text: l.text })),
        shownTitles: this.shownTitles,
      });
      this.logRoute({
        id: nextId("route"),
        at: res.meta.at,
        lane: "deep",
        model: res.meta.model,
        latencyMs: res.meta.latencyMs,
        ok: true,
      });
      for (const item of res.items) {
        if (this.shownTitles.some((t) => t.toLowerCase() === item.title.toLowerCase())) continue;
        this.shownTitles.push(item.title);
        const card: Card = {
          id: nextId("card"),
          callId: this.lines.length > 0 ? this.lines[this.lines.length - 1].callId : "",
          t: this.lines.length > 0 ? this.lines[this.lines.length - 1].t : 0,
          kind: item.kind,
          title: item.title,
          say: item.say,
          why: item.why,
          model: res.meta.model,
          latencyMs: res.meta.latencyMs,
        };
        this.cards.push(card);
        this.events.onCard?.(card);
      }
    } catch (err) {
      this.logRoute({
        id: nextId("route"),
        at: Date.now(),
        lane: "deep",
        model: "no-response",
        latencyMs: Math.round(performance.now() - t0),
        ok: false,
      });
      this.events.onStatus?.("error", err);
    } finally {
      this.deepInFlight = false;
    }
  }

  /** Run the summary lane over the recorded call. Null when no lines. */
  async finish(): Promise<SummaryResponse | null> {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    // Let an in-flight coach call land so its promise is on record.
    while (this.coachInFlight) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (this.lines.length === 0) return null;
    try {
      const summary = await this.api.summary({
        goal: this.options.goal,
        company: this.options.company,
        lines: this.lines.map((l) => ({ speaker: l.speaker, text: l.text })),
        promises: this.promises.map((p) => ({
          text: p.text,
          quote: p.quote,
          who: p.who,
          saidAt: p.saidAt,
          dueText: p.dueText,
          dueISO: p.dueISO,
        })),
      });
      this.logRoute({
        id: nextId("route"),
        at: summary.meta.at,
        lane: "summary",
        model: summary.meta.model,
        latencyMs: summary.meta.latencyMs,
        ok: true,
      });
      for (const ref of summary.ref_numbers) {
        if (!this.refNumbers.includes(ref)) {
          this.refNumbers.push(ref);
          this.events.onRefNumber?.(ref);
        }
      }
      return summary;
    } catch (err) {
      this.logRoute({
        id: nextId("route"),
        at: Date.now(),
        lane: "summary",
        model: "no-response",
        latencyMs: 0,
        ok: false,
      });
      this.events.onStatus?.("error", err);
      return null;
    }
  }
}
