import type { Line } from "../lib/types";
import { fmtTime } from "../lib/time";

export default function Transcript({
  lines,
  onFlip,
  listening = true,
}: {
  lines: Line[];
  onFlip?: (id: string) => void;
  listening?: boolean;
}) {
  const tail = lines.slice(-4);
  return (
    <section className="rounded-card bg-surface border border-line p-4">
      <header className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold text-muted uppercase tracking-wide">
          Transcript
        </h3>
        {listening && (
          <span className="inline-flex items-center gap-1.5 text-xs text-good-text">
            <span
              className="w-2 h-2 rounded-full bg-good-text animate-pulse"
              aria-hidden
            />
            listening
          </span>
        )}
      </header>
      {tail.length === 0 ? (
        <p className="text-sm text-muted italic">
          Listening… tips appear when they'll help.
        </p>
      ) : (
        <ul className="space-y-2">
          {tail.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                className="w-full text-left"
                onClick={() => onFlip?.(l.id)}
                aria-label="Tap to flip speaker"
              >
                <span
                  className={`mono-nums text-[11px] ${
                    l.speaker === "unknown" ? "text-muted/60" : "text-muted"
                  }`}
                >
                  {l.speaker === "unknown"
                    ? "?"
                    : l.speaker === "you"
                      ? "You"
                      : "Agent"}{" "}
                  · {fmtTime(l.t)}
                </span>
                <p className="text-[15px] leading-snug">{l.text}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
