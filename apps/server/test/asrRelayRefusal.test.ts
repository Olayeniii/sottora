import assert from "node:assert/strict";
import { test } from "node:test";
import WebSocket, { WebSocketServer } from "ws";
import { buildServer } from "../src/index.js";
import { getAsrAuthMode } from "../src/asrRelay.js";
import { createNexusClient } from "../src/nexus.js";
import { mockNexusTransport } from "../scripts/mockNexus.js";

const UPSTREAM_PATH = "/v1/audio/transcriptions/streaming";

// Saves the relay env vars, applies the given values (undefined deletes
// them), and returns a restore function for the test's finally block.
function setRelayEnv(key: string | undefined, url: string | undefined): () => void {
  const previousKey = process.env.FIREWORKS_API_KEY;
  const previousUrl = process.env.ASR_WS_URL;
  if (key === undefined) delete process.env.FIREWORKS_API_KEY;
  else process.env.FIREWORKS_API_KEY = key;
  if (url === undefined) delete process.env.ASR_WS_URL;
  else process.env.ASR_WS_URL = url;
  return () => {
    if (previousKey === undefined) delete process.env.FIREWORKS_API_KEY;
    else process.env.FIREWORKS_API_KEY = previousKey;
    if (previousUrl === undefined) delete process.env.ASR_WS_URL;
    else process.env.ASR_WS_URL = previousUrl;
  };
}

// Starts a mock upstream server that lets the test decide per handshake.
// decide receives the Authorization header and returns a status code to
// refuse the handshake with, or undefined to accept it.
async function startUpstream(
  decide: (authorization: string | undefined) => number | undefined,
): Promise<WebSocketServer> {
  const server = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    verifyClient: (info, done) => {
      const status = decide(info.req.headers.authorization);
      if (status === undefined) done(true);
      else done(false, status, "Refused");
    },
  });
  await new Promise<void>((resolve) => server.once("listening", resolve));
  return server;
}

// Boots the relay server against the mocked Nexus transport and returns it
// together with the port it is listening on.
async function startRelay(): Promise<{ app: Awaited<ReturnType<typeof buildServer>>; port: number }> {
  const app = await buildServer(createNexusClient(mockNexusTransport()));
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  assert.ok(address && typeof address === "object");
  return { app, port: address.port };
}

function upstreamPort(server: WebSocketServer): number {
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return address.port;
}

// Connects to the relay, collects every JSON message (non-JSON frames are
// ignored on purpose: the relay forwards raw upstream text unchanged), and
// resolves when the relay closes the socket. Rejects if the relay never
// closes.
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

// Connects to the relay, collects every JSON message (non-JSON frames are
// ignored on purpose: the relay forwards raw upstream text unchanged), and
// resolves once the relay reports asr "up". The caller is responsible for
// closing the returned client.
async function openLiveSession(
  port: number,
): Promise<{ client: WebSocket; messages: Array<Record<string, unknown>> }> {
  const messages: Array<Record<string, unknown>> = [];
  const client = new WebSocket(`ws://127.0.0.1:${port}/ws/asr?lang=en`);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("relay never reported asr up")), 5000);
    client.on("message", (data: WebSocket.RawData) => {
      try {
        const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
        messages.push(parsed);
        if (parsed.type === "status" && parsed.asr === "up") {
          clearTimeout(timer);
          resolve();
        }
      } catch {
        // ignore non-JSON
      }
    });
    client.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  return { client, messages };
}

// Closes a relay client, if it is still open, and waits for the socket to
// settle so the test's cleanup cannot leave dangling connections.
async function closeClient(client: WebSocket): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    if (client.readyState === WebSocket.CLOSED) return resolve();
    const timer = setTimeout(() => reject(new Error("relay client did not close")), 5000);
    client.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
    client.once("error", () => {
      clearTimeout(timer);
      resolve();
    });
    if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
      client.close();
    }
  });
}

function assertRefused(
  messages: Array<Record<string, unknown>>,
  expectedNote: string,
  label: string,
): void {
  const status = messages.find((m) => m.type === "status");
  assert.ok(status, `${label}: expected a status event`);
  assert.equal(status.asr, "down", `${label}: expected asr down`);
  assert.equal(
    status.note,
    expectedNote,
    `${label}: unexpected note, got: ${String(status.note)}`,
  );
  assert.equal(
    messages.some((m) => m.type === "status" && m.asr === "up"),
    false,
    `${label}: relay must not report up after a refusal`,
  );
  assert.equal(messages.some((m) => m.type === "transcript"), false, `${label}: no transcripts expected`);
}

