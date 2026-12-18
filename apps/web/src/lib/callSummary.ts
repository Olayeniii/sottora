// Summary persistence for a finished call (SPEC §5.3, §9.3).
// The summary response is cached per call in sessionStorage so the
// Summary and Follow-up screens share one model call, and its promises
// are merged into Dexie so Cases and Home see the same record.
import { api } from "./api.js";
import { db, newId } from "./db.js";
import type { SummaryResponse } from "./types.js";

const key = (callId: string) => `sottora-summary-${callId}`;
const inFlight = new Map<string, Promise<SummaryResponse>>();

export function cacheSummary(callId: string, summary: SummaryResponse): void {
  try {
    sessionStorage.setItem(key(callId), JSON.stringify(summary));
  } catch {
    // Storage full or unavailable: the Dexie merge below still lands.
  }
}

export function cachedSummary(callId: string): SummaryResponse | null {
  try {
    const raw = sessionStorage.getItem(key(callId));
    return raw ? (JSON.parse(raw) as SummaryResponse) : null;
  } catch {
    return null;
  }
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 2),
  );
}

function sharedTokenRatio(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.min(ta.size, tb.size);
}

/** Merge a summary response into Dexie: promises, refs, agent names. */
export async function mergeSummary(callId: string, summary: SummaryResponse): Promise<void> {
  const call = await db.calls.get(callId);
  if (!call) return;
  const lines = await db.lines.where("callId").equals(callId).sortBy("t");
  const existing = await db.promises.where("callId").equals(callId).toArray();

  for (const sp of summary.promises) {
    const line = lines[sp.said_at_line];
    const saidAt = line ? call.startedAt + line.t : call.startedAt;
    // A live-captured promise and its summary twin are one promise, even
    // when the wording differs slightly or the agent restated it later.
    const dupe = existing.some(
      (p) =>
        (p.quote === sp.quote && Math.abs(p.saidAt - saidAt) < 2000) ||
        (sharedTokenRatio(p.text, sp.text) >= 0.8 && sharedTokenRatio(p.quote, sp.quote) >= 0.5),
    );
    if (dupe) continue;
    await db.promises.add({
      id: newId(),
      caseId: call.caseId,
      callId,
      text: sp.text,
      quote: sp.quote,
      who: sp.who,
      saidAt,
      dueText: sp.due_text,
      dueISO: sp.due_iso,
      status: "waiting",
      source: "auto",
    });
  }

  const refNumbers = [...new Set([...call.refNumbers, ...summary.ref_numbers])];
  const agentNames = [...new Set([...call.agentNames, ...summary.agent_names])];
  await db.calls.update(callId, {
    refNumbers,
    agentNames,
    endedAt: call.endedAt ?? Date.now(),
  });
}

/**
 * Return the call's summary, computing it once from the stored
 * transcript when no cached copy exists. Safe under StrictMode
 * double-effects: concurrent callers share one request.
 */
export function getOrComputeSummary(callId: string): Promise<SummaryResponse> {
  const cached = cachedSummary(callId);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(callId);
  if (pending) return pending;

  const run = (async () => {
    const call = await db.calls.get(callId);
    if (!call) throw new Error("call_not_found");
    const kase = await db.cases.get(call.caseId);
    const lines = await db.lines.where("callId").equals(callId).sortBy("t");
    if (lines.length === 0) throw new Error("no_transcript");
    const promises = await db.promises.where("callId").equals(callId).toArray();
    const summary = await api.summary({
      goal: kase?.goal ?? "",
      company: kase?.company ?? "",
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
    await db.routeLog.add({
      id: newId(),
      at: summary.meta.at,
      lane: "summary",
      model: summary.meta.model,
      latencyMs: summary.meta.latencyMs,
      ok: true,
      callId,
    });
    cacheSummary(callId, summary);
    await mergeSummary(callId, summary);
    return summary;
  })();

  inFlight.set(callId, run);
  run.finally(() => inFlight.delete(callId)).catch(() => {});
  return run;
}
