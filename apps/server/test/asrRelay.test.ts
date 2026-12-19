import assert from "node:assert/strict";
import { test } from "node:test";
import WebSocket, { WebSocketServer } from "ws";
import { buildServer } from "../src/index.js";
import { createNexusClient } from "../src/nexus.js";
import {
  authorizationHeaders,
  buildUpstreamUrl,
  getAsrAuthMode,
  normalizeUpstreamMessage,
} from "../src/asrRelay.js";
import { mockNexusTransport } from "../scripts/mockNexus.js";

test("buildUpstreamUrl sets language and verbose_json config", () => {
  const url = new URL(buildUpstreamUrl("wss://example.test/v1/audio/transcriptions/streaming", "en"));
  assert.equal(url.searchParams.get("language"), "en");
  assert.equal(url.searchParams.get("response_format"), "verbose_json");
  assert.equal(url.searchParams.get("timestamp_granularities"), "word,segment");
});

test("buildUpstreamUrl preserves an existing query string", () => {
  const url = new URL(buildUpstreamUrl("wss://example.test/stream?model=fw-asr", "es"));
  assert.equal(url.searchParams.get("model"), "fw-asr");
  assert.equal(url.searchParams.get("language"), "es");
});

test("authorizationHeaders uses the raw key by default and Bearer on retry", () => {
  assert.deepEqual(authorizationHeaders("test-key", "raw"), { Authorization: "test-key" });
  assert.deepEqual(authorizationHeaders("test-key", "bearer"), { Authorization: "Bearer test-key" });
});

test("normalizeUpstreamMessage maps an interim segment", () => {
  const events = normalizeUpstreamMessage({
    segments: [
      {
        id: 0,
        text: "The refund is two hundred",
        start: 1.2,
        end: 3.4,
        words: [{ word: "The", is_final: true }, { word: "hundred", is_final: false }],
      },
    ],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].id, "0");
  assert.equal(events[0].isFinal, false);
  assert.equal(events[0].start, 1.2);
  assert.equal(events[0].end, 3.4);
});

test("normalizeUpstreamMessage marks a segment final when its last word is final", () => {
  const events = normalizeUpstreamMessage({
    segments: [
      {
        id: 2,
        text: "within seven working days",
        words: [{ word: "within", is_final: true }, { word: "days", is_final: true }],
      },
    ],
  });
  assert.equal(events[0].isFinal, true);
});

test("normalizeUpstreamMessage finalizes older segments when a newer one arrives", () => {
  const events = normalizeUpstreamMessage({
    segments: [
      { id: 1, text: "second line", words: [{ word: "second", is_final: false }] },
      { id: 0, text: "first line", words: [{ word: "first", is_final: false }] },
    ],
  });
  assert.equal(events.length, 2);
  assert.equal(events[0].id, "0");
  assert.equal(events[0].isFinal, true);
  assert.equal(events[1].id, "1");
  assert.equal(events[1].isFinal, false);
});

test("normalizeUpstreamMessage handles single-segment and plain shapes", () => {
  assert.deepEqual(normalizeUpstreamMessage({ segment_id: 7, text: "hello there", is_final: true }), [
    { type: "transcript", id: "7", text: "hello there", isFinal: true },
  ]);
  assert.deepEqual(normalizeUpstreamMessage({ text: "plain words" }), [
    { type: "transcript", id: "0", text: "plain words", isFinal: false },
  ]);
});

test("normalizeUpstreamMessage skips empty and garbage payloads", () => {
  assert.deepEqual(normalizeUpstreamMessage(null), []);
  assert.deepEqual(normalizeUpstreamMessage("nope"), []);
  assert.deepEqual(normalizeUpstreamMessage({ segments: [{ id: 0, text: "   " }] }), []);
  assert.deepEqual(normalizeUpstreamMessage({ unrelated: true }), []);
});

test("relay pipes audio to the upstream and streams transcripts back", async () => {
  const seen: { authorization?: string; binaryBytes: number; url?: string } = { binaryBytes: 0 };
  const upstream = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise<void>((resolve) => upstream.once("listening", resolve));
  const address = upstream.address();
  assert.ok(address && typeof address === "object");

  upstream.on("connection", (ws, req) => {
    seen.authorization = req.headers.authorization;
    seen.url = req.url;
    ws.on("message", (data: WebSocket.RawData, isBinary: boolean) => {
      if (!isBinary) return;
      seen.binaryBytes += Buffer.isBuffer(data) ? data.byteLength : Buffer.byteLength(data as ArrayBuffer);
      ws.send(
        JSON.stringify({
          segments: [
            {
              id: 0,
              text: "The refund is two hundred and forty dollars",
              start: 0.5,
              end: 2.5,
              words: [{ word: "The", is_final: true }, { word: "dollars", is_final: false }],
            },
          ],
        }),
      );
      ws.send(
        JSON.stringify({
          segments: [
            {
              id: 0,
              text: "The refund is two hundred and forty dollars within seven working days",
              start: 0.5,
              end: 4.0,
              words: [{ word: "The", is_final: true }, { word: "days", is_final: true }],
            },
          ],
        }),
      );
    });
  });

  const previousKey = process.env.FIREWORKS_API_KEY;
  const previousUrl = process.env.ASR_WS_URL;
  process.env.FIREWORKS_API_KEY = "relay-test-key";
  process.env.ASR_WS_URL = `ws://127.0.0.1:${address.port}/v1/audio/transcriptions/streaming`;

  const app = await buildServer(createNexusClient(mockNexusTransport()));
  await app.listen({ host: "127.0.0.1", port: 0 });
  const appAddress = app.server.address();
  assert.ok(appAddress && typeof appAddress === "object");

  try {
    const health = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(health.json().asr, "up");

    const messages: Array<Record<string, unknown>> = [];
    const client = new WebSocket(`ws://127.0.0.1:${appAddress.port}/ws/asr?lang=en`);
    await new Promise<void>((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });
    const finished = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out waiting for transcripts")), 5000);
      client.on("message", (data: WebSocket.RawData) => {
        try {
          const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
          messages.push(parsed);
          const finals = messages.filter((m) => m.type === "transcript" && m.isFinal === true);
          if (finals.length > 0) {
            clearTimeout(timer);
            resolve();
          }
        } catch {
          // Raw upstream forwards are JSON too; ignore anything else.
        }
      });
    });
    client.send(Buffer.alloc(3200));
    await finished;

    const status = messages.find((m) => m.type === "status");
    assert.equal(status?.asr, "up");
    const transcripts = messages.filter((m) => m.type === "transcript");
    assert.equal(transcripts.length, 2);
    assert.equal(transcripts[0].isFinal, false);
    assert.equal(transcripts[1].isFinal, true);
    assert.equal(transcripts[0].id, transcripts[1].id);
    assert.ok(String(transcripts[1].text).includes("seven working days"));

    assert.equal(seen.authorization, "relay-test-key");
    assert.equal(seen.binaryBytes, 3200);
    assert.ok(seen.url?.includes("language=en"));
    assert.equal(getAsrAuthMode(), "raw");

    client.close();
  } finally {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    if (previousKey === undefined) delete process.env.FIREWORKS_API_KEY;
    else process.env.FIREWORKS_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.ASR_WS_URL;
    else process.env.ASR_WS_URL = previousUrl;
  }
});
