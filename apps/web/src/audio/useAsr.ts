import { useCallback, useEffect, useRef, useState } from "react";
import { createAsr, type Asr, type AsrLine, type AsrSource, type AsrStatus } from "./asrClient";

export type { AsrLine, AsrSource, AsrStatus };

export function useAsr(source: AsrSource, onLine: (l: AsrLine) => void, lang = "en") {
  const [status, setStatus] = useState<AsrStatus>("idle");
  const [error, setError] = useState<string | undefined>();
  const asr = useRef<Asr | null>(null);
  const cb = useRef(onLine);
  cb.current = onLine;

  const start = useCallback(async () => {
    asr.current?.stop();
    asr.current = createAsr({
      source,
      lang,
      onLine: (l) => cb.current(l),
      onStatus: (s, m) => { setStatus(s); setError(m); },
    });
    await asr.current.start();
  }, [source, lang]);

  const stop = useCallback(() => asr.current?.stop(), []);
  useEffect(() => () => asr.current?.stop(), []);

  return { status, error, start, stop };
}
