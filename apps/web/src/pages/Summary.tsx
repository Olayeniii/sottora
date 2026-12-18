import { Link, useParams } from "react-router-dom";

export default function Summary() {
  const { callId } = useParams();
  return (
    <div className="px-5 pt-5 pb-8">
      <Link to="/" className="text-sm text-muted">
        ← Back
      </Link>
      <h1 className="mt-4 text-[22px] font-bold">Call summary</h1>
      <p className="mt-2 text-sm text-muted">
        Scaffold for call {callId}. Will render outcome, promises, watch items,
        routing line, and the draft follow-up CTA.
      </p>
      <Link
        to={`/followup/${callId}`}
        className="mt-6 inline-flex items-center justify-center w-full h-[54px] rounded-input bg-persimmon text-ink font-semibold"
      >
        Draft follow-up email
      </Link>
    </div>
  );
}
