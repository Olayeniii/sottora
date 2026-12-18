import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { api } from "../lib/api";
import { cacheSummary, mergeSummary } from "../lib/callSummary";
import { db, newId } from "../lib/db";
import { SampleReplay } from "../lib/replay";
import { sampleCall } from "../lib/sampleCall";
import type { Card, Line, Promise_ } from "../lib/types";
import CoachCard from "../components/CoachCard";
import PromiseStrip from "../components/PromiseStrip";
import Transcript from "../components/Transcript";

function mmss(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export default function Live() {
  const { callId = "" } = useParams();
  const navigate = useNavigate();
  const [muted, setMuted] = useState(false);
  const [finished, setFinished] = useState(false);
  const [hadError, setHadError] = useState(false);
  const [asrDown, setAsrDown] = useState(false);
  const [markOpen, setMarkOpen] = useState(false);
  const [markText, setMarkText] = useState("");
  const [markDue, setMarkDue] = useState("");
  const replayRef = useRef<SampleReplay | null>(null);
  const startedRef = useRef(false);
  const endingRef = useRef(false);

  const call = useLiveQuery(() => db.calls.get(callId), [callId]);
  const kase = useLiveQuery(
    async () => (call ? db.cases.get(call.caseId) : undefined),
    [call?.caseId],
  );
  const lines = useLiveQuery(
    () => db.lines.where("callId").equals(callId).sortBy("t"),
    [callId],
    [] as Line[],
  );
  const cards = useLiveQuery(
    () => db.cards.where("callId").equals(callId).sortBy("t"),
    [callId],
    [] as Card[],
  );
  const promises = useLiveQuery(
    () => db.promises.where("callId").equals(callId).sortBy("saidAt"),
    [callId],
    [] as Promise_[],
  );

  const isSample = call?.source === "sample";
  const elapsed = lines.length > 0 ? lines[lines.length - 1].t / 1000 : 0;

  // Sample path: run the scripted call through the real pipeline
  // (SPEC §11) and persist every event under this call's ids.
  useEffect(() => {
    if (!call || !isSample || startedRef.current) return;
    startedRef.current = true;
    let cancelled = false;

    void (async () => {
      const existing = await db.lines.where("callId").equals(callId).count();
      if (existing > 0 || cancelled) {
        // Replay already ran (e.g. back navigation): nothing to restart.
        if (existing > 0) setFinished(true);
        return;
      }
      const replay = new SampleReplay(
        sampleCall,
        {
          onLine: (line) => void db.lines.put({ ...line, callId }),
          onCard: (card) => void db.cards.put({ ...card, callId }),
          onPromise: (promise) => {
            void db.promises.put({ ...promise, callId, caseId: call.caseId });
            navigator.vibrate?.(30);
          },
          onRoute: (log) => void db.routeLog.put({ ...log, callId }),
          onRefNumber: (ref) => {
            void (async () => {
              const fresh = await db.calls.get(callId);
              if (fresh && !fresh.refNumbers.includes(ref)) {
                await db.calls.update(callId, {
                  refNumbers: [...fresh.refNumbers, ref],
                });
              }
            })();
          },
          onStatus: (status) => {
            if (status === "error") setHadError(true);
          },
        },
        { speed: 5, startedAt: call.startedAt },
      );
      replayRef.current = replay;
      const result = await replay.start();
      if (cancelled) return;
      if (result.summary) {
        cacheSummary(callId, result.summary);
        await mergeSummary(callId, result.summary);
      }
      await db.calls.update(callId, { endedAt: Date.now() });
      setFinished(true);
    })();

    return () => {
      cancelled = true;
      replayRef.current?.stop();
    };
    // call identity only: rerunning on every Dexie write would restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call?.id, isSample]);

  // Live path honesty check: until the Ears relay lands, say so plainly.
  useEffect(() => {
    if (!call || isSample) return;
    api
      .health()
      .then((h) => setAsrDown(h.asr === "down"))
      .catch(() => setAsrDown(true));
  }, [call?.id, isSample]);

  const hero = useMemo(
    () => [...cards].reverse().find((c) => c.kind === "say" && !c.done),
    [cards],
  );
  const secondary = useMemo(
    () =>
      [...cards]
        .reverse()
        .filter((c) => c.id !== hero?.id && (c.kind !== "say" || c.done))
        .slice(0, 3),
    [cards, hero],
  );
  const lastAgentLine = useMemo(
    () => [...lines].reverse().find((l) => l.speaker === "agent"),
    [lines],
  );

  async function endCall() {
    if (endingRef.current) return;
    endingRef.current = true;
    replayRef.current?.stop();
    await db.calls.update(callId, { endedAt: Date.now() });
    navigate(`/summary/${callId}`);
  }

  async function flipSpeaker(id: string) {
    const line = await db.lines.get(id);
    if (!line) return;
    const next = line.speaker === "you" ? "agent" : "you";
    await db.lines.update(id, { speaker: next, flipped: true });
  }

  async function saveManualPromise() {
    if (!call || !lastAgentLine || !markText.trim()) return;
    await db.promises.add({
      id: newId(),
      caseId: call.caseId,
      callId,
      text: markText.trim(),
      quote: lastAgentLine.text,
      who: call.agentNames[0] ?? null,
      saidAt: call.startedAt + lastAgentLine.t,
      dueText: markDue.trim() || null,
      dueISO: null,
      status: "waiting",
      source: "manual",
    });
    setMarkOpen(false);
    setMarkText("");
    setMarkDue("");
  }

  async function startSampleInstead() {
    const caseId = newId();
    const sampleCallId = newId();
    const now = Date.now();
    await db.cases.add({
      id: caseId,
      company: sampleCall.company,
      category: sampleCall.category,
      goal: sampleCall.goal,
      createdAt: now,
      status: "open",
    });
    await db.calls.add({
      id: sampleCallId,
      caseId,
      startedAt: now,
      refNumbers: [],
      agentNames: [],
      source: "sample",
    });
    navigate(`/live/${sampleCallId}`);
  }

  const displayLines = lines.map((l) => ({
    ...l,
    t: (call?.startedAt ?? 0) + l.t,
  }));

  return (
    <div className="flex flex-col min-h-dvh">
      <div className="flex-1 px-5 pt-5 pb-8">
        <header className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-ink text-ivory px-3 h-8 text-sm font-medium">
            <span className="w-2 h-2 rounded-full bg-persimmon animate-pulse" />
            Live · <span className="mono-nums">{mmss(elapsed)}</span>
          </span>
          <button
            type="button"
            onClick={finished ? () => navigate(`/summary/${callId}`) : endCall}
            className="rounded-full bg-ink text-ivory px-4 h-9 text-sm font-semibold"
          >
            {finished ? "See summary" : "End call"}
          </button>
        </header>

        {isSample && (
          <p className="mt-3 inline-flex rounded-full bg-sand px-3 h-7 items-center text-[11px] font-semibold tracking-[0.1em] text-persimmon-text">
            SAMPLE CALL · REAL MODEL CALLS
          </p>
        )}
        {kase && (
          <p className="mt-3 text-sm text-muted">
            <span className="font-semibold text-ink">{kase.company}</span> ·{" "}
            {kase.goal}
          </p>
        )}

        {hadError && (
          <p className="mt-3 rounded-card bg-broken-tint px-4 py-3 text-sm text-persimmon-text">
            A model call failed just now. Sottora keeps listening and will
            retry on the next line.
          </p>
        )}

        {!isSample && asrDown && (
          <div className="mt-4 rounded-card bg-surface border border-line p-4">
            <p className="text-[15px] font-medium">
              The live microphone relay is not connected yet.
            </p>
            <p className="mt-1 text-sm text-muted">
              The sample call runs the full pipeline with real model calls,
              so you can see coaching, promise capture, and the summary now.
            </p>
            <button
              type="button"
              onClick={startSampleInstead}
              className="mt-3 w-full h-[48px] rounded-input bg-persimmon text-ink font-semibold"
            >
              Try the sample call
            </button>
          </div>
        )}

        <div className="mt-4 space-y-3">
          {muted ? (
            <p className="rounded-card bg-sand px-4 py-3 text-sm text-muted">
              Helper muted. The transcript keeps recording; cards resume when
              you unmute.
            </p>
          ) : hero ? (
            <CoachCard
              card={hero}
              hero
              onDone={() => void db.cards.update(hero.id, { done: true })}
            />
          ) : (
            <p className="text-center text-sm text-muted italic pt-6">
              Listening… tips appear when they'll help.
            </p>
          )}

          {promises.map((p) => (
            <PromiseStrip key={p.id} promise={p} company={kase?.company ?? ""} />
          ))}

          {!muted &&
            secondary.map((c) => (
              <div key={c.id} className={c.done ? "opacity-60" : undefined}>
                <CoachCard card={c} />
              </div>
            ))}
        </div>

        <div className="mt-4">
          <Transcript
            lines={displayLines}
            onFlip={flipSpeaker}
            listening={!finished}
          />
        </div>

        {markOpen && lastAgentLine && (
          <div className="mt-4 rounded-card bg-surface border border-line p-4">
            <h2 className="text-[15px] font-semibold">Mark a promise</h2>
            <blockquote className="mt-2 pl-3 border-l-2 border-promise-border text-sm italic text-ink/80">
              “{lastAgentLine.text}”
            </blockquote>
            <label className="block mt-3">
              <span className="text-sm font-medium">What was promised?</span>
              <input
                value={markText}
                onChange={(e) => setMarkText(e.target.value)}
                placeholder="e.g. Refund of $240 within 7 working days"
                className="mt-1 w-full h-12 rounded-input bg-ivory border border-line px-4 text-[15px] focus:outline-none focus:border-ink"
              />
            </label>
            <label className="block mt-3">
              <span className="text-sm font-medium">Due when? (optional)</span>
              <input
                value={markDue}
                onChange={(e) => setMarkDue(e.target.value)}
                placeholder="e.g. within 7 working days"
                className="mt-1 w-full h-12 rounded-input bg-ivory border border-line px-4 text-[15px] focus:outline-none focus:border-ink"
              />
            </label>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={saveManualPromise}
                disabled={!markText.trim()}
                className="flex-1 h-[48px] rounded-input bg-persimmon text-ink font-semibold disabled:opacity-50"
              >
                Pin promise
              </button>
              <button
                type="button"
                onClick={() => setMarkOpen(false)}
                className="flex-1 h-[48px] rounded-input border border-ink font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {finished && (
          <p className="mt-4 rounded-card bg-good-bg px-4 py-3 text-sm text-good-text font-medium">
            Call complete. The summary has the outcome, the promises, and the
            routing line.
          </p>
        )}
      </div>

      <footer className="sticky bottom-0 bg-ivory px-5 pb-5 pt-2 flex gap-2">
        <button
          type="button"
          disabled={!lastAgentLine}
          onClick={() => {
            setMarkText(lastAgentLine?.text ?? "");
            setMarkOpen(true);
          }}
          className="flex-1 h-[52px] rounded-input border border-ink font-semibold disabled:opacity-40"
        >
          Mark a promise
        </button>
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          className="flex-1 h-[52px] rounded-input bg-ink text-ivory font-semibold"
        >
          {muted ? "Unmute helper" : "Mute helper"}
        </button>
      </footer>
    </div>
  );
}
