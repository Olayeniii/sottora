import { useNavigate, useParams } from "react-router-dom";

export default function Live() {
  const { callId } = useParams();
  const navigate = useNavigate();
  return (
    <div className="px-5 pt-5 pb-8">
      <header className="flex items-center justify-between">
        <span className="inline-flex items-center gap-2 rounded-full bg-ink text-ivory px-3 h-8 text-sm font-medium">
          <span className="w-2 h-2 rounded-full bg-persimmon animate-pulse" />
          Live · 00:00
        </span>
        <button
          type="button"
          onClick={() => navigate(`/summary/${callId}`)}
          className="rounded-full bg-ink text-ivory px-4 h-9 text-sm font-semibold"
        >
          End call
        </button>
      </header>
      <p className="mt-6 text-sm text-muted">
        Live screen scaffolded. Ears wires the mic + transcript here; Brain wires
        coach and promise cards.
      </p>
    </div>
  );
}
