export default function ModelBadge({
  model,
  latencyMs,
  tone = "light",
}: {
  model: string;
  latencyMs: number;
  tone?: "light" | "dark";
}) {
  const color = tone === "dark" ? "text-ivory/70" : "text-muted";
  return (
    <span
      className={`mono-nums text-[11px] ${color}`}
      title="Which model Nexus Auto picked and how long the call took"
    >
      {model} · {latencyMs} ms · via Nexus Auto
    </span>
  );
}
