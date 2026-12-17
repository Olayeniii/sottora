import "dotenv/config";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import { createNexusClient, type NexusClient } from "./nexus.js";
import { registerCoach } from "./routes/coach.js";
import { registerDeep } from "./routes/deep.js";
import { registerEmail } from "./routes/email.js";
import { registerSummary } from "./routes/summary.js";
import type { HealthResponse } from "./types.js";

// ASR relay contract (Ears owns apps/server/src/asrRelay.ts):
// export async function registerAsrRelay(app: FastifyInstance): Promise<boolean>
// It registers GET /ws/asr (websocket) and returns true when the relay is live.
// Until that file lands, /ws/asr answers with a status-down message so the
// web app can fall back cleanly instead of hanging.
async function registerAsr(app: FastifyInstance): Promise<boolean> {
  try {
    const specifier = "./asrRelay.js";
    const mod = (await import(specifier)) as {
      registerAsrRelay?: (app: FastifyInstance) => Promise<boolean> | boolean;
    };
    if (typeof mod.registerAsrRelay === "function") {
      return Boolean(await mod.registerAsrRelay(app));
    }
  } catch {
    // Relay not present yet; fall through to the stub below.
  }
  app.get("/ws/asr", { websocket: true }, (socket) => {
    socket.send(JSON.stringify({ type: "status", asr: "down", note: "ASR relay not deployed yet" }));
    socket.close();
  });
  return false;
}

export async function buildServer(nexus: NexusClient = createNexusClient()): Promise<FastifyInstance> {
  const app = Fastify({ logger: true, bodyLimit: 64 * 1024 });

  await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
  await app.register(websocket);

  const asrUp = await registerAsr(app);

  app.get("/api/health", async (): Promise<HealthResponse> => ({
    ok: true,
    asr: asrUp ? "up" : "down",
    nexus: nexus.configured ? "up" : "down",
  }));

  registerCoach(app, nexus);
  registerDeep(app, nexus);
  registerSummary(app, nexus);
  registerEmail(app, nexus);

  // In production one process serves the built SPA, /api/* and /ws/asr (SPEC §4).
  const here = dirname(fileURLToPath(import.meta.url));
  const webDist = join(here, "../../web/dist");
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith("/api/") || request.url.startsWith("/ws/")) {
        return reply.code(404).send({ error: "not_found" });
      }
      return reply.sendFile("index.html");
    });
  }

  return app;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const port = Number(process.env.PORT ?? 8787);
  const app = await buildServer();
  await app.listen({ port, host: "0.0.0.0" });
}
