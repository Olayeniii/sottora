import assert from "node:assert/strict";
import { test } from "node:test";
import { buildServer } from "../src/index.js";
import { createNexusClient } from "../src/nexus.js";
import { mergeSummaryPromises } from "../src/promises.js";
import { coachModelSchema, parseModelJson } from "../src/schemas.js";
import { mockNexusTransport } from "../scripts/mockNexus.js";

const nexus = createNexusClient(mockNexusTransport());

test("health reports nexus up and asr down before the relay lands", async () => {
  const app = await buildServer(nexus);
  const res = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true, asr: "down", nexus: "up" });
  await app.close();
});

test("coach returns a card, a promise and meta with the served model", async () => {
  const app = await buildServer(nexus);
  const res = await app.inject({
    method: "POST",
    url: "/api/coach",
    payload: {
      goal: "Full refund of $240",
      company: "Skyline Air",
      category: "refund",
      today: "2026-12-17",
      recent: [{ speaker: "you", text: "I need a full refund of 240 dollars." }],
      newLine: "The refund is 240 dollars to your original card, and it will be completed within 7 working days.",
      openPromises: [],
    },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.meta.model, "mock-open-model");
  assert.equal(body.meta.lane, "coach");
  assert.ok(body.promise.text.includes("$240"));
  assert.ok(body.card.say.length > 0);
  await app.close();
});

test("coach rejects an invalid body", async () => {
  const app = await buildServer(nexus);
  const res = await app.inject({ method: "POST", url: "/api/coach", payload: { goal: "x" } });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("summary merges live promises the model missed", () => {
  const merged = mergeSummaryPromises(
    [
      {
        text: "Refund of $240 to original card within 7 working days",
        quote: "within 7 working days",
        who: "Mike",
        said_at_line: 0,
        due_text: "within 7 working days",
        due_iso: null,
      },
    ],
    [
      {
        text: "Refund of $240 to original card within 7 working days",
        quote: "within 7 working days",
        who: "Mike",
        saidAt: 1000,
        dueText: "within 7 working days",
        dueISO: null,
      },
      {
        text: "Confirmation email sent today",
        quote: "I will send a confirmation email today",
        who: "Mike",
        saidAt: 2000,
        dueText: "today",
        dueISO: null,
      },
    ],
    [
      { speaker: "agent", text: "The refund will be completed within 7 working days." },
      { speaker: "agent", text: "I will send a confirmation email today." },
    ],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[1].text, "Confirmation email sent today");
  assert.equal(merged[1].said_at_line, 1);
});

test("parseModelJson extracts JSON from surrounding prose", () => {
  const parsed = parseModelJson(
    coachModelSchema,
    'Here is the result: {"speaker":"agent","card":null,"promise":null,"ref_number":"SKY-48213"} done',
  );
  assert.equal(parsed?.ref_number, "SKY-48213");
});

test("email lane returns subject with the reference number", async () => {
  const app = await buildServer(nexus);
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: {
      kind: "followup",
      tone: "firm",
      company: "Skyline Air",
      summary: {
        outcome: "Full $240 refund agreed",
        outcome_kind: "agreed",
        ref_numbers: ["SKY-48213"],
        agent_names: ["Mike"],
        promises: [],
        watch: [],
        next_step: "Wait for the refund",
      },
    },
  });
  assert.equal(res.statusCode, 200);
  assert.ok(res.json().subject.includes("SKY-48213"));
  assert.equal(res.json().meta.lane, "email");
  await app.close();
});
