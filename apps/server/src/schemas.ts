// Zod schemas for every API body and every model reply (SPEC §6, §12).
// Model replies are untrusted input: validate, fall back to extracting the
// first {...} block, and drop the result silently if that also fails.
import { z } from "zod";

export const categorySchema = z.enum(["refund", "billing", "cancellation", "delivery", "other"]);
export const speakerSchema = z.enum(["you", "agent", "unknown"]);

const lineSchema = z.object({
  speaker: speakerSchema,
  text: z.string().min(1).max(2000),
});

export const coachRequestSchema = z.object({
  goal: z.string().min(1).max(500),
  company: z.string().min(1).max(200),
  category: categorySchema,
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recent: z.array(lineSchema).max(20),
  newLine: z.string().min(1).max(2000),
  openPromises: z.array(z.string().max(500)).max(20),
});

export const coachModelSchema = z.object({
  speaker: speakerSchema,
  card: z
    .object({
      kind: z.enum(["say", "watch"]),
      say: z.string().min(1).max(400),
      why: z.string().min(1).max(300),
    })
    .nullable(),
  promise: z
    .object({
      text: z.string().min(1).max(500),
      quote: z.string().min(1).max(500),
      who: z.string().max(100).nullable(),
      due_text: z.string().max(200).nullable(),
      due_iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    })
    .nullable(),
  ref_number: z.string().max(100).nullable(),
});

export const deepRequestSchema = z.object({
  goal: z.string().min(1).max(500),
  company: z.string().min(1).max(200),
  lines: z.array(lineSchema).max(60),
  shownTitles: z.array(z.string().max(200)).max(50),
});

export const deepModelSchema = z.object({
  items: z
    .array(
      z.object({
        kind: z.enum(["watch", "rights"]),
        title: z.string().min(1).max(120),
        say: z.string().min(1).max(300),
        why: z.string().min(1).max(200),
      }),
    )
    .max(2),
});

const livePromiseSchema = z.object({
  text: z.string().min(1).max(500),
  quote: z.string().max(500),
  who: z.string().max(100).nullable(),
  saidAt: z.number().int().nonnegative(),
  dueText: z.string().max(200).nullable(),
  dueISO: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});

export const summaryRequestSchema = z.object({
  goal: z.string().min(1).max(500),
  company: z.string().min(1).max(200),
  lines: z.array(lineSchema).max(400),
  promises: z.array(livePromiseSchema).max(50),
});

export const summaryModelSchema = z.object({
  outcome: z.string().min(1).max(200),
  outcome_kind: z.enum(["agreed", "partial", "refused", "unclear"]),
  ref_numbers: z.array(z.string().max(100)).max(20),
  agent_names: z.array(z.string().max(100)).max(20),
  promises: z
    .array(
      z.object({
        text: z.string().min(1).max(500),
        quote: z.string().min(1).max(500),
        who: z.string().max(100).nullable(),
        said_at_line: z.number().int().nonnegative(),
        due_text: z.string().max(200).nullable(),
        due_iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      }),
    )
    .max(20),
  watch: z.array(z.string().max(300)).max(3),
  next_step: z.string().min(1).max(300),
});

export const emailRequestSchema = z.object({
  kind: z.enum(["followup", "escalate"]),
  tone: z.enum(["polite", "firm"]),
  company: z.string().min(1).max(200),
  summary: summaryModelSchema,
  firstName: z.string().max(100).optional(),
  brokenPromise: livePromiseSchema.optional(),
});

export const emailModelSchema = z.object({
  subject: z.string().min(1).max(300),
  body: z.string().min(1).max(4000),
});

/** Parse model JSON: strict first, then the first {...} block. Returns null on failure. */
export function parseModelJson<T>(schema: z.ZodType<T>, text: string): T | null {
  const candidates = [text];
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const parsed = schema.safeParse(JSON.parse(candidate));
      if (parsed.success) return parsed.data;
    } catch {
      // try the next candidate
    }
  }
  return null;
}
