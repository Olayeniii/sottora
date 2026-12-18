import { useState } from "react";
import type { Promise_ } from "../lib/types";
import { fmtTime } from "../lib/time";

export default function PromiseStrip({
  promise,
  company,
}: {
  promise: Promise_;
  company: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setOpen((o) => !o)}
      className="w-full text-left rounded-card bg-promise-tint border border-promise-border p-4"
    >
      <div className="flex items-start gap-3">
        <PinIcon />
        <div className="flex-1">
          <div className="text-[11px] font-semibold tracking-[0.1em] text-persimmon-text">
            PROMISE CAPTURED ·{" "}
            <span className="mono-nums">{fmtTime(promise.saidAt)}</span>
          </div>
          <p className="mt-1 text-[15px] font-semibold text-ink leading-snug">
            {promise.text}
          </p>
          <p className="mt-0.5 text-sm text-muted">
            Said by {promise.who ?? "agent"}, {company}
          </p>
          {open && (
            <blockquote className="mt-2 pl-3 border-l-2 border-promise-border text-sm text-ink/80 italic">
              “{promise.quote}”
            </blockquote>
          )}
        </div>
      </div>
    </button>
  );
}

function PinIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className="mt-0.5 text-persimmon-text"
    >
      <path
        d="M14 3.5 20.5 10l-3 1-4 4 .5 4-2 2-4.5-4.5L3 22l4.5-5.5L3 12l2-2 4 .5 4-4 1-3Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.15"
      />
    </svg>
  );
}
