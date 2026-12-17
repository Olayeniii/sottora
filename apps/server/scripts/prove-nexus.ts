// First-two-hours proof (SPEC §13): one real Nexus Auto call through the
// production client, printing the served model and measured latency.
// Run: pnpm --filter @sottora/server prove:nexus   (needs FIREWORKS_API_KEY in .env)
import "dotenv/config";
import { CLOSED_MODEL, createNexusClient } from "../src/nexus.js";
import { coachMessages } from "../src/prompts.js";
import { coachModelSchema, parseModelJson } from "../src/schemas.js";

const nexus = createNexusClient();
if (!nexus.configured) {
  console.error("FAIL: FIREWORKS_API_KEY is not set. Put it in apps/server/.env (never in chat or git) and rerun.");
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const result = await nexus.call(
  "coach",
  coachMessages({
    goal: "Full refund of $240 for cancelled flight SKY-118",
    company: "Skyline Air",
    category: "refund",
    today,
    recent: [{ speaker: "you", text: "My flight was cancelled and I need a full refund of 240 dollars." }],
    newLine: "I can process a refund, but it may take some time, usually soon after approval.",
    openPromises: [],
  }),
);

console.log(`served model: ${result.meta.model}`);
console.log(`latency: ${result.meta.latencyMs} ms`);
console.log(`open-weight only: ${CLOSED_MODEL.test(result.meta.model) ? "FAIL (closed model served)" : "PASS"}`);

const parsed = parseModelJson(coachModelSchema, result.text);
console.log(`coach JSON valid: ${parsed ? "PASS" : "FAIL"}`);
if (!parsed) console.log(`raw model text (first 800 chars):\n${result.text.slice(0, 800)}`);
if (parsed?.card) console.log(`card: "${parsed.card.say}" (${parsed.card.why})`);

if (CLOSED_MODEL.test(result.meta.model) || !parsed) process.exit(1);
console.log("Nexus Auto proof: PASS");
