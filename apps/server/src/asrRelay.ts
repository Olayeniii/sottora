// Fireworks streaming ASR relay (SPEC §7.2). The browser sends 16 kHz mono
// PCM16 to /ws/asr; this relay opens the upstream Fireworks streaming
// transcription socket with the server-side key, pipes audio up, forwards
// upstream text events down unchanged, and also emits normalized
// {type:"transcript"} events the web client consumes. Audio is relayed
// only: never written to disk, and transcript text is never logged.
//
// Upstream shape (verified against the LiveKit FireworksAI plugin source,
// read 2026-12-19, and the Fireworks streaming docs): JSON messages carry
// { segments: [{ id, text, words: [{ word, is_final, ... }], start, end }] }.
// A segment is final when its last word has is_final true. End of stream is
// the text message {"checkpoint_id":"final"}.
import type { FastifyInstance } from "fastify";
import WebSocket from "ws";

export interface TranscriptEvent {
  type: "transcript";
  id: string;
  text: string;
  isFinal: boolean;
  start?: number;
  end?: number;
}

export type AsrAuthMode = "raw" | "bearer";

const MAX_SESSIONS_PER_IP = 3;
const MAX_SESSION_MS = 30 * 60 * 1000;
const MAX_BUFFER_BYTES = 256 * 1024;
const STOP_GRACE_MS = 500;

let lastAuthMode: AsrAuthMode = "raw";

/** Which Authorization form last opened the upstream successfully. */
export function getAsrAuthMode(): AsrAuthMode {
  return lastAuthMode;
}

export function authorizationHeaders(key: string, mode: AsrAuthMode): Record<string, string> {
  return { Authorization: mode === "bearer" ? `Bearer ${key}` : key };
}

