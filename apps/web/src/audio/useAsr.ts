// Live speech capture (SPEC §7). Fireworks path: microphone -> AudioWorklet
// (16 kHz mono PCM16) -> /ws/asr relay -> normalized transcript events.
// Browser path: the Web Speech API, labelled "not Fireworks" in the UI and
// used only when the relay is down or the user picks it in Settings.
import { useEffect, useRef, useState } from "react";

// Served from public/ so every browser loads the worklet as a real file
// (data-URL worklet modules are unreliable on Safari).
const micWorkletUrl = "/mic-worklet.js";

export type AsrStatus =
  | "idle"
  | "starting"
  | "listening"
  | "reconnecting"
  | "down"
  | "error"
  | "stopped";

export interface AsrTranscript {
  id: string;
  text: string;
  isFinal: boolean;
  start?: number;
  end?: number;
}

export interface UseAsrOptions {
  lang?: string;
  source: "fireworks" | "browser";
  onTranscript: (t: AsrTranscript) => void;
  onStatus: (s: AsrStatus, note?: string) => void;
}

const MAX_RECONNECTS = 3;
const STOP_FLUSH_MS = 800;

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechResultEventLike {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as new () => SpeechRecognitionLike) : null;
}

export class AsrSession {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private worklet: AudioWorkletNode | null = null;
  private socket: WebSocket | null = null;
  private recognition: SpeechRecognitionLike | null = null;
  private buffered: ArrayBuffer[] = [];
  private bufferedBytes = 0;
  private started = false;
  private stopping = false;
  private reconnects = 0;
  private fellBack = false;
  private reconnectTimer: number | null = null;

  constructor(private options: UseAsrOptions) {}

