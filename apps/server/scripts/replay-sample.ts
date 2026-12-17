// Drive the sample call through the real server pipeline and report against
// the acceptance checklist (SPEC §16). Live mode needs FIREWORKS_API_KEY;
// --mock exercises the same code path with the test double for offline checks.
// Run: pnpm --filter @sottora/server replay:sample [--mock] [--speed 20]
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildServer } from "../src/index.js";
import { createNexusClient } from "../src/nexus.js";
import { createApi } from "../../web/src/lib/api.js";
import { SampleReplay, type SampleCall } from "../../web/src/lib/replay.js";
import { mockNexusTransport } from "./mockNexus.js";

const args = process.argv.slice(2);
const mock = args.includes("--mock");
const speedArg = args.indexOf("--speed");
const speed = speedArg >= 0 ? Number(args[speedArg + 1]) : 20;

const here = dirname(fileURLToPath(import.meta.url));
const sample = JSON.parse(await readFile(join(here, "../../../samples/skyline-air.json"), "utf8")) as SampleCall;

const nexus = mock ? createNexusClient(mockNexusTransport()) : createNexusClient();
if (!nexus.configured) {
  console.error("FAIL: FIREWORKS_API_KEY is not set. Add it to apps/server/.env, or rerun with --mock for an offline pipeline check.");
  process.exit(1);
}

const app = await buildServer(nexus);
await app.listen({ port: 0, host: "127.0.0.1" });
const address = app.server.address();
const port = typeof address === "object" && address ? address.port : 0;

try {
  const replay = new SampleReplay(sample, {}, { speed, api: createApi(`http://127.0.0.1:${port}`) });
  const result = await replay.start();

  const coachCards = result.cards.filter((c) => c.kind === "say" || c.kind === "watch");
  const coachLatencies = result.routeLog.filter((r) => r.lane === "coach" && r.ok).map((r) => r.latencyMs).sort((a, b) => a - b);
  const median = coachLatencies.length ? coachLatencies[Math.floor(coachLatencies.length / 2)] : 0;
  const models = [...new Set(result.routeLog.filter((r) => r.ok).map((r) => r.model))];

  console.log(`mode: ${mock ? "MOCK (test double, not live proof)" : "LIVE Nexus Auto"}`);
  console.log(`lines: ${result.lines.length}`);
  console.log(`cards: ${result.cards.length} (coach-lane cards: ${coachCards.length})`);
  for (const card of result.cards) console.log(`  [${card.kind}] ${card.say}  (${card.model} · ${card.latencyMs} ms)`);
  console.log(`promises: ${result.promises.length}`);
  for (const p of result.promises) console.log(`  - ${p.text} (said by ${p.who ?? "agent"})`);
  console.log(`reference numbers: ${result.refNumbers.join(", ") || "none"}`);
  console.log(`model calls: ${result.routeLog.length}, served models: ${models.join(", ") || "none"}`);
  console.log(`coach median latency: ${median} ms`);
  console.log(`summary outcome: ${result.summary?.outcome ?? "none"}`);

  const checks: Array<[string, boolean]> = [
    ["at least 5 coach cards", coachCards.length >= 5],
    ["at least 2 promises", result.promises.length >= 2],
    ["at least 1 reference number", result.refNumbers.length >= 1],
    ["summary returned", result.summary !== null],
    ["coach median under 1000 ms", median > 0 && median < 1000],
  ];
  for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"}: ${name}`);
  if (!mock && checks.some(([, ok]) => !ok)) process.exitCode = 1;
} finally {
  await app.close();
}
