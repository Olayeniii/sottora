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
  const who = p.who ? `said by ${p.who}` : "said on the call";
  const due = p.due_iso
    ? `; due ${p.due_iso}`
    : p.due_text
      ? `; due ${p.due_text}`
      : "";
  return `(${who}, transcript line ${p.said_at_line}${due})`;
}

function recordBlock(promises: SummaryPromise[]): string {
  const lines = promises.map((p) => `- "${p.quote}" ${promiseLocator(p)}`);
  return `\n\nFor the record, what was agreed on the call:\n${lines.join("\n")}`;
}

function clockLabel(epochMs: number): string {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
}

export function guardEmail(req: EmailRequest, draft: EmailDraft): EmailDraft {
  let { subject, body } = draft;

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