  private status(s: AsrStatus, note?: string) {
    this.options.onStatus(s, note);
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.stopping = false;
    this.reconnects = 0;
    this.status("starting");
    try {
      if (this.options.source === "browser") this.startBrowser();
      else await this.startFireworks();
    } catch (err) {
      this.started = false;
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        this.status("error", "Microphone permission was denied.");
      } else {
        this.status("error", "The microphone could not start on this device.");
      }
    }
  }

  private async startFireworks(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    });
    this.context = new AudioContext();
    await this.context.resume().catch(() => {});
    await this.context.audioWorklet.addModule(micWorkletUrl);
    const source = this.context.createMediaStreamSource(this.stream);
    this.worklet = new AudioWorkletNode(this.context, "sottora-mic");
    const silent = this.context.createGain();
    silent.gain.value = 0;
    source.connect(this.worklet);
    this.worklet.connect(silent);
    silent.connect(this.context.destination);
    this.worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      this.sendAudio(event.data);
    };
    this.connectSocket();
  }

  private connectSocket() {
    const lang = this.options.lang ?? "en";
    const scheme = location.protocol === "https:" ? "wss://" : "ws://";
    const socket = new WebSocket(`${scheme}${location.host}/ws/asr?lang=${encodeURIComponent(lang)}`);
    socket.binaryType = "arraybuffer";
    this.socket = socket;

    socket.onopen = () => {
      for (const chunk of this.buffered) socket.send(chunk);
      this.buffered = [];
      this.bufferedBytes = 0;
    };
    socket.onmessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(event.data) as Record<string, unknown>;
      } catch {
        return;
      }
      if (parsed.type === "status") {
        if (parsed.asr === "up") {
          this.reconnects = 0;
          this.status("listening");
        } else if (!this.fellBack && !this.stopping) {
          // Relay refused or upstream down (e.g. Fireworks 503): fall
          // back to browser speech once instead of reconnect-looping.
          this.fellBack = true;
          this.socket?.close();
          this.socket = null;
          this.worklet?.disconnect();
          this.worklet = null;
          this.stream?.getTracks().forEach((track) => track.stop());
          this.stream = null;
          if (this.context && this.context.state !== "closed") void this.context.close();
          this.context = null;
          if (this.startBrowser()) {
            this.status(
              "listening",
              "Transcription service is busy, using browser speech for this call.",
            );
          }
        }
        return;
      }
      if (parsed.type === "transcript" && typeof parsed.text === "string") {
        this.options.onTranscript({
          id: String(parsed.id ?? "0"),
          text: parsed.text,
          isFinal: parsed.isFinal === true,
          start: typeof parsed.start === "number" ? parsed.start : undefined,
          end: typeof parsed.end === "number" ? parsed.end : undefined,
        });
      }
      // Messages carrying a segments array are the raw upstream forward;
      // the normalized transcript events above are what the UI consumes.
    };
    socket.onclose = () => {
      if (this.stopping || !this.started || this.fellBack) return;
      if (this.reconnects < MAX_RECONNECTS) {
        this.reconnects += 1;
        this.status("reconnecting", "Reconnecting… your transcript so far is safe.");
        this.reconnectTimer = window.setTimeout(() => this.connectSocket(), 1000);
      } else {
        this.status("error", "The live connection dropped. Your transcript so far is saved.");
      }
    };
    socket.onerror = () => {
      // onclose follows and drives reconnect/error handling.
    };
  }

  private sendAudio(chunk: ArrayBuffer) {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(chunk);
      return;
    }
    this.buffered.push(chunk);
    this.bufferedBytes += chunk.byteLength;
    while (this.bufferedBytes > 64 * 1024 && this.buffered.length > 0) {
      this.bufferedBytes -= this.buffered.shift()!.byteLength;
    }
  }

  private startBrowser(): boolean {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      this.started = false;
      this.status("error", "Browser speech is not available in this browser.");
      return false;
    }
    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    const lang = this.options.lang ?? "en";
    recognition.lang = lang === "en" ? "en-US" : lang;
    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0].transcript.trim();
        if (!text) continue;
        this.options.onTranscript({ id: `browser-${i}`, text, isFinal: result.isFinal });
      }
    };
    recognition.onerror = (event) => {
      // Surface fatal speech errors instead of sitting on "Listening…"
      // forever; no-speech/aborted are transient and the onend restart
      // loop below handles them.
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        this.started = false;
        this.status("error", "Microphone permission was denied.");
      } else if (event.error === "audio-capture") {
        this.started = false;
        this.status("error", "The microphone could not start on this device.");
      } else if (event.error === "network") {
        this.started = false;
        this.status(
          "error",
          "Browser speech lost its connection. Check your internet and try again.",
        );
      }
    };
    recognition.onend = () => {
      if (this.started && !this.stopping) {
        window.setTimeout(() => {
          if (this.started && !this.stopping) {
            try {
              recognition.start();
            } catch {
              // Already running; the next onend will retry.
            }
          }
        }, 300);
      }
    };
    this.recognition = recognition;
    recognition.start();
    this.status("listening");
    return true;
  }

  async stop(): Promise<void> {
    if (!this.started) return;
    this.stopping = true;
    this.started = false;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Already stopped.
      }
      this.recognition = null;
    }

    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.worklet?.port.postMessage({ type: "flush" });
      this.socket.send(JSON.stringify({ type: "stop" }));
      await new Promise((resolve) => setTimeout(resolve, STOP_FLUSH_MS));
    }
    this.socket?.close();
    this.socket = null;
    this.worklet?.disconnect();
    this.worklet = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.context && this.context.state !== "closed") await this.context.close();
    this.context = null;
    this.status("stopped");
  }
}

/** Thin React wrapper around AsrSession; cleans up on unmount. */
export function useAsr(options: UseAsrOptions) {
  const [status, setStatus] = useState<AsrStatus>("idle");
  const [note, setNote] = useState<string | undefined>(undefined);
  const sessionRef = useRef<AsrSession | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    return () => {
      void sessionRef.current?.stop();
      sessionRef.current = null;
    };
  }, []);

  async function start() {
    if (!sessionRef.current) {
      sessionRef.current = new AsrSession({
        lang: optionsRef.current.lang,
        source: optionsRef.current.source,
        onTranscript: (t) => optionsRef.current.onTranscript(t),
        onStatus: (s, n) => {
          setStatus(s);
          setNote(n);
          optionsRef.current.onStatus(s, n);
        },
      });
    }
    await sessionRef.current.start();
  }

  async function stop() {
    await sessionRef.current?.stop();
  }

  return { status, note, start, stop };
}
