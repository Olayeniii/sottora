// The bundled sample call (SPEC §11). Single source of truth stays
// samples/skyline-air.json at the repo root; this re-exports it typed
// for the Live screen's replay wiring.
import sampleJson from "../../../../samples/skyline-air.json";
import type { SampleCall } from "./replay.js";
import { db } from "./db.js";

export const sampleCall = sampleJson as SampleCall;

/**
 * Remove every earlier sample run (its case, call, lines, cards,
 * promises, and routing rows) before a fresh sample starts. The
 * sample is a demo fixture: rerunning it replaces the previous run
 * instead of stacking identical Skyline Air cases and duplicate
 * open-promise cards on Home. Real (live) calls are never touched;
 * a case is deleted only once no calls remain under it.
 */
export async function resetSampleData(): Promise<void> {
  const sampleCalls = await db.calls.where("source").equals("sample").toArray();
  if (sampleCalls.length === 0) return;
  const callIds = sampleCalls.map((c) => c.id);
  const caseIds = [...new Set(sampleCalls.map((c) => c.caseId))];

  await db.transaction(
    "rw",
    [db.cases, db.calls, db.lines, db.promises, db.cards, db.routeLog],
    async () => {
      for (const callId of callIds) {
        await db.lines.where("callId").equals(callId).delete();
        await db.cards.where("callId").equals(callId).delete();
        await db.promises.where("callId").equals(callId).delete();
        await db.routeLog.where("callId").equals(callId).delete();
      }
      await db.calls.bulkDelete(callIds);
      for (const caseId of caseIds) {
        const remaining = await db.calls.where("caseId").equals(caseId).count();
        if (remaining === 0) await db.cases.delete(caseId);
      }
    },
  );

  for (const callId of callIds) {
    try {
      sessionStorage.removeItem(`sottora-summary-${callId}`);
    } catch {
      // Storage unavailable: the Dexie rows are already gone.
    }
  }
}
