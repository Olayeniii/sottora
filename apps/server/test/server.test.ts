import assert from "node:assert/strict";
import { test } from "node:test";
import { buildServer } from "../src/index.js";
import { createNexusClient } from "../src/nexus.js";
import { mergeSummaryPromises } from "../src/promises.js";
import { guardEmail } from "../src/emailGuard.js";
import { coachModelSchema, parseModelJson } from "../src/schemas.js";
import { mockNexusTransport } from "../scripts/mockNexus.js";

const nexus = createNexusClient(mockNexusTransport());

test("health reports nexus up and asr following relay configuration", async () => {
  const app = await buildServer(nexus);
  const res = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(res.statusCode, 200);
  const expectedAsr = process.env.FIREWORKS_API_KEY && process.env.ASR_WS_URL ? "up" : "down";
  assert.deepEqual(res.json(), { ok: true, asr: expectedAsr, nexus: "up" });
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

const summaryWithPromises = {
  outcome: "Full $240 refund agreed",
  outcome_kind: "agreed",
  ref_numbers: ["SKY-48213"],
  agent_names: ["Mike"],
  promises: [
    {
      text: "Refund of $240 to original card within 7 working days",
      quote: "The refund will be completed within 7 working days.",
      who: "Mike",
      said_at_line: 4,
      due_text: "within 7 working days",
      due_iso: "2026-12-29",
    },
    {
      text: "Confirmation email sent today",
      quote: "I will send a confirmation email today.",
      who: "Mike",
      said_at_line: 9,
      due_text: "today",
      due_iso: null,
    },
  ],
  watch: [],
  next_step: "Wait for the refund",
};

function draftNexus(draft: { subject: string; body: string }) {
  return createNexusClient({
    async complete() {
      return { text: JSON.stringify(draft), model: "mock-open-model" };
    },
  });
}

function countMatches(text: string, pattern: RegExp): number {
  return (text.match(pattern) ?? []).length;
}

test("follow-up email carries the reference and every timestamped promise even when the draft omits them", async () => {
  const app = await buildServer(draftNexus({ subject: "Your refund", body: "Hello, confirming our call. Thank you." }));
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: { kind: "followup", tone: "polite", company: "Skyline Air", summary: summaryWithPromises, firstName: "Ife" },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(body.subject.includes("SKY-48213"), "subject carries the reference");
  assert.ok(body.body.includes("The refund will be completed within 7 working days."), "first quote present");
  assert.ok(body.body.includes("I will send a confirmation email today."), "second quote present");
  assert.ok(body.body.includes("said by Mike on the call"), "promise locator present");
  assert.ok(!body.body.includes("transcript line"), "no internal line numbers in the email");
  assert.ok(body.body.includes("2026-12-29"), "due date present");
  assert.equal(body.meta.lane, "email");
  assert.equal(body.meta.model, "mock-open-model");
  assert.equal(typeof body.meta.latencyMs, "number");
  assert.equal(typeof body.meta.at, "number");
  await app.close();
});

test("escalate email states the due date when one exists", async () => {
  const app = await buildServer(draftNexus({ subject: "Refund still missing", body: "Hello, the refund has not arrived." }));
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: {
      kind: "escalate",
      tone: "firm",
      company: "Skyline Air",
      summary: summaryWithPromises,
      brokenPromise: {
        text: "Refund of $240 to original card within 7 working days",
        quote: "The refund will be completed within 7 working days.",
        who: "Mike",
        saidAt: Date.UTC(2026, 11, 17, 14, 29),
        dueText: "within 7 working days",
        dueISO: "2026-12-29",
      },
    },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(body.body.includes("2026-12-29"), "due date stated");
  assert.ok(body.body.includes("5 working days"), "completion window stated");
  assert.ok(body.body.includes("supervisor"), "supervisor escalation stated");
  assert.equal(body.meta.lane, "escalate");
  await app.close();
});

test("escalate email invents no due date when none was agreed", async () => {
  const app = await buildServer(draftNexus({ subject: "Confirmation email missing", body: "Hello, the confirmation email has not arrived." }));
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: {
      kind: "escalate",
      tone: "firm",
      company: "Skyline Air",
      summary: summaryWithPromises,
      brokenPromise: {
        text: "Confirmation email sent today",
        quote: "I will send a confirmation email today.",
        who: "Mike",
        saidAt: Date.UTC(2026, 11, 17, 14, 31),
        dueText: "today",
        dueISO: null,
      },
    },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(/no specific completion date was agreed/i.test(body.body), "honest about the missing date");
  assert.ok(!body.body.includes("was due on"), "no invented due date");
  await app.close();
});

test("escalate with a dueISO adds the due date, window and supervisor ask when the draft omits all three", async () => {
  const draft = {
    subject: "Refund still missing",
    body: 'Hello, Mike said "The refund will be completed within 7 working days." but the refund has not arrived.',
  };
  assert.ok(!draft.body.includes("2026-12-29"), "draft omits the due date");
  assert.ok(!/5 working days/i.test(draft.body), "draft omits the 5-working-day window");
  assert.ok(!/supervisor/i.test(draft.body), "draft omits the supervisor ask");

  const app = await buildServer(draftNexus(draft));
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: {
      kind: "escalate",
      tone: "firm",
      company: "Skyline Air",
      summary: summaryWithPromises,
      brokenPromise: {
        text: "Refund of $240 to original card within 7 working days",
        quote: "The refund will be completed within 7 working days.",
        who: "Mike",
        saidAt: Date.UTC(2026, 11, 17, 14, 29),
        dueText: "within 7 working days",
        dueISO: "2026-12-29",
      },
    },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(body.body.includes("2026-12-29"), "due date stated");
  assert.ok(/was due on 2026-12-29/.test(body.body), "guard clause carries the due date");
  assert.ok(/5 working days/i.test(body.body), "5-working-day window stated");
  assert.ok(/supervisor/i.test(body.body), "supervisor escalation stated");
  await app.close();
});

test("escalate with no due date asks for a reply date, keeps the asks and invents no date", async () => {
  const summaryNoDueDates = {
    ...summaryWithPromises,
    promises: summaryWithPromises.promises.map((p) => ({ ...p, due_iso: null })),
  };
  const app = await buildServer(
    draftNexus({ subject: "Confirmation email missing", body: "Hello, the confirmation email has not arrived." }),
  );
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: {
      kind: "escalate",
      tone: "firm",
      company: "Skyline Air",
      summary: summaryNoDueDates,
      brokenPromise: {
        text: "Confirmation email sent today",
        quote: "I will send a confirmation email today.",
        who: "Mike",
        saidAt: Date.UTC(2026, 11, 17, 14, 31),
        dueText: "today",
        dueISO: null,
      },
    },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(/no specific completion date was agreed/i.test(body.body), "states no specific date was agreed");
  assert.ok(/confirm the date by reply/i.test(body.body), "asks the customer to confirm by reply");
  assert.ok(/5 working days/i.test(body.body), "5-working-day window stated");
  assert.ok(/supervisor/i.test(body.body), "supervisor escalation stated");
  assert.ok(!/was due on/i.test(body.body), "no invented due date clause");
  assert.ok(!/\b\d{4}-\d{2}-\d{2}\b/.test(body.body), "no ISO date invented anywhere in the body");
  assert.ok(!/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/.test(body.body), "no numeric date invented anywhere in the body");
  await app.close();
});

test("escalate draft that already states the due date and window is not duplicated", async () => {
  const draft = {
    subject: "Refund still missing",
    body: [
      'Hello, Mike said "The refund will be completed within 7 working days." and "I will send a confirmation email today."',
      "The refund was due on 2026-12-29.",
      "Please complete it within 5 working days, or escalate this to a supervisor.",
    ].join("\n\n"),
  };
  const app = await buildServer(draftNexus(draft));
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: {
      kind: "escalate",
      tone: "firm",
      company: "Skyline Air",
      summary: summaryWithPromises,
      brokenPromise: {
        text: "Refund of $240 to original card within 7 working days",
        quote: "The refund will be completed within 7 working days.",
        who: "Mike",
        saidAt: Date.UTC(2026, 11, 17, 14, 29),
        dueText: "within 7 working days",
        dueISO: "2026-12-29",
      },
    },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(countMatches(body.body, /2026-12-29/g), 1, "due date appears once");
  assert.equal(countMatches(body.body, /5 working days/gi), 1, "window appears once");
  assert.equal(countMatches(body.body, /supervisor/gi), 1, "supervisor ask appears once");
  assert.equal(
    countMatches(body.body, /please complete it within 5 working days, or escalate this to a supervisor/gi),
    1,
    "guard clause appears at most once",
  );
  assert.ok(!/has not been kept/i.test(body.body), "guard did not append a duplicate escalation clause");
  await app.close();
});

test("escalate response meta carries lane, model, latencyMs and at", async () => {
  const app = await buildServer(draftNexus({ subject: "Refund still missing", body: "Hello, the refund has not arrived." }));
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: {
      kind: "escalate",
      tone: "firm",
      company: "Skyline Air",
      summary: summaryWithPromises,
      brokenPromise: {
        text: "Refund of $240 to original card within 7 working days",
        quote: "The refund will be completed within 7 working days.",
        who: "Mike",
        saidAt: Date.UTC(2026, 11, 17, 14, 29),
        dueText: "within 7 working days",
        dueISO: "2026-12-29",
      },
    },
  });
  assert.equal(res.statusCode, 200);
  const meta = res.json().meta;
  assert.deepEqual(Object.keys(meta).sort(), ["at", "lane", "latencyMs", "model"]);
  assert.equal(meta.lane, "escalate");
  assert.equal(meta.model, "mock-open-model");
  assert.equal(typeof meta.latencyMs, "number");
  assert.ok(meta.latencyMs >= 0);
  assert.equal(typeof meta.at, "number");
  assert.ok(meta.at > 0);
  await app.close();
});

