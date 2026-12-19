import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { cacheSummary, mergeSummary } from "../lib/callSummary";
import { db, getSettings, newId } from "../lib/db";
import { LivePipeline } from "../lib/livePipeline";
import { SampleReplay } from "../lib/replay";
import { AsrSession, type AsrStatus, type AsrTranscript } from "../audio/useAsr";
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
  const [consent, setConsent] = useState<boolean | null>(null);
  const [asrStatus, setAsrStatus] = useState<AsrStatus>("idle");
  const [asrNote, setAsrNote] = useState<string | undefined>(undefined);
  const [asrSource, setAsrSource] = useState<"fireworks" | "browser">("fireworks");
  const [asrOverride, setAsrOverride] = useState<"fireworks" | "browser" | null>(null);
  const [interims, setInterims] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState(Date.now());
  const [noTranscript, setNoTranscript] = useState(false);
  const replayRef = useRef<SampleReplay | null>(null);
  const pipelineRef = useRef<LivePipeline | null>(null);
  const asrRef = useRef<AsrSession | null>(null);
  const startedRef = useRef(false);
  const liveStartedKeyRef = useRef<string | null>(null);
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
  const elapsed = isSample
    ? lines.length > 0
      ? lines[lines.length - 1].t / 1000
      : 0
    : call
      ? Math.max(0, (nowMs - call.startedAt) / 1000)
      : 0;

  // Live timer ticks on wall clock; the sample keeps script time.
  useEffect(() => {
    if (isSample || finished) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [isSample, finished]);

  // Privacy notice before the first live call (SPEC §10).
  useEffect(() => {
    if (!call || isSample) return;
    try {
      setConsent(localStorage.getItem("sottora-live-consent") === "1");
    } catch {
      setConsent(true);
    }
  }, [call?.id, isSample]);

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

  // Live path: microphone -> ASR relay -> pipeline (SPEC §7). Seeded from
  // Dexie so a refresh mid-call resumes without duplicating lines.
  useEffect(() => {
    if (!call || !kase || isSample || consent !== true || finished) return;
    const key = `${call.id}:${asrOverride ?? "settings"}`;
    if (liveStartedKeyRef.current === key) return;
    liveStartedKeyRef.current = key;
    let cancelled = false;

    void (async () => {
      const settings = await getSettings();
      const source = asrOverride ?? settings.asrSource;
      setAsrSource(source);
      const [seedLines, seedCards, seedPromises] = await Promise.all([
        db.lines.where("callId").equals(callId).sortBy("t"),
        db.cards.where("callId").equals(callId).sortBy("t"),
        db.promises.where("callId").equals(callId).sortBy("saidAt"),
      ]);
      if (cancelled) return;

      const pipeline = new LivePipeline({
        goal: kase.goal,
        company: kase.company,
        category: kase.category,
        startedAt: call.startedAt,
        initial: {
          lines: seedLines,
          cards: seedCards,
          promises: seedPromises,
          refNumbers: call.refNumbers,
          shownTitles: seedCards.map((c) => c.title).filter((t): t is string => Boolean(t)),
        },
        events: {
          onLine: (line) =>
            void (async () => {
              const existing = await db.lines.get(line.id);
              await db.lines.put(
                existing?.flipped
                  ? { ...line, speaker: existing.speaker, flipped: true }
                  : line,
              );
            })(),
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
                await db.calls.update(callId, { refNumbers: [...fresh.refNumbers, ref] });
              }
            })();
          },
          onSpeaker: (lineId, speaker) => {
            void (async () => {
              const existing = await db.lines.get(lineId);
              if (existing && !existing.flipped) {
                await db.lines.update(lineId, { speaker });
              }
            })();
          },
          onStatus: (status) => {
            if (status === "error") setHadError(true);
          },
        },
      });
      pipeline.setMuted(muted);
      pipelineRef.current = pipeline;

      const onTranscript = (t: AsrTranscript) => {
        if (!t.isFinal) {
          setInterims((prev) => ({ ...prev, [t.id]: t.text }));
          return;
        }
        setInterims((prev) => {
          const next = { ...prev };
          delete next[t.id];
          return next;
        });
        pipeline.addFinalLine({
          id: `live-${callId}-${t.id}`,
          callId,
          t:
            typeof t.start === "number" && Number.isFinite(t.start)
              ? Math.round(t.start * 1000)
              : Date.now() - call.startedAt,
          speaker: "unknown",
          text: t.text,
        });
      };

      const asr = new AsrSession({
        source,
        lang: "en",
        onTranscript,
        onStatus: (status, note) => {
          setAsrStatus(status);
          setAsrNote(note);
          setAsrDown(status === "down" || status === "error");
        },
      });
      asrRef.current = asr;
      await asr.start();
    })();

    return () => {
      cancelled = true;
    };
    // muted is applied via toggleMute; restarting ASR on mute would drop audio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call?.id, kase?.id, isSample, consent, asrOverride, finished]);

  // Stop capture and the pipeline when leaving the screen.
  useEffect(() => {
    return () => {
      void asrRef.current?.stop();
      pipelineRef.current?.stop();
    };
  }, []);

  async function useBrowserSpeech() {
    await asrRef.current?.stop();
    pipelineRef.current?.stop();
    liveStartedKeyRef.current = null;
    setAsrDown(false);
    setAsrOverride("browser");
  }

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
  const markLine = lastAgentLine ?? (lines.length > 0 ? lines[lines.length - 1] : undefined);

  function toggleMute() {
    setMuted((m) => {
      pipelineRef.current?.setMuted(!m);
      return !m;
    });
  }

  async function endCall() {
    if (endingRef.current) return;
    endingRef.current = true;
    if (isSample) {
      replayRef.current?.stop();
      await db.calls.update(callId, { endedAt: Date.now() });
      navigate(`/summary/${callId}`);
      return;
    }
    await asrRef.current?.stop();
    const pipeline = pipelineRef.current;
    const summary = pipeline ? await pipeline.finish() : null;
    const captured = pipeline ? pipeline.lineCount : lines.length;
    await db.calls.update(callId, { endedAt: Date.now() });
    if (captured === 0) {
      setNoTranscript(true);
      setFinished(true);
      endingRef.current = false;
      return;
    }
    if (summary) {
      cacheSummary(callId, summary);
      await mergeSummary(callId, summary);
    }
    navigate(`/summary/${callId}`);
  }

  async function flipSpeaker(id: string) {
    const line = await db.lines.get(id);
    if (!line) return;
    const next = line.speaker === "you" ? "agent" : "you";
    await db.lines.update(id, { speaker: next, flipped: true });
  }

  async function saveManualPromise() {
    if (!call || !markLine || !markText.trim()) return;
    await db.promises.add({
      id: newId(),
      caseId: call.caseId,
      callId,
      text: markText.trim(),
      quote: markLine.text,
      who: call.agentNames[0] ?? null,
      saidAt: call.startedAt + markLine.t,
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
            onClick={finished && !noTranscript ? () => navigate(`/summary/${callId}`) : endCall}
            className="rounded-full bg-ink text-ivory px-4 h-9 text-sm font-semibold"
          >
            {finished && !noTranscript ? "See summary" : "End call"}
          </button>
        </header>

        {isSample && (
          <p className="mt-3 inline-flex rounded-full bg-sand px-3 h-7 items-center text-[11px] font-semibold tracking-[0.1em] text-persimmon-text">
            SAMPLE CALL · REAL MODEL CALLS
          </p>
        )}
        {!isSample && asrSource === "browser" && (
          <p className="mt-3 inline-flex rounded-full bg-sand px-3 h-7 items-center text-[11px] font-semibold tracking-[0.1em] text-persimmon-text">
            BROWSER SPEECH · NOT FIREWORKS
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

        {!isSample && consent === false && (
          <div className="mt-4 rounded-card bg-surface border border-line p-4">
            <p className="text-[15px] font-semibold">Before your first live call</p>
            <p className="mt-2 text-sm text-muted leading-relaxed">
              Sottora transcribes your call so it can help you. Recording and
              transcription laws differ by country and state. Some places need
              everyone's consent. If unsure, tell the agent you're taking notes.
            </p>
            <p className="mt-2 text-sm text-muted leading-relaxed">
              No audio is stored. Transcripts, cases and promises stay in your
              browser. Our server only relays audio to Fireworks for
              transcription and sends text to Fireworks models. It keeps no
              copy. The cards are suggestions, not legal advice.
            </p>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.setItem("sottora-live-consent", "1");
                } catch {
                  // Storage unavailable; consent still applies to this call.
                }
                setConsent(true);
              }}
              className="mt-3 w-full h-[48px] rounded-input bg-persimmon text-ink font-semibold"
            >
              I understand
            </button>
          </div>
        )}

        {!isSample && asrStatus === "reconnecting" && (
          <p className="mt-3 rounded-card bg-sand px-4 py-3 text-sm text-muted">
            Reconnecting… your transcript so far is safe.
          </p>
        )}

        {!isSample && asrDown && lines.length === 0 && (
          <div className="mt-4 rounded-card bg-surface border border-line p-4">
            <p className="text-[15px] font-medium">
              {asrNote ?? "The live microphone relay is not connected yet."}
            </p>
            <p className="mt-1 text-sm text-muted">
              The sample call runs the full pipeline with real model calls,
              so you can see coaching, promise capture, and the summary now.
            </p>
            {asrSource === "fireworks" && (
              <button
                type="button"
                onClick={useBrowserSpeech}
                className="mt-3 w-full h-[48px] rounded-input border border-ink font-semibold"
              >
                Use browser speech instead
              </button>
            )}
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
          {Object.entries(interims).map(([id, text]) => (
            <p key={id} className="mt-2 px-1 text-sm text-muted italic">
              {text}…
            </p>
          ))}
        </div>

        {markOpen && markLine && (
          <div className="mt-4 rounded-card bg-surface border border-line p-4">
            <h2 className="text-[15px] font-semibold">Mark a promise</h2>
            <blockquote className="mt-2 pl-3 border-l-2 border-promise-border text-sm italic text-ink/80">
              “{markLine.text}”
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

        {finished && !noTranscript && (
          <p className="mt-4 rounded-card bg-good-bg px-4 py-3 text-sm text-good-text font-medium">
            Call complete. The summary has the outcome, the promises, and the
            routing line.
          </p>
        )}
        {finished && noTranscript && (
          <div className="mt-4 rounded-card bg-surface border border-line p-4">
            <p className="text-[15px] font-medium">
              No transcript captured yet. Check the microphone and try again.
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
      </div>

      <footer className="sticky bottom-0 bg-ivory px-5 pb-5 pt-2 flex gap-2">
        <button
          type="button"
          disabled={!markLine}
          onClick={() => {
            setMarkText(markLine?.text ?? "");
            setMarkOpen(true);
          }}
          className="flex-1 h-[52px] rounded-input border border-ink font-semibold disabled:opacity-40"
        >
          Mark a promise
        </button>
        <button
          type="button"
          onClick={toggleMute}
          className="flex-1 h-[52px] rounded-input bg-ink text-ivory font-semibold"
        >
          {muted ? "Unmute helper" : "Mute helper"}
        </button>
      </footer>
    </div>
  );
}
