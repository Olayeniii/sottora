// Sottora shared types. Source: docs/SPEC.md §8 (data model) and §12 (API contract).
// This file is the contract between Brain, Ears and Face. Tell the team before changing it.
// This is the web copy; the canonical file is apps/server/src/types.ts. Keep them identical.

export type Category = "refund" | "billing" | "cancellation" | "delivery" | "other";
export type Speaker = "you" | "agent" | "unknown";
export type Lane = "coach" | "deep" | "summary" | "email" | "escalate";

export interface Case {
  id: string;
  company: string;
  category: Category;
  goal: string;
  createdAt: number;
  status: "open" | "closed";
}

export interface Call {
  id: string;
  caseId: string;
  startedAt: number;
  endedAt?: number;
  refNumbers: string[];
  agentNames: string[];
  source: "live" | "sample";
}

export interface Line {
  id: string;
  callId: string;
  /** Milliseconds since the call started. */
  t: number;
  speaker: Speaker;
  text: string;
  flipped?: boolean;
}

export interface Promise_ {
  id: string;
  caseId: string;
  callId: string;
  text: string;
  quote: string;
  who: string | null;
  /** Epoch ms when the agent said it. */
  saidAt: number;
  dueText: string | null;
  dueISO: string | null;
  status: "waiting" | "kept" | "broken";
  source: "auto" | "manual";
}

export interface Card {
  id: string;
  callId: string;
  t: number;
  kind: "say" | "watch" | "rights";
  say: string;
  why: string;
  title?: string;
  model: string;
  latencyMs: number;
  done?: boolean;
}

export interface RouteLog {
  id: string;
  at: number;
  lane: Lane;
  model: string;
  latencyMs: number;
  ok: boolean;
  callId?: string;
}

export interface Settings {
  firstName?: string;
  asrSource: "fireworks" | "browser";
  reminders: boolean;
}

// ---- API contract (SPEC §12) ----

export interface Meta {
  lane: Lane;
  /** The model Nexus Auto actually served for this call. Never invented client-side. */
  model: string;
  latencyMs: number;
  at: number;
}

export interface TranscriptLine {
  speaker: Speaker;
  text: string;
}

export interface CoachRequest {
  goal: string;
  company: string;
  category: Category;
  /** ISO date (yyyy-mm-dd) so the model can resolve "within 7 working days". */
  today: string;
  recent: TranscriptLine[];
  newLine: string;
  openPromises: string[];
}

export interface CoachCard {
  kind: "say" | "watch";
  say: string;
  why: string;
}

export interface CoachPromise {
  text: string;
  quote: string;
  who: string | null;
  due_text: string | null;
  due_iso: string | null;
}

export interface CoachResponse {
  speaker: Speaker;
  card: CoachCard | null;
  promise: CoachPromise | null;
  ref_number: string | null;
  meta: Meta;
}

export interface DeepRequest {
  goal: string;
  company: string;
  lines: TranscriptLine[];
  shownTitles: string[];
}

export interface DeepItem {
  kind: "watch" | "rights";
  title: string;
  say: string;
  why: string;
}

export interface DeepResponse {
  items: DeepItem[];
  meta: Meta;
}

export interface SummaryPromise {
  text: string;
  quote: string;
  who: string | null;
  said_at_line: number;
  due_text: string | null;
  due_iso: string | null;
}

export interface SummaryRequest {
  goal: string;
  company: string;
  lines: TranscriptLine[];
  /** Promises captured live during the call; these win for timestamps when merged. */
  promises: Array<Pick<Promise_, "text" | "quote" | "who" | "saidAt" | "dueText" | "dueISO">>;
}

export interface SummaryResponse {
  outcome: string;
  outcome_kind: "agreed" | "partial" | "refused" | "unclear";
  ref_numbers: string[];
  agent_names: string[];
  promises: SummaryPromise[];
  watch: string[];
  next_step: string;
  meta: Meta;
}

export interface EmailRequest {
  kind: "followup" | "escalate";
  tone: "polite" | "firm";
  company: string;
  summary: Omit<SummaryResponse, "meta">;
  firstName?: string;
  /** For escalations: the promise that was not kept, with its due date. */
  brokenPromise?: { text: string; quote: string; who: string | null; saidAt: number; dueISO: string | null };
}

export interface EmailResponse {
  subject: string;
  body: string;
  meta: Meta;
}

export interface HealthResponse {
  ok: boolean;
  asr: "up" | "down";
  nexus: "up" | "down";
}