test("follow-up email repairs a mangled amount in the model's prose", async () => {
  const app = await buildServer(
    draftNexus({ subject: "Your refund", body: "Hello, confirming a refund of 40 from our call. Thank you." }),
  );
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: { kind: "followup", tone: "polite", company: "Skyline Air", summary: summaryWithPromises, firstName: "Ife" },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(body.body.includes("refund of $240"), "mangled amount repaired to the amount on record");
  assert.ok(!/refund of 40\b/.test(body.body), "mangled amount gone");
  assert.ok(body.body.includes("The refund will be completed within 7 working days."), "verbatim quote still appended");
  await app.close();
});

test("follow-up email repairs a wrong currency amount and leaves a correct one alone", async () => {
  const wrong = await buildServer(
    draftNexus({ subject: "Your refund", body: "Hello, your $40 refund is confirmed." }),
  );
  const wrongRes = await wrong.inject({
    method: "POST",
    url: "/api/email",
    payload: { kind: "followup", tone: "polite", company: "Skyline Air", summary: summaryWithPromises },
  });
  assert.ok(wrongRes.json().body.includes("$240"), "wrong amount replaced");
  assert.ok(!wrongRes.json().body.includes("$40"), "wrong amount gone");
  await wrong.close();

  const right = await buildServer(
    draftNexus({ subject: "Your refund", body: "Hello, your $240 refund is confirmed within 7 working days." }),
  );
  const rightRes = await right.inject({
    method: "POST",
    url: "/api/email",
    payload: { kind: "followup", tone: "polite", company: "Skyline Air", summary: summaryWithPromises },
  });
  assert.ok(rightRes.json().body.includes("your $240 refund is confirmed"), "correct amount untouched");
  assert.ok(rightRes.json().body.includes("within 7 working days"), "non-currency numbers untouched");
  await right.close();
});

