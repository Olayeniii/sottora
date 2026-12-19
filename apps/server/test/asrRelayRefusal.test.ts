import assert from "node:assert/strict";
import { test } from "node:test";
import WebSocket, { WebSocketServer } from "ws";
import { buildServer } from "../src/index.js";
import { createNexusClient } from "../src/nexus.js";
import { mockNexusTransport } from "../scripts/mockNexus.js";

// Connects to the relay, collects every JSON message, and resolves when the
// relay closes the socket. Rejects if the relay never closes.
async function runRefusedSession(port: number): Promise<Array<Record<string, unknown>>> {
  const messages: Array<Record<string, unknown>> = [];
  const client = new WebSocket(`ws://127.0.0.1:${port}/ws/asr?lang=en`);
  client.on("message", (data: WebSocket.RawData) => {
    try {
      messages.push(JSON.parse(data.toString()) as Record<string, unknown>);
    } catch {
      // ignore non-JSON
    }
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("relay did not close after the upstream refusal")),
      5000,
    );
    client.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
    client.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  return messages;
}

test("relay reports status down and closes cleanly when the upstream handshake returns 503", async () => {
  let upstreamAttempts = 0;
  const upstream = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    verifyClient: (_info, done) => {
      upstreamAttempts += 1;
      done(false, 503, "Service Unavailable");
    },
  });
  await new Promise<void>((resolve) => upstream.once("listening", resolve));
  const address = upstream.address();
  assert.ok(address && typeof address === "object");

  const previousKey = process.env.FIREWORKS_API_KEY;
  const previousUrl = process.env.ASR_WS_URL;
  process.env.FIREWORKS_API_KEY = "refusal-test-key";
  process.env.ASR_WS_URL = `ws://127.0.0.1:${address.port}/v1/audio/transcriptions/streaming`;

  const app = await buildServer(createNexusClient(mockNexusTransport()));
  await app.listen({ host: "127.0.0.1", port: 0 });
  const appAddress = app.server.address();
  assert.ok(appAddress && typeof appAddress === "object");

  try {
    // Four sessions in a row (the cap is 3 per IP). If a refused session
    // leaked its slot, the fourth would say "Too many live sessions".
    for (let i = 0; i < 4; i++) {
      const messages = await runRefusedSession(appAddress.port);
      const statuses = messages.filter((m) => m.type === "status");
      assert.ok(statuses.length >= 1, `session ${i + 1}: expected a status event`);
      assert.equal(statuses[0].asr, "down");
      assert.ok(
        String(statuses[0].note).includes("503"),
        `session ${i + 1}: note should mention 503, got: ${String(statuses[0].note)}`,
      );
      assert.equal(
        messages.some((m) => m.type === "status" && m.asr === "up"),
        false,
        "relay must not report up after a refusal",
      );
      assert.equal(messages.some((m) => m.type === "transcript"), false);
    }
    // One handshake attempt per session: the relay retries only on 401.
    assert.equal(upstreamAttempts, 4);
  } finally {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    if (previousKey === undefined) delete process.env.FIREWORKS_API_KEY;
    else process.env.FIREWORKS_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.ASR_WS_URL;
    else process.env.ASR_WS_URL = previousUrl;
  }
});
