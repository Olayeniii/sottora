// Test double for Nexus Auto. Used ONLY by tests and `replay:sample --mock`
// so the pipeline can be exercised before a Fireworks key is activated.
// The production server (src/index.ts) never imports this file, and every
// badge it produces says "mock-open-model" so it can never pass as live proof.
import type { NexusTransport } from "../src/nexus.js";
import type { Msg } from "../src/prompts.js";

function laneOf(messages: Msg[]): string {
  const system = messages[0]?.content ?? "";
  if (system.includes("quiet coach")) return "coach";
  if (system.includes("review a live customer-service call")) return "deep";
  if (system.includes("Summarize this customer-service call")) return "summary";
  if (system.includes("short email")) return "email";
  return "unknown";
}

function coachReply(user: string): string {
  const newLine = /NEW_LINE: "([^"]*)"/.exec(user)?.[1] ?? "";
  const lower = newLine.toLowerCase();
  const speaker = lower.startsWith("thank") || lower.includes("skyline air") || lower.includes("i can") || lower.includes("let me") || lower.includes("your case") || lower.includes("exactly") ? "agent" : "unknown";

  let card: unknown = null;
  let promise: unknown = null;
  let ref: string | null = null;

  if (lower.includes("my name is mike")) {
    card = { kind: "say", say: "Hi Mike, please give me a case reference number for this call.", why: "A reference number makes every later promise traceable." };
  } else if (lower.includes("company policy")) {
    card = { kind: "watch", say: "Can you send me that policy in writing, please?", why: "Written policy can be checked; spoken policy cannot." };
  } else if (lower.includes("usually soon")) {
    card = { kind: "say", say: "What specific date will the refund reach my account?", why: "A dated promise can be held; a vague one cannot." };
  } else if (lower.includes("within 7 working days") && lower.includes("240")) {
    promise = {
      text: "Refund of $240 to original card within 7 working days",
      quote: newLine.slice(0, 120),
      who: "Mike",
      due_text: "within 7 working days",
      due_iso: null,
    };
    card = { kind: "say", say: "Please confirm that in writing by email today.", why: "Written confirmation locks in the amount and date." };
  } else if (lower.includes("confirmation email today")) {
    promise = {
      text: "Confirmation email sent today with refund amount and timeframe",
      quote: newLine.slice(0, 120),
      who: "Mike",
      due_text: "today",
      due_iso: null,
    };
  } else if (lower.includes("transfer you")) {
    card = { kind: "watch", say: "I'd rather finish this with you, Mike, since you have the case open.", why: "Transfers restart the story and lose the promises made." };
  }

  if (newLine.includes("SKY-48213")) ref = "SKY-48213";
  return JSON.stringify({ speaker, card, promise, ref_number: ref });
}

function deepReply(): string {
  return JSON.stringify({
    items: [
      {
        kind: "watch",
        title: "Pin down the refund date",
        say: "Please confirm the exact date the $240 will reach my card.",
        why: "Vague timing is how promises quietly expire.",
      },
    ],
  });
}

function summaryReply(): string {
  return JSON.stringify({
    outcome: "Full $240 refund agreed",
    outcome_kind: "agreed",
    ref_numbers: ["SKY-48213"],
    agent_names: ["Mike"],
    promises: [
      {
        text: "Refund of $240 to original card within 7 working days",
        quote: "The refund is 240 dollars to your original card, and it will be completed within 7 working days.",
        who: "Mike",
        said_at_line: 9,
        due_text: "within 7 working days",
        due_iso: null,
      },
      {
        text: "Confirmation email sent today with refund amount and timeframe",
        quote: "Yes, I will send a confirmation email today with the refund amount and the timeframe.",
        who: "Mike",
        said_at_line: 15,
        due_text: "today",
        due_iso: null,
      },
    ],
    watch: ["Check the confirmation email arrives today"],
    next_step: "Wait for the confirmation email, then check the card within 7 working days",
  });
}

function emailReply(system: string): string {
  const firm = system.includes("Tone: firm");
  return JSON.stringify({
    subject: "Refund confirmation for case SKY-48213",
    body: firm
      ? "Hello Skyline Air team,\n\nConfirming our call today about case SKY-48213. Mike promised a refund of $240 to my original card within 7 working days, and a confirmation email today.\n\nPlease reply confirming both. If the refund has not arrived within 7 working days I will follow up quoting SKY-48213.\n\n[Your name]"
      : "Hello Skyline Air team,\n\nThank you for your help today on case SKY-48213. Confirming what Mike agreed: a refund of $240 to my original card within 7 working days, with a confirmation email today.\n\nI appreciate you sorting this out.\n\n[Your name]",
  });
}

export function mockNexusTransport(): NexusTransport {
  return {
    async complete(messages) {
      await new Promise((r) => setTimeout(r, 5));
      const lane = laneOf(messages);
      const system = messages[0]?.content ?? "";
      const user = messages[1]?.content ?? "";
      const text =
        lane === "coach" ? coachReply(user) : lane === "deep" ? deepReply() : lane === "summary" ? summaryReply() : emailReply(system);
      return { text, model: "mock-open-model" };
    },
  };
}