test("relay reports status down and closes cleanly when the upstream handshake returns 503", async () => {
  let upstreamAttempts = 0;
  const upstream = await startUpstream(() => {
    upstreamAttempts += 1;
    return 503;
  });
  const restoreEnv = setRelayEnv(
    "refusal-test-key",
    `ws://127.0.0.1:${upstreamPort(upstream)}${UPSTREAM_PATH}`,
  );
  const { app, port } = await startRelay();

  try {
    // Four refused sessions in a row, one more than MAX_SESSIONS_PER_IP (3).
    // This checks that a refused session releases its per-IP slot: if a slot
    // leaked, the fourth session would be refused with "Too many live
    // sessions" instead of the 503 note. The cap itself has its own test
    // below; this loop does not exercise it.
    for (let i = 0; i < 4; i++) {
      const messages = await runRefusedSession(port);
      const label = `session ${i + 1}`;
      assertRefused(messages, "Transcription service refused the connection (503)", label);
    }
    // One handshake attempt per session: the relay retries only on 401.
    assert.equal(upstreamAttempts, 4);
  } finally {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    restoreEnv();
  }
});

test("relay retries the handshake once with a Bearer header after a 401 and reports up", async () => {
  const authorizations: Array<string | undefined> = [];
  const upstream = await startUpstream((authorization) => {
    authorizations.push(authorization);
    // Only the raw-key handshake is refused; the Bearer retry gets through.
    return authorization === "Bearer refusal-test-key" ? undefined : 401;
  });
  const restoreEnv = setRelayEnv(
    "refusal-test-key",
    `ws://127.0.0.1:${upstreamPort(upstream)}${UPSTREAM_PATH}`,
  );
  const { app, port } = await startRelay();

  try {
    const { client, messages } = await openLiveSession(port);
    // Exactly two handshakes: the raw key first, then the Bearer retry.
    assert.deepEqual(authorizations, ["refusal-test-key", "Bearer refusal-test-key"]);
    // The retry must not leak a spurious "down" status before the "up".
    const firstStatus = messages.find((m) => m.type === "status");
    assert.ok(firstStatus, "expected a status event");
    assert.equal(firstStatus.asr, "up");
    // The successful retry is remembered as the working auth mode.
    assert.equal(getAsrAuthMode(), "bearer");
    await closeClient(client);
  } finally {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    restoreEnv();
  }
});

test("relay reports status down after the Bearer retry is also refused with 401", async () => {
  let upstreamAttempts = 0;
  const upstream = await startUpstream(() => {
    upstreamAttempts += 1;
    return 401;
  });
  const restoreEnv = setRelayEnv(
    "refusal-test-key",
    `ws://127.0.0.1:${upstreamPort(upstream)}${UPSTREAM_PATH}`,
  );
  const { app, port } = await startRelay();

  try {
    const messages = await runRefusedSession(port);
    assertRefused(messages, "Transcription service refused the connection (401)", "session 1");
    // Exactly two handshakes: the raw key plus one Bearer retry, no loop.
    assert.equal(upstreamAttempts, 2);
  } finally {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    restoreEnv();
  }
});

test("relay reports status down when the upstream is unreachable and still releases the session slot", async () => {
  // Nothing listens on port 1 of the loopback interface, so the upstream
  // handshake fails with a connection error rather than an HTTP refusal.
  const restoreEnv = setRelayEnv("refusal-test-key", `ws://127.0.0.1:1${UPSTREAM_PATH}`);
  const { app, port } = await startRelay();

  try {
    // Two sessions: the second proves the first released its per-IP slot.
    for (let i = 0; i < 2; i++) {
      const messages = await runRefusedSession(port);
      assertRefused(messages, "Could not reach the transcription service", `session ${i + 1}`);
    }
  } finally {
    await app.close();
    restoreEnv();
  }
});

test("relay refuses the session when no ASR credentials are configured", async () => {
  const restoreEnv = setRelayEnv(undefined, undefined);
  const { app, port } = await startRelay();

  try {
    const messages = await runRefusedSession(port);
    assertRefused(messages, "ASR relay is not configured on this server", "session 1");
  } finally {
    await app.close();
    restoreEnv();
  }
});

test("relay refuses the fourth live session from the same IP and admits a new one once a slot frees up", async () => {
  const upstream = await startUpstream(() => undefined);
  const restoreEnv = setRelayEnv(
    "refusal-test-key",
    `ws://127.0.0.1:${upstreamPort(upstream)}${UPSTREAM_PATH}`,
  );
  const { app, port } = await startRelay();
  const liveSessions: WebSocket[] = [];

  try {
    // MAX_SESSIONS_PER_IP is 3: the first three sessions go live...
    for (let i = 0; i < 3; i++) {
      liveSessions.push((await openLiveSession(port)).client);
    }
    // ...and the fourth is refused without the upstream ever seeing it.
    const refused = await runRefusedSession(port);
    assertRefused(refused, "Too many live sessions from this connection", "session 4");
    // Closing one live session frees its slot, so a new session is admitted.
    const freed = liveSessions.pop();
    assert.ok(freed);
    await closeClient(freed);
    liveSessions.push((await openLiveSession(port)).client);
  } finally {
    for (const client of liveSessions) await closeClient(client);
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    restoreEnv();
  }
});
