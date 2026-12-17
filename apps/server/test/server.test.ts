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

test("deep returns items and meta with the served model and latency", async () => {
  const app = await buildServer(nexus);
  const res = await app.inject({
    method: "POST",
    url: "/api/deep",
    payload: {
      goal: "Full refund of $240",
      company: "Skyline Air",
      lines: [
        { speaker: "agent", text: "The refund is 240 dollars to your original card, and it will be completed within 7 working days." },
      ],
      shownTitles: [],
    },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.meta.model, "mock-open-model");
  assert.equal(body.meta.lane, "deep");
  assert.equal(typeof body.meta.latencyMs, "number");
  assert.ok(body.meta.latencyMs >= 0);
  assert.ok(body.items.length > 0);
  assert.ok(body.items[0].title.length > 0);
  await app.close();
});

test("deep rejects an invalid body", async () => {
  const app = await buildServer(nexus);
  const res = await app.inject({ method: "POST", url: "/api/deep", payload: { goal: "x" } });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("deep returns empty items with meta when the model output is unreadable", async () => {
  const unreadable = createNexusClient({
    async complete() {
      return { text: "Sorry, I cannot produce JSON for that.", model: "mock-open-model" };
    },
  });
  const app = await buildServer(unreadable);
  const res = await app.inject({
    method: "POST",
    url: "/api/deep",
    payload: {
      goal: "Full refund of $240",
      company: "Skyline Air",
      lines: [{ speaker: "agent", text: "Company policy says refunds take time." }],
      shownTitles: [],
    },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.deepEqual(body.items, []);
  assert.equal(body.meta.model, "mock-open-model");
  assert.equal(body.meta.lane, "deep");
  assert.equal(typeof body.meta.latencyMs, "number");
  await app.close();
});

test("deep returns 503 when the Nexus client throws", async () => {
  const failing = createNexusClient({
    async complete() {
      throw new Error("nexus down");
    },
  });
  const app = await buildServer(failing);
  const res = await app.inject({
    method: "POST",
    url: "/api/deep",
    payload: {
      goal: "Full refund of $240",
      company: "Skyline Air",
      lines: [{ speaker: "agent", text: "Company policy says refunds take time." }],
      shownTitles: [],
    },
  });
  assert.equal(res.statusCode, 503);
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

test("summary merge re-adds a live promise when the summary output misses it entirely", () => {
  const merged = mergeSummaryPromises(
    [],
    [
      {
        text: "Refund of $240 to original card within 7 working days",
        quote: "The refund will be completed within 7 working days.",
        who: "Mike",
        saidAt: 5000,
        dueText: "within 7 working days",
        dueISO: null,
      },
    ],
    [
      { speaker: "you", text: "How long will the refund take?" },
      { speaker: "agent", text: "The refund will be completed within 7 working days." },
    ],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].text, "Refund of $240 to original card within 7 working days");
  assert.equal(merged[0].said_at_line, 1);
  assert.equal(merged[0].due_text, "within 7 working days");
});

test("summary snaps a paraphrased quote to the exact transcript line", () => {
  const merged = mergeSummaryPromises(
    [
      {
        text: "Refund of $240 within 7 working days",
        quote: "refund completed in seven working days",
        who: "Mike",
        said_at_line: 0,
        due_text: "within 7 working days",
        due_iso: null,
      },
    ],
    [],
    [
      { speaker: "you", text: "How long will the refund take?" },
      { speaker: "agent", text: "The refund will be completed within 7 working days." },
    ],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].quote, "The refund will be completed within 7 working days.");
  assert.equal(merged[0].said_at_line, 1);
});

test("summary drops a promise whose quote matches no transcript line", () => {
  const merged = mergeSummaryPromises(
    [
      {
        text: "Agent will call back tomorrow",
        quote: "I promise to call you back first thing tomorrow",
        who: "Mike",
        said_at_line: 0,
        due_text: "tomorrow",
        due_iso: null,
      },
    ],
    [],
    [
      { speaker: "you", text: "How long will the refund take?" },
      { speaker: "agent", text: "The refund will be completed within 7 working days." },
    ],
  );
  assert.deepEqual(merged, []);
});

test("live promise with no matching line is kept off line 0", () => {
  const quote = "Please send the confirmation email after the call";
  const merged = mergeSummaryPromises(
    [],
    [
      {
        text: "Confirmation email after the call",
        quote,
        who: "Mike",
        saidAt: 5000,
        dueText: "after the call",
        dueISO: null,
      },
    ],
    [
      { speaker: "you", text: "How long will the refund take?" },
      { speaker: "agent", text: "The refund will be completed within 7 working days." },
      { speaker: "agent", text: "Please check your account for the confirmation." },
      { speaker: "agent", text: "Thank you for calling Skyline Air." },
    ],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].quote, quote);
  assert.notEqual(merged[0].said_at_line, 0);
  assert.equal(merged[0].said_at_line, 2);
});

test("summary corrects a said_at_line beyond the transcript length", () => {
  const merged = mergeSummaryPromises(
    [
      {
        text: "Refund of $240 within 7 working days",
        quote: "within 7 working days",
        who: "Mike",
        said_at_line: 99,
        due_text: "within 7 working days",
        due_iso: null,
      },
    ],
    [],
    [
      { speaker: "you", text: "How long will the refund take?" },
      { speaker: "agent", text: "The refund will be completed within 7 working days." },
    ],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].said_at_line, 1);
  assert.equal(merged[0].quote, "The refund will be completed within 7 working days.");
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
