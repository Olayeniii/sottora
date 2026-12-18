import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router-dom";
import { db } from "../lib/db";
import BottomNav from "../components/BottomNav";

const CLOSED = /claude|gpt|^o\d|gemini/i;

export default function Routing() {
  const log = useLiveQuery(
    async () => db.routeLog.orderBy("at").reverse().limit(50).toArray(),
    [],
    []
  );
  const all = useLiveQuery(async () => db.routeLog.toArray(), [], []);

  const byModel: Record<string, number> = {};
  const laneLatencies: Record<string, number[]> = {};
  let openOnly = true;
  for (const r of all) {
    byModel[r.model] = (byModel[r.model] ?? 0) + 1;
    (laneLatencies[r.lane] ??= []).push(r.latencyMs);
    if (CLOSED.test(r.model)) openOnly = false;
  }

  function stats(xs: number[]): { median: number; p90: number } {
    if (xs.length === 0) return { median: 0, p90: 0 };
    const s = [...xs].sort((a, b) => a - b);
    const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    return { median: q(0.5), p90: q(0.9) };
  }

  return (
    <div className="flex flex-col min-h-dvh">
      <div className="flex-1 px-5 pt-6 pb-8">
        <Link to="/settings" className="text-sm text-muted">
          ← Back
        </Link>
        <h1 className="mt-3 text-[22px] font-bold">How Sottora thinks</h1>
        <p className="mt-1 text-sm text-muted">
          Every tip came from Nexus Auto on open-weight models. Here's each
          model it picked and how fast.
        </p>

        <section className="mt-4 rounded-card bg-surface border border-line p-4">
          <p className="mono-nums text-sm">
            {all.length} model calls · open-weight only {openOnly ? "✓" : "✗"}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.entries(byModel).map(([m, n]) => (
              <span
                key={m}
                className="mono-nums text-[12px] bg-sand rounded-full px-3 h-7 inline-flex items-center"
              >
                {m} ×{n}
              </span>
            ))}
            {Object.keys(byModel).length === 0 && (
              <span className="text-sm text-muted">No calls yet.</span>
            )}
          </div>
        </section>

        <section className="mt-4 rounded-card bg-surface border border-line p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            Latency by lane
          </h2>
          <ul className="mt-2 space-y-1 mono-nums text-sm">
            {(["coach", "deep", "summary", "email", "escalate"] as const).map(
              (lane) => {
                const s = stats(laneLatencies[lane] ?? []);
                return (
                  <li key={lane} className="flex justify-between">
                    <span>{lane}</span>
                    <span className="text-muted">
                      median {s.median} ms · p90 {s.p90} ms
                    </span>
                  </li>
                );
              }
            )}
          </ul>
        </section>

        <section className="mt-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            Latest 50 calls
          </h2>
          <ul className="mt-2 divide-y divide-line rounded-card bg-surface border border-line overflow-hidden">
            {log.map((r) => (
              <li
                key={r.id}
                className="px-3 py-2 flex justify-between mono-nums text-[12px]"
              >
                <span>
                  {r.lane} · {r.model}
                </span>
                <span className="text-muted">
                  {r.latencyMs} ms {r.ok ? "" : "· err"}
                </span>
              </li>
            ))}
            {log.length === 0 && (
              <li className="px-3 py-3 text-sm text-muted">
                No calls logged yet.
              </li>
            )}
          </ul>
        </section>
      </div>
      <BottomNav />
    </div>
  );
}
