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
    <div className="mx-auto max-w-[430px] min-h-dvh bg-ivory">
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
  );
}
