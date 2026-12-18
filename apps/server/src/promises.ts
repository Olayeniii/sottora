// Merge the summary lane's promises with the ones captured live (SPEC §6.3).
// Live capture wins for timestamps on the client, which holds the real
// saidAt times; here we make sure no live promise is lost when the summary
// model misses it, and no promise is duplicated when both found it.
//
// Quotes are snapped to the transcript so every promise on record is verbatim
// by construction (SPEC §16): summary promises whose words cannot be found in
// the transcript are dropped, and live promises keep their captured quote with
// a best-effort line index that never defaults to line 0.
import type { SummaryPromise, SummaryRequest, TranscriptLine } from "./types.js";

type LivePromise = SummaryRequest["promises"][number];

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 2),
  );
}

function sharedTokenRatio(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.min(ta.size, tb.size);
}

function similar(a: string, b: string): boolean {
  return sharedTokenRatio(a, b) >= 0.5;
}

function normalizeText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

// The full quote first, then the pieces a multi-line quote is made of, longest
// first so a quote spanning lines matches on its longest contained segment.
function quoteSegments(quote: string): string[] {
  const full = normalizeText(quote);
  if (!full) return [];
  const parts = quote
    .split(/[\n\r]+|\.{3,}|(?<=[.!?;])\s+/)
    .map(normalizeText)
    .filter((s) => s.length > 0);
  return [full, ...parts].sort((a, b) => b.length - a.length);
}

function lineForQuoteSubstring(lines: TranscriptLine[], quote: string): number {
  for (const segment of quoteSegments(quote)) {
    const idx = lines.findIndex((l) => normalizeText(l.text).includes(segment));
    if (idx >= 0) return idx;
  }
  return -1;
}

function bestTokenLine(lines: TranscriptLine[], quote: string): { index: number; ratio: number } | null {
  let best: { index: number; ratio: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const ratio = sharedTokenRatio(quote, lines[i].text);
    if (ratio > 0 && (!best || ratio > best.ratio)) {
      best = { index: i, ratio };
    }
  }
  return best;
}

interface SourceLine {
  index: number;
  found: boolean;
  bestSimilarity: { index: number; ratio: number } | null;
}

function findSourceLine(lines: TranscriptLine[], quote: string): SourceLine {
  const bestSimilarity = bestTokenLine(lines, quote);
  const substringIndex = lineForQuoteSubstring(lines, quote);
  if (substringIndex >= 0) {
    return { index: substringIndex, found: true, bestSimilarity };
  }
  if (bestSimilarity && bestSimilarity.ratio >= 0.5) {
    return { index: bestSimilarity.index, found: true, bestSimilarity };
  }
  return { index: -1, found: false, bestSimilarity };
}

function quoteMatchesLine(lines: TranscriptLine[], quote: string, index: number): boolean {
  if (index < 0 || index >= lines.length) return false;
  const lineText = normalizeText(lines[index].text);
  if (quoteSegments(quote).some((s) => lineText.includes(s))) return true;
  return sharedTokenRatio(quote, lines[index].text) >= 0.5;
}

function snapSummaryPromise(promise: SummaryPromise, lines: TranscriptLine[]): SummaryPromise | null {
  // The model's line wins when the quote really is on that line, so the same
  // promise said twice on different lines stays two records. Only when the
  // model's line does not match do we search for the quote's line.
  if (quoteMatchesLine(lines, promise.quote, promise.said_at_line)) {
    return {
      ...promise,
      quote: lines[promise.said_at_line].text,
      said_at_line: promise.said_at_line,
    };
  }
  const source = findSourceLine(lines, promise.quote);
  if (!source.found) return null;
  return {
    ...promise,
    quote: lines[source.index].text,
    said_at_line: source.index,
  };
}

function snapLivePromise(promise: LivePromise, lines: TranscriptLine[]): SummaryPromise {
  const source = findSourceLine(lines, promise.quote);
  if (source.found) {
    return {
      text: promise.text,
      quote: lines[source.index].text,
      who: promise.who,
      said_at_line: source.index,
      due_text: promise.dueText,
      due_iso: promise.dueISO,
    };
  }
  // No line contains the quote: keep the captured quote (it came from a real
  // line during the call) but never stamp it with line 0.
  let saidAtLine = lines.length > 0 ? lines.length - 1 : 0;
  if (lines.length > 0 && source.bestSimilarity) saidAtLine = source.bestSimilarity.index;
  return {
    text: promise.text,
    quote: promise.quote,
    who: promise.who,
    said_at_line: saidAtLine,
    due_text: promise.dueText,
    due_iso: promise.dueISO,
  };
}

export function mergeSummaryPromises(
  fromSummary: SummaryPromise[],
  live: LivePromise[],
  lines: TranscriptLine[],
): SummaryPromise[] {
  const merged: SummaryPromise[] = [];
  for (const p of fromSummary) {
    const snapped = snapSummaryPromise(p, lines);
    if (!snapped) continue;
    // Same quote on the same line is one promise; the same words on a
    // different line are a separate saying and stay separate.
    const duplicate = merged.some(
      (m) => m.said_at_line === snapped.said_at_line && normalizeText(m.quote) === normalizeText(snapped.quote),
    );
    if (!duplicate) merged.push(snapped);
  }
  for (const p of live) {
    const snapped = snapLivePromise(p, lines);
    const alreadyThere = merged.some(
      (m) =>
        m.said_at_line === snapped.said_at_line &&
        (similar(m.text, snapped.text) || similar(m.quote, snapped.quote)),
    );
    if (!alreadyThere) {
      merged.push(snapped);
    }
  }
  // The same commitment restated on a later line is still one promise:
  // near-identical promise text (high token overlap) collapses to the
  // earliest saying, so Summary never shows the same $240 refund twice.
  const deduped: SummaryPromise[] = [];
  for (const p of merged) {
    const restated = deduped.some(
      (m) => sharedTokenRatio(m.text, p.text) >= 0.8 && sharedTokenRatio(m.quote, p.quote) >= 0.5,
    );
    if (!restated) deduped.push(p);
  }
  return deduped.sort((a, b) => a.said_at_line - b.said_at_line);
}