export function buildUpstreamUrl(baseUrl: string, lang: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set("language", lang);
  url.searchParams.set("response_format", "verbose_json");
  url.searchParams.set("timestamp_granularities", "word,segment");
  url.searchParams.set("text_timeout_seconds", "1.0");
  return url.toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function segmentFinal(segment: Record<string, unknown>, isLatest: boolean): boolean {
  if (segment.is_final === true || segment.isFinal === true || segment.final === true) return true;
  const words = segment.words;
  if (Array.isArray(words) && words.length > 0) {
    const last = words[words.length - 1];
    if (isRecord(last) && last.is_final === true) return true;
  }
  // A newer segment in the same message supersedes this one.
  return !isLatest;
}

function toEvent(segment: Record<string, unknown>, isFinal: boolean): TranscriptEvent | null {
  const rawText = typeof segment.text === "string" ? segment.text : "";
  const text = rawText.trim();
  if (!text) return null;
  const rawId = segment.id ?? segment.segment_id ?? segment.segmentId;
  const event: TranscriptEvent = {
    type: "transcript",
    id: rawId === undefined || rawId === null ? "0" : String(rawId),
    text,
    isFinal,
  };
  if (typeof segment.start === "number" && Number.isFinite(segment.start)) event.start = segment.start;
  if (typeof segment.end === "number" && Number.isFinite(segment.end)) event.end = segment.end;
  return event;
}

/** Map one upstream JSON payload to normalized transcript events. */
export function normalizeUpstreamMessage(data: unknown): TranscriptEvent[] {
  if (!isRecord(data)) return [];

  if (Array.isArray(data.segments)) {
    const segments = data.segments.filter(isRecord);
    if (segments.length === 0) return [];
    const sorted = [...segments].sort((a, b) => {
      const ai = typeof a.id === "number" ? a.id : 0;
      const bi = typeof b.id === "number" ? b.id : 0;
      return ai - bi;
    });
    const events: TranscriptEvent[] = [];
    sorted.forEach((segment, index) => {
      const isLatest = index === sorted.length - 1;
      const event = toEvent(segment, segmentFinal(segment, isLatest));
      if (event) events.push(event);
    });
    return events;
  }

  const single = toEvent(
    data,
    data.is_final === true || data.isFinal === true || data.final === true,
  );
  return single ? [single] : [];
}

function validLang(raw: unknown): string {
  if (typeof raw === "string" && /^[a-z]{2}(-[A-Z]{2})?$/.test(raw)) return raw;
  const envLang = process.env.ASR_LANGUAGE;
  if (envLang && /^[a-z]{2}(-[A-Z]{2})?$/.test(envLang)) return envLang;
  return "en";
}

export async function registerAsrRelay(app: FastifyInstance): Promise<boolean> {
  const apiKey = process.env.FIREWORKS_API_KEY;
  const baseUrl = process.env.ASR_WS_URL;
  const configured = Boolean(apiKey && baseUrl);

  const sessionsByIp = new Map<string, number>();

  app.get("/ws/asr", { websocket: true }, (socket, request) => {
    const send = (payload: unknown) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
    };

    if (!configured || !apiKey || !baseUrl) {
      send({ type: "status", asr: "down", note: "ASR relay is not configured on this server" });
      socket.close();
      return;
    }

    const ip = request.ip || "unknown";
    const active = sessionsByIp.get(ip) ?? 0;
    if (active >= MAX_SESSIONS_PER_IP) {
      send({ type: "status", asr: "down", note: "Too many live sessions from this connection" });
      socket.close();
      return;
    }
    sessionsByIp.set(ip, active + 1);

    const key: string = apiKey;
    const lang = validLang((request.query as Record<string, unknown> | undefined)?.lang);
    const upstreamUrl = buildUpstreamUrl(baseUrl, lang);

    let upstream: WebSocket | null = null;
    let upstreamOpen = false;
    let authMode: AsrAuthMode = "raw";
    let retriedBearer = false;
    let clientClosed = false;
    let stopTimer: NodeJS.Timeout | null = null;
    const pendingAudio: Buffer[] = [];
    let pendingBytes = 0;

    const sessionTimer = setTimeout(() => {
      send({ type: "status", asr: "down", note: "Live session reached the 30 minute limit" });
      cleanup();
      socket.close();
    }, MAX_SESSION_MS);

    function cleanup() {
      clearTimeout(sessionTimer);
      if (stopTimer) clearTimeout(stopTimer);
      const count = sessionsByIp.get(ip) ?? 1;
      if (count <= 1) sessionsByIp.delete(ip);
      else sessionsByIp.set(ip, count - 1);
      if (upstream && upstream.readyState !== WebSocket.CLOSED) upstream.close();
      upstream = null;
    }

    function connectUpstream() {
      const ws = new WebSocket(upstreamUrl, {
        headers: authorizationHeaders(key, authMode),
      });
      upstream = ws;

      ws.on("open", () => {
        upstreamOpen = true;
        lastAuthMode = authMode;
        send({ type: "status", asr: "up" });
        for (const chunk of pendingAudio) ws.send(chunk);
        pendingAudio.length = 0;
        pendingBytes = 0;
      });

      ws.on("message", (data: WebSocket.RawData, isBinary: boolean) => {
        if (isBinary) return;
        const text = data.toString();
        // Forward the upstream event unchanged (SPEC §7.2), then the
        // normalized transcript events the web client consumes.
        if (socket.readyState === WebSocket.OPEN) socket.send(text);
        try {
          const parsed: unknown = JSON.parse(text);
          for (const event of normalizeUpstreamMessage(parsed)) send(event);
        } catch {
          // Non-JSON upstream text was already forwarded as-is.
        }
      });

      ws.on("unexpected-response", (_req, res) => {
        if (res.statusCode === 401 && !retriedBearer && !clientClosed) {
          retriedBearer = true;
          authMode = "bearer";
          ws.terminate();
          connectUpstream();
          return;
        }
        send({ type: "status", asr: "down", note: `Transcription service refused the connection (${res.statusCode})` });
        cleanup();
        socket.close();
      });

      ws.on("error", () => {
        // Ignore stale sockets: the pre-retry socket terminated after a 401
        // also emits "error", but it is no longer the current upstream.
        if (ws !== upstream) return;
        if (!upstreamOpen && !clientClosed) {
          send({ type: "status", asr: "down", note: "Could not reach the transcription service" });
        }
      });

      ws.on("close", () => {
        // Ignore stale sockets: the pre-retry socket terminated after a 401
        // also emits "close", but it is no longer the current upstream.
        if (ws !== upstream) return;
        upstreamOpen = false;
        if (!clientClosed) {
          cleanup();
          socket.close();
        }
      });
    }

    connectUpstream();

    socket.on("message", (data: WebSocket.RawData, isBinary: boolean) => {
      if (isBinary) {
        const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        if (upstream && upstreamOpen && upstream.readyState === WebSocket.OPEN) {
          upstream.send(chunk);
        } else {
          pendingAudio.push(chunk);
          pendingBytes += chunk.byteLength;
          while (pendingBytes > MAX_BUFFER_BYTES && pendingAudio.length > 0) {
            pendingBytes -= pendingAudio.shift()!.byteLength;
          }
        }
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!isRecord(parsed)) return;
      if (parsed.type === "ping") {
        if (upstreamOpen) send({ type: "status", asr: "up" });
        return;
      }
      if (parsed.type === "stop" || parsed.type === "checkpoint") {
        if (upstream && upstreamOpen && upstream.readyState === WebSocket.OPEN) {
          upstream.send(JSON.stringify({ checkpoint_id: "final" }));
          stopTimer = setTimeout(() => {
            cleanup();
            socket.close();
          }, STOP_GRACE_MS);
        } else {
          cleanup();
          socket.close();
        }
      }
    });

    socket.on("close", () => {
      clientClosed = true;
      cleanup();
    });
    socket.on("error", () => {
      clientClosed = true;
      cleanup();
    });
  });

  return configured;
}
