import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { db, newId } from "../lib/db";
import type { Case, Category } from "../lib/types";
import Logo from "../components/Logo";
import { Chip, ChipFilter } from "../components/Chip";
import BottomNav from "../components/BottomNav";
import { dueLabel } from "../lib/time";
import { resetSampleData } from "../lib/sampleCall";

const CATEGORIES: { key: Category; label: string }[] = [
  { key: "refund", label: "Refund" },
  { key: "billing", label: "Billing error" },
  { key: "cancellation", label: "Cancellation" },
  { key: "delivery", label: "Late delivery" },
  { key: "other", label: "Something else" },
];

export default function Home() {
  const [company, setCompany] = useState("");
  const [category, setCategory] = useState<Category>("refund");
  const [goal, setGoal] = useState("");
  const navigate = useNavigate();

  const openPromises = useLiveQuery(
    async () => {
      const ps = await db.promises
        .where("status")
        .anyOf("waiting", "broken")
        .toArray();
      const byCase: Record<string, Case | undefined> = {};
      for (const c of await db.cases.toArray()) byCase[c.id] = c;
      return ps
        .sort((a, b) =>
          (a.dueISO ?? "9") < (b.dueISO ?? "9") ? -1 : 1
        )
        .slice(0, 2)
        .map((p) => ({ ...p, company: byCase[p.caseId]?.company ?? "" }));
    },
    [],
    []
  );

  const canStart = useMemo(
    () => company.trim().length > 0 && goal.trim().length > 0,
    [company, goal]
  );

  async function start(source: "live" | "sample") {
    // A fresh sample replaces any earlier sample run, so Home and
    // Cases never stack identical demo cases.
    if (source === "sample") await resetSampleData();
    const caseId = newId();
    const callId = newId();
    const now = Date.now();
    await db.cases.add({
      id: caseId,
      company: source === "sample" ? "Skyline Air" : company.trim(),
      category: source === "sample" ? "refund" : category,
      goal:
        source === "sample"
          ? "Full refund of $240 for cancelled flight"
          : goal.trim(),
      createdAt: now,
      status: "open",
    });
    await db.calls.add({
      id: callId,
      caseId,
      startedAt: now,
      refNumbers: [],
      agentNames: [],
      source,
    });
    navigate(`/live/${callId}`);
  }

  return (
    <div className="flex flex-col min-h-dvh">
      <div className="flex-1 px-5 pt-6 pb-8">
        <header className="flex items-start justify-between">
          <Logo />
          <span className="text-[11px] text-muted mt-2">
            Every promise. On record.
          </span>
        </header>

        <h1 className="mt-6 text-[28px] font-bold leading-tight">
          Who are you calling?
        </h1>

        <label className="block mt-4">
          <span className="sr-only">Company</span>
          <input
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Company name"
            className="w-full h-12 rounded-input bg-surface border border-line px-4 text-[16px] placeholder:text-muted/70 focus:outline-none focus:border-ink"
          />
        </label>

        <h2 className="mt-5 text-[15px] font-semibold text-ink">
          What is it about?
        </h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <ChipFilter
              key={c.key}
              active={category === c.key}
              onClick={() => setCategory(c.key)}
            >
              {c.label}
            </ChipFilter>
          ))}
        </div>

        <label className="block mt-5">
          <span className="sr-only">Goal</span>
          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="What outcome do you want? e.g. full refund of $240"
            rows={3}
            className="w-full min-h-[78px] rounded-input bg-surface border border-line px-4 py-3 text-[15px] placeholder:text-muted/70 resize-none focus:outline-none focus:border-ink"
          />
        </label>

        <button
          type="button"
          disabled={!canStart}
          onClick={() => start("live")}
          className="mt-5 w-full h-[54px] rounded-input bg-persimmon text-ink font-semibold text-[17px] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <MicIcon />
          Start call helper
        </button>

        <p className="mt-3 text-[13px] text-muted leading-snug">
          Put the call on speaker. Sottora listens only while this screen is
          open.{" "}
          <button
            type="button"
            onClick={() => start("sample")}
            className="text-persimmon-text font-medium underline underline-offset-2"
          >
            No call right now? Try a sample call
          </button>
        </p>

        <section className="mt-8">
          <header className="flex items-center justify-between">
            <h2 className="text-[17px] font-bold">Open promises</h2>
            <Link to="/cases" className="text-sm font-medium text-persimmon-text">
              See all
            </Link>
          </header>
          <div className="mt-3 space-y-3">
            {openPromises.length === 0 ? (
              <p className="text-sm text-muted">
                No promises yet. Start a call and Sottora will pin them for you.
              </p>
            ) : (
              openPromises.map((p) => (
                <article
                  key={p.id}
                  className="rounded-card bg-surface border border-line p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">
                        {p.company}
                      </p>
                      <p className="mt-1 text-[15px] font-medium leading-snug">
                        {p.text}
                      </p>
                      <p className="mt-1 text-sm text-muted">
                        {p.who ? `Said by ${p.who}` : "From the call"}
                        {p.dueText ? ` · ${p.dueText}` : ""}
                      </p>
                    </div>
                    <StatusChip status={p.status} dueISO={p.dueISO} />
                  </div>
                  <p className="mt-2 mono-nums text-[11px] text-muted">
                    {dueLabel(p.dueISO, p.dueText)}
                  </p>
                </article>
              ))
            )}
          </div>
        </section>
      </div>

      <BottomNav />
    </div>
  );
}

function StatusChip({
  status,
  dueISO,
}: {
  status: "waiting" | "kept" | "broken";
  dueISO: string | null;
}) {
  if (status === "broken") return <Chip variant="broken">Broken</Chip>;
  if (status === "kept") return <Chip variant="good">Kept</Chip>;
  const due = dueISO
    ? new Date(dueISO + "T23:59:59").getTime() - Date.now()
    : null;
  const soon = due !== null && due <= 1000 * 60 * 60 * 24 * 2;
  return (
    <Chip variant={soon ? "warn" : "neutral"}>
      {soon ? "Due soon" : "Waiting"}
    </Chip>
  );
}

function MicIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="9" y="3" width="6" height="12" rx="3" fill="currentColor" />
      <path
        d="M5 11a7 7 0 0 0 14 0M12 18v3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
