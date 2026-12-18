// Placeholder lockup until the SVG trace from the brand board is ready.
// Trace into apps/web/src/brand/ before launch (spec §9.1).
export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <div className="flex items-center gap-2" aria-label="Sottora">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <path
          d="M23 7c-2.4-1.6-5.3-2-7.6-1-2.3 1-3.6 3.2-3.1 5.3.5 2 2.5 3 5.3 3.5l1.9.3c3 .5 5 1.6 5.5 3.7.5 2.2-.9 4.4-3.3 5.4-2.4 1-5.5.6-7.9-1"
          stroke="#211A2B"
          strokeWidth="2.5"
          strokeLinecap="round"
          fill="none"
        />
        <rect x="13.5" y="13.5" width="5" height="2.5" rx="1" fill="#F07855" />
        <rect x="13.5" y="17" width="5" height="2.5" rx="1" fill="#F07855" />
      </svg>
      <span className="text-[22px] font-bold tracking-tight text-ink">sottora</span>
    </div>
  );
}
