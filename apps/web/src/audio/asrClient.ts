export type AsrLine = { id: string; text: string; isFinal: boolean };
export type AsrSource = "fireworks" | "browser";
export type AsrStatus = "idle" | "starting" | "listening" | "error";

export interface AsrOptions {
  source: AsrSource;
  lang?: string;
  onLine: (line: AsrLine) => void;
  onStatus?: (s: AsrStatus, msg?: string) => void;
}
export interface Asr { start(): Promise<void>; stop(): void }

export function createAsr(opts: AsrOptions): Asr {
  return opts.source === "browser" ? browserAsr(opts) : fireworksAsr(opts);
}

// ---------- Browser speech (Chrome only, NOT Fireworks) ----------
function browserAsr({ lang = "en", onLine, onStatus }: AsrOptions): Asr {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  let rec: any = null;
  let wanted = false;
  let run = 0;

  const begin = () => {
    const myRun = ++run;
    rec = new SR();
    rec.lang = lang === "en" ? "en-US" : lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onstart = () => onStatus?.("listening");
    rec.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = String(r[0].transcript).trim();
        if (text) onLine({ id: `b${myRun}-${i}`, text, isFinal: r.isFinal });
      }
    };
    rec.onerror = (e: any) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      wanted = false;
      onStatus?.("error", e.error);
    };
    // Chrome ends the session after silence, so restart while we still want it
    rec.onend = () => {
      if (wanted) setTimeout(() => wanted && begin(), 200);
      else onStatus?.("idle");
    };
    rec.start();
  };

  return {
    async start() {
      if (!SR) return onStatus?.("error", "Browser speech needs Chrome");
      wanted = true;
      onStatus?.("starting");
      begin();
    },
    stop() {
      wanted = false;
      rec?.stop();
    },
  };
}

// ---------- Fireworks via our server relay ----------
// TODO after ASR_NOTES.md is written: map the real upstream shape here.
function mapUpstream(_msg: any): AsrLine | null {
  return null;
}

function fireworksAsr({ lang = "en", onLine, onStatus }: AsrOptions): Asr {
  let ws: WebSocket | null = null;
  let ctx: AudioContext | null = null;
  let stream: MediaStream | null = null;
  let seen = 0;

  const stop = () => {
    ws?.close();
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close();
    ws = null; stream = null; ctx = null;
    onStatus?.("idle");
  };

  return {
    async start() {
      onStatus?.("starting");
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true },
        });
        ctx = new AudioContext();
        await ctx.resume();
        await ctx.audioWorklet.addModule(new URL("./mic-worklet.js", import.meta.url));

        const proto = location.protocol === "https:" ? "wss" : "ws";
        ws = new WebSocket(`${proto}://${location.host}/ws/asr?lang=${lang}`);
        ws.binaryType = "arraybuffer";
        ws.onopen = () => onStatus?.("listening");
        ws.onerror = () => onStatus?.("error", "Relay connection failed");
        ws.onclose = () => onStatus?.("idle");
        ws.onmessage = (ev) => {
          if (typeof ev.data !== "string") return;
          let msg: any;
          try { msg = JSON.parse(ev.data); } catch { return; }
          if (msg.type === "status") return;
          if (seen < 10) { seen++; console.log("[ASR upstream]", JSON.stringify(msg)); }
          const line = mapUpstream(msg);
          if (line) onLine(line);
        };

        const src = ctx.createMediaStreamSource(stream);
        const node = new AudioWorkletNode(ctx, "pcm-worklet");
        node.port.onmessage = (e) => {
          if (ws?.readyState === WebSocket.OPEN) ws.send(e.data);
        };
        const mute = ctx.createGain(); // keeps the worklet running, plays nothing
        mute.gain.value = 0;
        src.connect(node).connect(mute).connect(ctx.destination);
      } catch (err) {
        onStatus?.("error", String(err));
        stop();
      }
    },
    stop,
  };
}
