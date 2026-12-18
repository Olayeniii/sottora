import { Routes, Route, Navigate } from "react-router-dom";
import Home from "./pages/Home";
import Cases from "./pages/Cases";
import Live from "./pages/Live";
import Summary from "./pages/Summary";
import FollowUp from "./pages/FollowUp";
import Routing from "./pages/Routing";
import Settings from "./pages/Settings";

export default function App() {
  return (
    // Desktop (md+): sand backdrop frames an ivory phone column with a hairline
    // border and soft shadow. Mobile stays a flat ivory column with no frame.
    <div className="min-h-dvh md:bg-sand md:py-8">
      <div
        className="
          mx-auto max-w-[430px] bg-ivory min-h-dvh
          md:min-h-0 md:h-[calc(100dvh-64px)] md:overflow-y-auto
          md:rounded-[28px] md:border md:border-line
          md:shadow-[0_24px_60px_-20px_rgba(33,26,43,0.25)]
        "
      >
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/cases" element={<Cases />} />
          <Route path="/live/:callId" element={<Live />} />
          <Route path="/summary/:callId" element={<Summary />} />
          <Route path="/followup/:callId" element={<FollowUp />} />
          <Route path="/routing" element={<Routing />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </div>
  );
}
