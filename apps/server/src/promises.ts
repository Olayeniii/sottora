// Merge the summary lane's promises with the ones captured live (SPEC §6.3).
// Live capture wins for timestamps on the client, which holds the real
// saidAt times; here we make sure no live promise is lost when the summary
// model misses it, and no promise is duplicated when both found it.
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

function similar(a: string, b: string): boolean {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return false;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.min(ta.size, tb.size) >= 0.5;
}

function lineIndexForQuote(lines: TranscriptLine[], quote: string): number {
  const needle = quote.toLowerCase().slice(0, 40);
  const idx = lines.findIndex((l) => l.text.toLowerCase().includes(needle));
  return idx >= 0 ? idx : 0;
}

export function mergeSummaryPromises(
  fromSummary: SummaryPromise[],
  live: LivePromise[],
  lines: TranscriptLine[],
): SummaryPromise[] {
  const merged = [...fromSummary];
  for (const p of live) {
    const alreadyThere = merged.some((m) => similar(m.text, p.text) || similar(m.quote, p.quote));
    if (!alreadyThere) {
      merged.push({
        text: p.text,
        quote: p.quote,
        who: p.who,
        said_at_line: lineIndexForQuote(lines, p.quote),
        due_text: p.dueText,
        due_iso: p.dueISO,
      });
    }
  }
  return merged.sort((a, b) => a.said_at_line - b.said_at_line);
}
