import { Link, useParams, useSearchParams } from "react-router-dom";

export default function FollowUp() {
  const { callId } = useParams();
  const [sp] = useSearchParams();
  const kind = sp.get("kind") === "escalate" ? "Escalation" : "Follow-up";
  return (
    <div className="px-5 pt-5 pb-8">
      <Link to={`/summary/${callId}`} className="text-sm text-muted">
        ← Back
      </Link>
      <h1 className="mt-4 text-[22px] font-bold">{kind} email</h1>
      <p className="mt-2 text-sm text-muted">
        Scaffold: Polite | Firm toggle, To row, subject, body, Copy / Open in
        mail buttons.
      </p>
    </div>
  );
}
