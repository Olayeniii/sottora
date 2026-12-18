// Sottora lockup: traced mark + DM Sans wordmark. Source raster lives at
// apps/web/src/brand/sottora-brand-board.png; the transparent mark PNG and
// matching SVG + favicon are served from public/brand/.
export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <div className="flex items-center gap-2" aria-label="Sottora">
      <img
        src="/brand/sottora-mark.png"
        alt=""
        aria-hidden
        style={{ height: size, width: "auto" }}
      />
      <span className="text-[22px] font-bold tracking-tight text-ink leading-none">
        sottora
      </span>
    </div>
  );
}