test("follow-up email drops an amount it cannot match when several are on record", async () => {
  const twoAmounts = {
    ...summaryWithPromises,
    outcome: "Refund and fee waiver agreed",
    promises: [
      ...summaryWithPromises.promises,
      {
        text: "Waive the $50 change fee",
        quote: "We will waive the $50 change fee.",
        who: "Mike",
        said_at_line: 11,
        due_text: "today",
        due_iso: null,
      },
    ],
  };
  const app = await buildServer(
    draftNexus({ subject: "Your refund", body: "Hello, your $99 refund is confirmed." }),
  );
  const res = await app.inject({
    method: "POST",
    url: "/api/email",
    payload: { kind: "followup", tone: "polite", company: "Skyline Air", summary: twoAmounts },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(!body.body.includes("$99"), "unmatched amount removed");
  assert.ok(body.body.includes("the agreed amount"), "amount replaced with the neutral phrase");
  assert.ok(body.body.includes("We will waive the $50 change fee."), "record quotes still appended verbatim");
  await app.close();
});

test("merge collapses the same quote restated on a different line into one promise", () => {
  const quote = "The refund will be completed within 7 working days.";
  const lines = [
    { speaker: "agent" as const, text: quote },
    { speaker: "you" as const, text: "Can you repeat that?" },
    { speaker: "agent" as const, text: quote },
  ];
  const merged = mergeSummaryPromises(
    [
      { text: "Refund within 7 working days", quote, who: "Mike", said_at_line: 0, due_text: "within 7 working days", due_iso: null },
      { text: "Refund within 7 working days", quote, who: "Mike", said_at_line: 2, due_text: "within 7 working days", due_iso: null },
    ],
    [],
    lines,
  );
  assert.equal(merged.length, 1);
  assert.deepEqual(merged.map((p) => p.said_at_line), [0]);
});

test("merge dedupes the same quote on the same line across summary and live", () => {
  const quote = "The refund will be completed within 7 working days.";
  const lines = [{ speaker: "agent" as const, text: quote }];
  const merged = mergeSummaryPromises(
    [{ text: "Refund within 7 working days", quote, who: "Mike", said_at_line: 0, due_text: null, due_iso: null }],
    [{ text: "Refund within 7 working days", quote, who: "Mike", saidAt: 1000, dueText: null, dueISO: null }],
    lines,
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].said_at_line, 0);
});


const polishSummary = {
  outcome: "Refund agreed.",
  outcome_kind: "agreed" as const,
  ref_numbers: ["SKY-48213"],
  agent_names: ["Mike"],
  promises: [
    {
      text: "Refund of $240 within 7 working days.",
      quote: "The refund of 240 dollars will go back to your original card within 7 working days.",
      who: "Mike",
      said_at_line: 3,
      due_text: "within 7 working days",
      due_iso: "2026-12-28",
    },
  ],
  watch: [],
  next_step: "Wait for the refund.",
};

test("email never contains transcript line numbers", () => {
  const out = guardEmail(
    { kind: "followup", tone: "polite", company: "Skyline Air", summary: polishSummary },
    { subject: "Confirmation", body: "Thank you for the call. Kind regards,\n[Your name]" },
  );
  assert.ok(!out.body.includes("transcript line"));
  assert.ok(out.body.includes("said by Mike on the call"));
});

test("email replaces the name placeholder with the first name when known", () => {
  const out = guardEmail(
    { kind: "followup", tone: "polite", company: "Skyline Air", summary: polishSummary, firstName: "Ifeolayeni" },
    { subject: "Confirmation", body: "Thank you. Kind regards,\n[Your name]" },
  );
  assert.ok(out.body.includes("Ifeolayeni"));
  assert.ok(!out.body.includes("[Your name]"));
});

test("email removes the name placeholder when no first name is known", () => {
  const out = guardEmail(
    { kind: "followup", tone: "polite", company: "Skyline Air", summary: polishSummary },
    { subject: "Confirmation", body: "Thank you. Kind regards,\n[Your name]" },
  );
  assert.ok(!out.body.includes("[Your name]"));
});

test("the same commitment restated on a later line collapses to one promise", () => {
  const lines = [
    { speaker: "agent" as const, text: "The refund of 240 dollars will go back to your original card within 7 working days." },
    { speaker: "agent" as const, text: "As I said, the refund of 240 dollars goes back to your original card within 7 working days." },
    { speaker: "agent" as const, text: "I will send a confirmation email today with your reference number SKY-48213." },
  ];
  const merged = mergeSummaryPromises(
    [
      { text: "Refund of $240 to original card within 7 working days.", quote: lines[0].text, who: "Mike", said_at_line: 0, due_text: "within 7 working days", due_iso: null },
      { text: "Refund of $240 to original card within 7 working days.", quote: lines[1].text, who: "Mike", said_at_line: 1, due_text: "within 7 working days", due_iso: null },
      { text: "Send confirmation email today with reference SKY-48213.", quote: lines[2].text, who: "Mike", said_at_line: 2, due_text: "today", due_iso: null },
    ],
    [],
    lines,
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].said_at_line, 0);
});
