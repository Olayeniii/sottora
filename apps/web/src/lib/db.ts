import Dexie, { type Table } from "dexie";
import type {
  Case,
  Call,
  Line,
  Promise_,
  Card,
  RouteLog,
  Settings,
} from "./types";

class SottoraDB extends Dexie {
  cases!: Table<Case, string>;
  calls!: Table<Call, string>;
  lines!: Table<Line, string>;
  promises!: Table<Promise_, string>;
  cards!: Table<Card, string>;
  routeLog!: Table<RouteLog, string>;
  settings!: Table<Settings & { id: string }, string>;

  constructor() {
    super("sottora");
    this.version(1).stores({
      cases: "id, status, createdAt, company",
      calls: "id, caseId, startedAt, source",
      lines: "id, callId, t",
      promises: "id, caseId, callId, status, dueISO, saidAt",
      cards: "id, callId, t, kind, done",
      routeLog: "id, at, lane, model, callId",
      settings: "id",
    });
  }
}

export const db = new SottoraDB();

export async function getSettings(): Promise<Settings> {
  const row = await db.settings.get("singleton");
  return (
    row ?? {
      id: "singleton",
      asrSource: "fireworks",
      reminders: true,
    }
  );
}

export async function saveSettings(patch: Partial<Settings>) {
  const current = await getSettings();
  await db.settings.put({ ...current, ...patch, id: "singleton" });
}

export function newId(): string {
  return crypto.randomUUID();
}

// Dev helper: seed two mock cases/promises so Home and Cases render without the server.
// Dev-only — never runs in production builds, so judges and real users start from empty.
export async function seedMockIfEmpty() {
  if (!import.meta.env.DEV) return;
  const count = await db.cases.count();
  if (count > 0) return;
  const now = Date.now();
  const cases: Case[] = [
    {
      id: "c_skyline",
      company: "Skyline Air",
      category: "refund",
      goal: "Full refund of $240 for cancelled flight",
      createdAt: now - 1000 * 60 * 60 * 24 * 2,
      status: "open",
    },
    {
      id: "c_fibernet",
      company: "FiberNet",
      category: "billing",
      goal: "Reverse the $35 late fee from last cycle",
      createdAt: now - 1000 * 60 * 60 * 24 * 6,
      status: "open",
    },
  ];
  const promises: Promise_[] = [
    {
      id: "p_sky_refund",
      caseId: "c_skyline",
      callId: "call_sample",
      text: "Refund of $240 to original card within 7 working days",
      quote:
        "You'll see the two hundred and forty back on your card within seven working days.",
      who: "Mike",
      saidAt: now - 1000 * 60 * 60 * 24 * 2 + 1000 * 60 * 14,
      dueText: "within 7 working days",
      dueISO: new Date(now + 1000 * 60 * 60 * 24 * 5)
        .toISOString()
        .slice(0, 10),
      status: "waiting",
      source: "auto",
    },
    {
      id: "p_fiber_credit",
      caseId: "c_fibernet",
      callId: "call_sample_2",
      text: "$35 credit applied to next invoice",
      quote: "I've applied a thirty-five dollar credit to your next bill.",
      who: "Rhea",
      saidAt: now - 1000 * 60 * 60 * 24 * 6 + 1000 * 60 * 9,
      dueText: "next invoice",
      dueISO: new Date(now - 1000 * 60 * 60 * 24).toISOString().slice(0, 10),
      status: "broken",
      source: "auto",
    },
  ];
  await db.cases.bulkPut(cases);
  await db.promises.bulkPut(promises);
}
