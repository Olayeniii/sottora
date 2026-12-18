import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import BottomNav from "../components/BottomNav";
import { db, getSettings, saveSettings } from "../lib/db";
import type { Settings as S } from "../lib/types";

export default function Settings() {
  const [s, setS] = useState<S | null>(null);

  useEffect(() => {
    getSettings().then(setS);
  }, []);

  if (!s) return null;

  async function update(patch: Partial<S>) {
    await saveSettings(patch);
    setS((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  async function deleteAll() {
    const sure = window.confirm(
      "Delete all cases, calls, promises and the routing log?"
    );
    if (!sure) return;
    await Promise.all([
      db.cases.clear(),
      db.calls.clear(),
      db.lines.clear(),
      db.promises.clear(),
      db.cards.clear(),
      db.routeLog.clear(),
    ]);
    window.location.href = "/";
  }

  return (
    <div className="flex flex-col min-h-dvh">
      <div className="flex-1 px-5 pt-6 pb-8">
        <h1 className="text-[28px] font-bold">Settings</h1>

        <section className="mt-5 rounded-card bg-surface border border-line divide-y divide-line">
          <Row label="Your first name" hint="Used to sign emails">
            <input
              value={s.firstName ?? ""}
              onChange={(e) => update({ firstName: e.target.value })}
              placeholder="e.g. Vickman"
              className="w-40 h-9 rounded-input bg-ivory border border-line px-3 text-sm text-right focus:outline-none focus:border-ink"
            />
          </Row>
          <Row label="ASR source" hint="Fireworks is the default">
            <select
              value={s.asrSource}
              onChange={(e) =>
                update({ asrSource: e.target.value as S["asrSource"] })
              }
              className="h-9 rounded-input bg-ivory border border-line px-2 text-sm"
            >
              <option value="fireworks">Fireworks (default)</option>
              <option value="browser">Browser speech (not Fireworks)</option>
            </select>
          </Row>
          <Row label="Reminders" hint="Nudge me when a promise is due">
            <input
              type="checkbox"
              checked={s.reminders}
              onChange={(e) => update({ reminders: e.target.checked })}
              className="w-5 h-5 accent-persimmon"
            />
          </Row>
        </section>

        <section className="mt-6 rounded-card bg-surface border border-line p-4">
          <Link
            to="/routing"
            className="text-persimmon-text font-medium text-sm"
          >
            How Sottora thinks →
          </Link>
        </section>

        <section className="mt-4">
          <button
            type="button"
            onClick={deleteAll}
            className="w-full h-12 rounded-input border border-persimmon text-persimmon-text font-semibold"
          >
            Delete all data
          </button>
        </section>

        <section className="mt-6 text-sm text-muted leading-relaxed">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink">
            About
          </h2>
          <p className="mt-2">
            Sottora transcribes your call so it can help you. Recording and
            transcription laws differ by country and state. Some places need
            everyone's consent. If unsure, tell the agent you're taking notes.
          </p>
          <p className="mt-2">
            No audio is stored. Cases and promises stay in your browser. Our
            server only relays audio to Fireworks for transcription.
          </p>
        </section>
      </div>
      <BottomNav />
    </div>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between px-4 py-3 gap-4">
      <div className="min-w-0">
        <p className="text-[15px] font-medium">{label}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}
