// Deterministic guard for the email lane (SPEC §16): the acceptance items
// "follow-up email contains the reference number in the subject and
// timestamped promises" and "escalate produces a firm, polite email with the
// due date" hold by construction, not only because the prompt asked. The
// model drafts; this guard repairs the draft with facts already on record
// and never invents a date, amount or name.
import type { EmailRequest, SummaryPromise } from "./types.js";

export interface EmailDraft {
  subject: string;
  body: string;
}

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function containsQuote(body: string, quote: string): boolean {
  const q = normalize(quote);
  return q.length > 0 && normalize(body).includes(q);
}

function promiseLocator(p: SummaryPromise): string {
  // Customer-facing locator: who said it and when it falls due. Transcript
  // line numbers are internal bookkeeping and never appear in the email.
  const who = p.who ? `said by ${p.who} on the call` : "said on the call";
  const due = p.due_iso
    ? `; due ${p.due_iso}`
    : p.due_text
      ? `; due ${p.due_text}`
      : "";
  return `(${who}${due})`;
}

function recordBlock(promises: SummaryPromise[]): string {
  const lines = promises.map((p) => `- "${p.quote}" ${promiseLocator(p)}`);
  return `\n\nFor the record, what was agreed on the call:\n${lines.join("\n")}`;
}

// Amount repair: the model's free prose once turned "$240" into "a refund
// of 40" while the guarded record below stayed exact. Amounts in the draft
// are checked against the amounts on record; a mismatched amount is
// replaced with the one amount on record when that is unambiguous, and
// with "the agreed amount" otherwise. Non-currency numbers (dates, "5
// working days", transcript lines, reference numbers) are never touched.
const SYMBOL_AMOUNT = /[$£€₦]\s?\d[\d,]*(?:\.\d{1,2})?/g;
const WORD_AMOUNT = /\b\d[\d,]*(?:\.\d{1,2})?\s?(?:dollars?|usd|pounds?|euros?|naira|gbp|eur)\b/gi;
const CONTEXT_AMOUNT =
  /\b(refund|amount|payment|charge|fee|cost|price|total|credit|balance)\s+of\s+(\d[\d,]*(?:\.\d{1,2})?)/gi;

function amountValue(raw: string): number {
  return Number(raw.replace(/[^\d.]/g, ""));
}

function amountsOnRecord(req: EmailRequest): { value: number; display: string }[] {
  const facts = [
    req.summary.outcome,
    req.summary.next_step,
    ...req.summary.promises.flatMap((p) => [p.text, p.quote]),
    ...(req.brokenPromise ? [req.brokenPromise.text, req.brokenPromise.quote] : []),
  ].join(" ");
  const found = new Map<number, string>();
  for (const re of [SYMBOL_AMOUNT, WORD_AMOUNT]) {
    re.lastIndex = 0;
    for (const m of facts.matchAll(re)) {
      const value = amountValue(m[0]);
      if (Number.isFinite(value) && !found.has(value)) {
        // Symbol amounts read as "$240"; word amounts keep their spacing.
        const display = /^[$£€₦]/.test(m[0]) ? m[0].replace(/\s+/g, "") : m[0].replace(/\s+/g, " ");
        found.set(value, display);
      }
    }
  }
  return [...found.entries()].map(([value, display]) => ({ value, display }));
}

function repairAmounts(text: string, allowed: { value: number; display: string }[]): string {
  const replacement = allowed.length === 1 ? allowed[0].display : "the agreed amount";
  const isAllowed = (raw: string) => allowed.some((a) => a.value === amountValue(raw));
  let out = text.replace(CONTEXT_AMOUNT, (match, keyword: string, num: string) =>
    isAllowed(num) ? match : `${keyword} of ${replacement}`,
  );
  out = out.replace(SYMBOL_AMOUNT, (match) => (isAllowed(match) ? match : replacement));
  out = out.replace(WORD_AMOUNT, (match) => (isAllowed(match) ? match : replacement));
  return out;
}

function clockLabel(epochMs: number): string {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
}

export function guardEmail(req: EmailRequest, draft: EmailDraft): EmailDraft {
  let { subject, body } = draft;

  // No placeholder ever reaches the customer: "[Your name]" becomes the
  // sender's first name when known, and is removed when it is not.
  body = body.replace(/\[Your name\]/g, req.firstName?.trim() ?? "");
  body = body.replace(/\n{3,}/g, "\n\n").trimEnd();

  // Amounts in the draft must match the amounts on record.
  const allowedAmounts = amountsOnRecord(req);
  subject = repairAmounts(subject, allowedAmounts);
  body = repairAmounts(body, allowedAmounts);

  // Subject carries the reference number.
  const ref = req.summary.ref_numbers.find((r) => r.trim().length > 0);
  if (ref && !subject.includes(ref)) {
    subject = `${subject} (Ref: ${ref})`;
  }

  // Every promise on record appears with its verbatim quote and locator.
  const missing = req.summary.promises.filter((p) => !containsQuote(body, p.quote));
  if (missing.length > 0) {
    body = `${body.trimEnd()}${recordBlock(missing)}`;
  }

  // Escalations state the due date when one exists, and stay honest when
  // none was agreed. No date is ever invented here.
  if (req.kind === "escalate" && req.brokenPromise) {
    const bp = req.brokenPromise;
    if (bp.dueISO) {
      const hasDueDate = body.includes(bp.dueISO);
      const hasWindow = /5 working days/i.test(body) && /supervisor/i.test(body);
      if (!hasDueDate || !hasWindow) {
        const said = clockLabel(bp.saidAt);
        const dueClause = hasDueDate
          ? `The promise "${bp.quote}" has not been kept.`
          : `The promise "${bp.quote}"${said ? ` (said ${said})` : ""} was due on ${bp.dueISO} and has not been kept.`;
        body = `${body.trimEnd()}\n\n${dueClause} Please complete it within 5 working days, or escalate this to a supervisor.`;
      }
    } else if (!/no (specific|exact|firm) (completion )?date/i.test(body)) {
      body = `${body.trimEnd()}\n\nNo specific completion date was agreed on the call, so please confirm the date by reply and complete it within 5 working days of this email, or escalate this to a supervisor.`;
    }
  }

  return { subject, body };
}
