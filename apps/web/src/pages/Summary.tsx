import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { getOrComputeSummary } from "../lib/callSummary";
import { db } from "../lib/db";
import { dueLabel, fmtDate, fmtTime } from "../lib/time";
import type { Promise_, RouteLog, SummaryResponse } from "../lib/types";
import { Chip } from "../components/Chip";

const CLOSED = /claude|gpt|^o\d|gemini/i;

const OUTCOME_CHIP: Record<
  SummaryResponse["outcome_kind"],
  { label: string; variant: "good" | "warn" | "broken" | "neutral" }
> = {
  agreed: { label: "Agreed", variant: "good" },
  partial: { label: "Partly agreed", variant: "warn" },
  refused: { label: "Refused", variant: "broken" },
  unclear: { label: "Unclear", variant: "neutral" },
};

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function durationLabel(startedAt: number, endedAt?: number, lastLineMs = 0): string {
  // Prefer the transcript's own span: a sample replay runs faster than
  // real time, so wall clock would understate the call's length.
  const secs = Math.max(
    Math.round(lastLineMs / 1000),
    endedAt ? Math.round((endedAt - startedAt) / 1000) : 0,
  );
  if (secs <= 0) return "";
  return secs >= 60 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${secs}s`;
}

export default function Summary() {
  const { callId = "" } = useParams();
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  const call = useLiveQuery(() => db.calls.get(callId), [callId]);
  const kase = useLiveQuery(
    async () => (call ? db.cases.get(call.caseId) : undefined),
    [call?.caseId],
  );
  const lineCount = useLiveQuery(
    () => db.lines.where("callId").equals(callId).count(),
    [callId],
    0,
  );
  const lastLineT = useLiveQuery(
    async () => {
      const last = await db.lines
        .where("callId")
        .equals(callId)
        .sortBy("t")
        .then((ls) => ls[ls.length - 1]);
      return last?.t ?? 0;
    },
    [callId],
    0,
  );
  const promises = useLiveQuery(
    () => db.promises.where("callId").equals(callId).sortBy("saidAt"),
    [callId],
    [] as Promise_[],
  );
  const routeLog = useLiveQuery(
    () => db.routeLog.where("callId").equals(callId).toArray(),
    [callId],
    [] as RouteLog[],
  );

  useEffect(() => {
    if (!call || lineCount === 0) return;
    let cancelled = false;
    setError(null);
    getOrComputeSummary(callId)
      .then((s) => {
        if (!cancelled) setSummary(s);
      })
      .catch(() => {
        if (!cancelled)
          setError("The summary could not be generated. Check the connection and retry.");
      });
    return () => {
      cancelled = true;
    };
  }, [call?.id, lineCount, retry]);

  const okCalls = routeLog.filter((r) => r.ok);
  const openOnly = okCalls.every((r) => !CLOSED.test(r.model));
  const refs = summary?.ref_numbers.length
    ? summary.ref_numbers
    : (call?.refNumbers ?? []);

  return (
    <div className="flex flex-col min-h-dvh">
      <div className="flex-1 px-5 pt-5 pb-8">
        <Link to="/" className="text-sm text-muted">
          ← Back
        </Link>
        <h1 className="mt-4 text-[22px] font-bold">Call summary</h1>

        {call && lineCount === 0 && (
          <p className="mt-3 text-sm text-muted">
            No transcript was recorded for this call, so there is nothing to
            summarise yet. Start a call from Home, or try the sample call.
          </p>
        )}

        {lineCount > 0 && !summary && !error && (
          <p className="mt-3 text-sm text-muted">
            Summarising the call with Nexus Auto…
          </p>
        )}

        {error && (
          <div className="mt-3 rounded-card bg-broken-tint px-4 py-3">
            <p className="text-sm text-persimmon-text">{error}</p>
            <button
              type="button"
              onClick={() => setRetry((r) => r + 1)}
              className="mt-2 rounded-full bg-ink text-ivory px-4 h-9 text-sm font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {summary && kase && call && (
          <>
            <h2 className="mt-4 text-[24px] font-bold leading-tight">
              {kase.company}
            </h2>
            <p className="mt-1 text-sm text-muted mono-nums">
              {fmtDate(call.startedAt)} · {fmtTime(call.startedAt)}
              {durationLabel(call.startedAt, call.endedAt, lastLineT)
                ? ` · ${durationLabel(call.startedAt, call.endedAt, lastLineT)}`
                : ""}
              {refs.length > 0 ? ` · Ref ${refs.join(", ")}` : ""}
            </p>

            <div className="mt-3 flex items-center gap-2">
              <Chip variant={OUTCOME_CHIP[summary.outcome_kind].variant}>
                {OUTCOME_CHIP[summary.outcome_kind].label}
              </Chip>
            </div>
            <p className="mt-2 text-[15px] leading-snug">{summary.outcome}</p>
            {summary.next_step && (
              <p className="mt-2 text-sm text-muted">
                Next step: {summary.next_step}
              </p>
            )}

            <section className="mt-6">
              <h3 className="text-[17px] font-bold">
                Promises they made ({promises.length})
              </h3>
              <div className="mt-3 space-y-3">
                {promises.length === 0 && (
                  <p className="text-sm text-muted">
                    No promises were captured on this call.
                  </p>
                )}
                {promises.map((p) => (
                  <article
                    key={p.id}
                    className="rounded-card bg-surface border border-line p-4"
                  >
                    <p className="text-[15px] font-medium leading-snug">
                      {p.text}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {p.who ? `${p.who} · ` : ""}
                      <span className="mono-nums">
                        said at {fmtTime(p.saidAt)}
                      </span>
                    </p>
                    <blockquote className="mt-2 pl-3 border-l-2 border-promise-border text-sm italic text-ink/80">
                      “{p.quote}”
                    </blockquote>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-sm font-semibold">
                        {dueLabel(p.dueISO, p.dueText)}
                      </span>
                      <Chip
                        variant={
                          p.status === "broken"
                            ? "broken"
                            : p.status === "kept"
                              ? "good"
                              : "neutral"
                        }
                      >
                        {p.status === "broken"
                          ? "Broken"
                          : p.status === "kept"
                            ? "Kept"
                            : "Waiting"}
                      </Chip>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {summary.watch.length > 0 && (
              <section className="mt-6">
                <h3 className="text-[17px] font-bold">Worth watching</h3>
                <div className="mt-3 space-y-3">
                  {summary.watch.map((w, i) => (
                    <article
                      key={i}
                      className="rounded-card bg-surface border border-promise-border p-4"
                    >
                      <p className="text-[15px] leading-snug">{w}</p>
                    </article>
                  ))}
                </div>
              </section>
            )}

            <p className="mt-6 mono-nums text-[12px] text-muted">
              {okCalls.length} model calls · median{" "}
              {median(okCalls.map((r) => r.latencyMs))} ms · open-weight
              only {openOnly ? "✓" : "✗"}
            </p>
          </>
        )}
      </div>

      {summary && (
        <footer className="sticky bottom-0 bg-ivory px-5 pb-5 pt-2">
          <Link
            to={`/followup/${callId}`}
            className="flex items-center justify-center w-full h-[54px] rounded-input bg-persimmon text-ink font-semibold text-[17px]"
          >
            Draft follow-up email
          </Link>
        </footer>
      )}
    </div>
  );
}
