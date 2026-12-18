import type { Card } from "../lib/types";
import ModelBadge from "./ModelBadge";

export default function CoachCard({
  card,
  hero = false,
  onDone,
}: {
  card: Card;
  hero?: boolean;
  onDone?: () => void;
}) {
  if (hero) {
    return (
      <article className="rounded-hero bg-ink text-ivory p-5 shadow-card">
        <div className="text-[11px] font-semibold tracking-[0.12em] text-persimmon">
          SAY THIS NOW
        </div>
        <p className="mt-2 text-[23px] font-bold leading-snug">{card.say}</p>
        {card.why && <p className="mt-2 text-sm text-ivory/70">{card.why}</p>}
        <div className="mt-4 flex items-center justify-between">
          <ModelBadge model={card.model} latencyMs={card.latencyMs} tone="dark" />
          <button
            type="button"
            onClick={onDone}
            className="rounded-full bg-persimmon text-ink font-semibold px-4 h-9 text-sm"
          >
            Done
          </button>
        </div>
      </article>
    );
  }
  const tone =
    card.kind === "watch" ? "border-promise-border" : "border-line";
  return (
    <article className={`rounded-card bg-surface p-4 border ${tone}`}>
      <div className="text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">
        {card.kind === "rights"
          ? "Worth asking"
          : card.kind === "watch"
            ? "Worth watching"
            : "Say this"}
      </div>
      <p className="mt-1 text-[15px] font-medium leading-snug">{card.say}</p>
      {card.why && <p className="mt-1 text-sm text-muted">{card.why}</p>}
      <div className="mt-2">
        <ModelBadge model={card.model} latencyMs={card.latencyMs} />
      </div>
    </article>
  );
}
