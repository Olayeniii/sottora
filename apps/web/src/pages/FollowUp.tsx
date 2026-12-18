import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { api } from "../lib/api";
import { getOrComputeSummary } from "../lib/callSummary";
import { db, getSettings, newId } from "../lib/db";
import type { EmailResponse } from "../lib/types";
import ModelBadge from "../components/ModelBadge";

export default function FollowUp() {
  const { callId = "" } = useParams();
  const [sp] = useSearchParams();
  const kind = sp.get("kind") === "escalate" ? "escalate" : "followup";
  const [tone, setTone] = useState<"polite" | "firm">("polite");
  const [to, setTo] = useState("");
  const [email, setEmail] = useState<EmailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [retry, setRetry] = useState(0);

  const call = useLiveQuery(() => db.calls.get(callId), [callId]);
  const kase = useLiveQuery(
    async () => (call ? db.cases.get(call.caseId) : undefined),
    [call?.caseId],
  );

  useEffect(() => {
    if (!call || !kase) return;
    let cancelled = false;
    setEmail(null);
    setError(null);
    setCopied(false);

    void (async () => {
      try {
        const summary = await getOrComputeSummary(callId);
        const { meta: _meta, ...summaryBody } = summary;
        const settings = await getSettings();
        let brokenPromise;
        if (kind === "escalate") {
          const broken = await db.promises
            .where("callId")
            .equals(callId)
            .filter((p) => p.status === "broken")
            .first();
          if (broken) {
            brokenPromise = {
              text: broken.text,
              quote: broken.quote,
              who: broken.who,
              saidAt: broken.saidAt,
              dueISO: broken.dueISO,
            };
          }
        }
        const res = await api.email({
          kind,
          tone,
          company: kase.company,
          summary: summaryBody,
          firstName: settings.firstName,
          brokenPromise,
        });
        await db.routeLog.add({
          id: newId(),
          at: res.meta.at,
          lane: kind === "escalate" ? "escalate" : "email",
          model: res.meta.model,
          latencyMs: res.meta.latencyMs,
          ok: true,
          callId,
        });
        if (!cancelled) setEmail(res);
      } catch {
        if (!cancelled)
          setError("The email draft could not be generated. Check the connection and retry.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [call?.id, kase?.id, kind, tone, retry]);

  async function copyEmail() {
    if (!email) return;
    await navigator.clipboard.writeText(
      `Subject: ${email.subject}\n\n${email.body}`,
    );
    setCopied(true);
  }

  const mailto = email
    ? `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}`
    : "#";

  return (
    <div className="flex flex-col min-h-dvh">
      <div className="flex-1 px-5 pt-5 pb-8">
        <Link to={`/summary/${callId}`} className="text-sm text-muted">
          ← Back
        </Link>
        <h1 className="mt-4 text-[22px] font-bold">
          {kind === "escalate" ? "Escalation" : "Follow-up"} email
        </h1>
        {kase && <p className="mt-1 text-sm text-muted">To {kase.company}</p>}

        <div className="mt-4 inline-flex rounded-full bg-sand p-1">
          {(["polite", "firm"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTone(t)}
              className={`rounded-full px-4 h-9 text-sm font-semibold ${
                tone === t ? "bg-ink text-ivory" : "text-ink"
              }`}
            >
              {t === "polite" ? "Polite" : "Firm"}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 rounded-card bg-broken-tint px-4 py-3">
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

        {!email && !error && (
          <p className="mt-4 text-sm text-muted">
            Drafting with Nexus Auto…
          </p>
        )}

        {email && (
          <>
            <article className="mt-4 rounded-card bg-surface border border-line p-4">
              <label className="block">
                <span className="text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">
                  To
                </span>
                <input
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder="company email"
                  className="mt-1 w-full h-11 rounded-input bg-ivory border border-line px-3 text-[15px] placeholder:text-muted/70 focus:outline-none focus:border-ink"
                />
              </label>
              <p className="mt-4 text-[15px] font-bold leading-snug">
                {email.subject}
              </p>
              <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-line">
                {email.body}
              </p>
              <div className="mt-4">
                <ModelBadge
                  model={email.meta.model}
                  latencyMs={email.meta.latencyMs}
                />
              </div>
            </article>

            <p className="mt-3 text-sm text-muted">
              Their promises are quoted as captured, with the time they were
              said.
            </p>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={copyEmail}
                className="flex-1 h-[52px] rounded-input border border-ink font-semibold"
              >
                {copied ? "Copied" : "Copy"}
              </button>
              <a
                href={mailto}
                className="flex-1 h-[52px] rounded-input bg-persimmon text-ink font-semibold flex items-center justify-center"
              >
                Open in mail
              </a>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
