// Lane prompts (SPEC §6). Every lane returns JSON only; schemas.ts validates it.
import type { CoachRequest, DeepRequest, EmailRequest, SummaryRequest } from "./types.js";

export interface Msg {
  role: "system" | "user";
  content: string;
}

export function coachMessages(req: CoachRequest): Msg[] {
  const system = `You are Sottora, a quiet coach for a customer on a live customer-service call.
The customer wants: ${req.goal} from ${req.company} (${req.category}).
You see the latest transcript lines. Lines may be mislabeled; infer who is speaking from content.
The microphone is held by the customer, close to their voice. A line where the speaker asks for help, describes their problem, gives their details, or answers the company's questions is "you". A line where the speaker greets on behalf of the company, offers help, states policy, or makes a commitment is "agent". When a short line could be either, prefer "you". Speech recognition splits one utterance across lines: a line that continues the previous line's sentence keeps its speaker. Switch speakers only on clear turn-taking: a greeting answered, a question answered, or a commitment made.

Return ONLY JSON:
{
  "speaker": "you" | "agent" | "unknown",
  "card": null | {
     "kind": "say" | "watch",
     "say": string,
     "why": string
  },
  "promise": null | {
     "text": string,
     "quote": string,
     "who": string | null,
     "due_text": string | null,
     "due_iso": string | null
  },
  "ref_number": string | null
}

Field limits: card.say is at most 22 words, the exact words the customer can say next, in first person, polite and firm. card.why is at most 14 words. promise.quote is the agent's words verbatim from NEW_LINE, at most 30 words. promise.text states the commitment in plain words, e.g. "Refund of $240 to original card within 7 working days". promise.due_iso is an ISO date computed from today=${req.today}, or null when it cannot be computed. ref_number is any case or reference number spoken in NEW_LINE.

Rules:
- Only output a card when it genuinely helps right now. Otherwise card=null.
- A promise is a commitment BY THE COMPANY to do something. Questions, maybes and policies are not promises.
- Never invent facts, laws, amounts or names. Never threaten. No legal advice.
- If the agent gives a vague time ("soon", "shortly"), suggest asking for a specific date.
- Priorities: get a reference number early; get the agent's name; turn vague promises into dated ones; ask for written confirmation; stay calm.`;

  const recent = req.recent.map((l) => `[${l.speaker}] ${l.text}`).join("\n");
  const open = req.openPromises.length > 0 ? req.openPromises.join("; ") : "none";
  const user = `OPEN_PROMISES: ${open}\nRECENT:\n${recent}\nNEW_LINE: "${req.newLine}"`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export function deepMessages(req: DeepRequest): Msg[] {
  const shown = req.shownTitles.length > 0 ? req.shownTitles.join("; ") : "none";
  const system = `You review a live customer-service call for the customer. Goal: ${req.goal}. Company: ${req.company}.
Return ONLY JSON: { "items": [ { "kind": "watch" | "rights", "title": string, "say": string, "why": string } ] } (0-2 items)
Field limits: title at most 10 words, say at most 25 words in first person, why at most 18 words.
- "rights": only general, widely applicable consumer points phrased as questions or requests (e.g. "Can you send me that policy in writing?"). Never state that a law applies. Never cite statutes.
- "watch": things the agent said that the customer should pin down (vague dates, "policy", transfers, fees).
- Do not repeat these already-shown cards: ${shown}.`;
  const user = req.lines.map((l) => `[${l.speaker}] ${l.text}`).join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export function summaryMessages(req: SummaryRequest): Msg[] {
  const system = `Summarize this customer-service call for the customer. Return ONLY JSON:
{ "outcome": string, "outcome_kind": "agreed" | "partial" | "refused" | "unclear",
  "ref_numbers": string[], "agent_names": string[],
  "promises": [ { "text": string, "quote": string, "who": string | null, "said_at_line": number, "due_text": string | null, "due_iso": string | null } ],
  "watch": string[], "next_step": string }
Field limits: outcome at most 12 words, watch at most 3 items of at most 20 words each, next_step at most 20 words. said_at_line is the 0-based index of the transcript line where the promise was said.
Only include promises actually stated by the company. Quotes must be verbatim from the transcript.`;
  const transcript = req.lines.map((l, i) => `${i}. [${l.speaker}] ${l.text}`).join("\n");
  const live =
    req.promises.length > 0
      ? `\n\nPromises already captured live (include them if the transcript supports them):\n${req.promises
          .map((p) => `- ${p.text} (quote: "${p.quote}")`)
          .join("\n")}`
      : "";
  return [
    { role: "system", content: system },
    { role: "user", content: `Goal: ${req.goal}\nCompany: ${req.company}\n\nTranscript:\n${transcript}${live}` },
  ];
}

export function emailMessages(req: EmailRequest): Msg[] {
  const escalateRule =
    req.kind === "escalate"
      ? `\nThis is an escalation. State plainly which promise was not kept and by when it was due, ask for it to be completed within 5 working days, and ask for escalation to a supervisor if not. If no due date is given for the broken promise, say plainly that no specific date was agreed and ask them to confirm one; never invent a due date. No threats, no legal claims.`
      : "";
  const promiseList =
    req.summary.promises.length > 0
      ? `\nPromises to quote in the body, each with its locator:\n${req.summary.promises
          .map(
            (p) =>
              `- "${p.quote}" (said by ${p.who ?? "the agent"} on the call${p.due_iso ? `; due ${p.due_iso}` : p.due_text ? `; due ${p.due_text}` : ""})`,
          )
          .join("\n")}`
      : "";
  const system = `Write a short email from the customer to ${req.company} confirming what was agreed on a call.
Tone: ${req.tone} (polite = warm and clear; firm = courteous but direct, sets a deadline for reply).
Use ONLY these facts: ${JSON.stringify(req.summary)}. Quote every promise listed below verbatim in the body, each with its locator (who said it on the call, due date when one is given). Never mention transcript line numbers; they are internal. Never invent a date, amount or name that is not in these facts. Do not restate amounts in your own sentences; say "the agreed refund" or "the agreed amount" and let the quoted promises carry the amounts.${promiseList}
Include the reference number in the subject. At most 140 words body, not counting the quoted promises. ${req.firstName ? `Sign with ${req.firstName}.` : "End with \"Kind regards\" and no name placeholder."}${escalateRule}
Return ONLY JSON: { "subject": string, "body": string }`;
  const broken = req.brokenPromise
    ? `\n\nBroken promise: "${req.brokenPromise.text}" (quote: "${req.brokenPromise.quote}", due ${req.brokenPromise.dueISO ?? "no specific date was agreed on the call"}).`
    : "";
  return [
    { role: "system", content: system },
    { role: "user", content: `Write the ${req.kind} email now.${broken}` },
  ];
}
