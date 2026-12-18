import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../lib/db";
import type { Case, Promise_ } from "../lib/types";
import { Chip, ChipFilter } from "../components/Chip";
import BottomNav from "../components/BottomNav";
import { daysUntil, dueLabel, fmtTime } from "../lib/time";

type Filter = "all" | "open" | "broken" | "kept";

export default function Cases() {
  const [filter, setFilter] = useState<Filter>("all");
  const navigate = useNavigate();

  const rows = useLiveQuery(
    async () => {
      const cases = await db.cases.orderBy("createdAt").reverse().toArray();
      const promises = await db.promises.toArray();
      const byCase: Record<string, Promise_[]> = {};
      for (const p of promises) {
        (byCase[p.caseId] ??= []).push(p);
      }
      return cases.map((c) => {
        const ps = byCase[c.id] ?? [];
        ps.sort((a, b) => b.saidAt - a.saidAt);
        const headline = ps[0];
        const anyBroken = ps.some((p) => p.status === "broken");
        const allKept = ps.length > 0 && ps.every((p) => p.status === "kept");
        const status: "waiting" | "kept" | "broken" = anyBroken
          ? "broken"
          : allKept
            ? "kept"
            : "waiting";
        return { case: c, headline, status };
      });
    },
    [],
    [] as {
      case: Case;
      headline?: Promise_;
      status: "waiting" | "kept" | "broken";
    }[]
  );

  const filtered = useMemo(() => {
    if (filter === "all") return rows;
    if (filter === "open")
      return rows.filter(
        (r) => r.case.status === "open" && r.status === "waiting"
      );
    return rows.filter((r) => r.status === filter);
  }, [rows, filter]);

  return (
    <div className="flex flex-col min-h-dvh">
      <div className="flex-1 px-5 pt-6 pb-8">
        <header className="flex items-center justify-between">
          <h1 className="text-[28px] font-bold">Cases</h1>
          <button
            type="button"
            onClick={() => navigate("/")}
            aria-label="New case"
            className="w-10 h-10 rounded-lg bg-ink text-ivory flex items-center justify-center text-xl font-semibold"
          >
            +
          </button>
        </header>

        <div className="mt-5 flex flex-wrap gap-2">
          {(["all", "open", "broken", "kept"] as Filter[]).map((f) => (
            <ChipFilter
              key={f}
              active={filter === f}
              onClick={() => setFilter(f)}
            >
              {f[0].toUpperCase() + f.slice(1)}
            </ChipFilter>
          ))}
        </div>

        <div className="mt-5 space-y-3">
          {filtered.length === 0 ? (
            <p className="text-sm text-muted">
              Nothing here yet. Start a call from Home to log a case.
            </p>
          ) : (
            filtered.map(({ case: c, headline, status }) => (
              <article
                key={c.id}
                className="rounded-card bg-surface border border-line p-4"
              >
                <header className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[17px] font-bold leading-tight truncate">
                      {c.company}
                    </h2>
                    <p className="text-sm text-muted mt-0.5 truncate">
                      {c.goal}
                    </p>
                  </div>
                  <StatusChip
                    status={status}
                    dueISO={headline?.dueISO ?? null}
                  />
                </header>

                {headline ? (
                  <div className="mt-3">
                    <p className="text-[15px] font-medium leading-snug">
                      {headline.text}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {headline.who ? `${headline.who} · ` : ""}
                      <span className="mono-nums">
                        said at {fmtTime(headline.saidAt)}
                      </span>
                    </p>

                    {status === "waiting" && headline.dueISO && (
                      <WaitingBar dueISO={headline.dueISO} />
                    )}

                    <p className="mt-2 mono-nums text-[11px] text-muted">
                      {dueLabel(headline.dueISO, headline.dueText)}
                    </p>

                    {status === "broken" && (
                      <div className="mt-3">
                        <Link
                          to={`/followup/${headline.callId}?kind=escalate`}
                          className="inline-flex items-center gap-1 rounded-full bg-persimmon text-ink font-semibold px-4 h-9 text-sm"
                        >
                          Escalate →
                        </Link>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-muted italic">
                    No promises captured yet.
                  </p>
                )}
              </article>
            ))
          )}
        </div>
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
  const n = daysUntil(dueISO);
  const soon = n !== null && n <= 2;
  return (
    <Chip variant={soon ? "warn" : "neutral"}>
      {soon ? "Due soon" : "Waiting"}
    </Chip>
  );
}

function WaitingBar({ dueISO }: { dueISO: string }) {
  const n = daysUntil(dueISO) ?? 0;
  const total = 7;
  const pct = Math.max(0, Math.min(100, ((total - n) / total) * 100));
  return (
    <div className="mt-3 h-1.5 rounded-full bg-sand overflow-hidden">
      <div
        className="h-full bg-ink/60"
        style={{ width: `${pct}%` }}
        aria-label={`${n} days left`}
      />
    </div>
  );
}
