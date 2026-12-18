import type { FastifyInstance } from "fastify";
import { guardEmail } from "../emailGuard.js";
import type { NexusClient } from "../nexus.js";
import { emailMessages } from "../prompts.js";
import { emailModelSchema, emailRequestSchema, parseModelJson } from "../schemas.js";
import type { EmailResponse } from "../types.js";

export function registerEmail(app: FastifyInstance, nexus: NexusClient): void {
  app.post("/api/email", async (request, reply) => {
    const body = emailRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_body" });

    const lane = body.data.kind === "escalate" ? "escalate" : "email";
    let result;
    try {
      result = await nexus.call(lane, emailMessages(body.data));
    } catch (err) {
      request.log.warn({ err }, "email lane unavailable");
      return reply.code(503).send({ error: "nexus_unavailable" });
    }

    const parsed = parseModelJson(emailModelSchema, result.text);
    if (!parsed) {
      request.log.warn("email lane returned unreadable JSON");
      return reply.code(502).send({ error: "model_unreadable", meta: result.meta });
    }
    const guarded = guardEmail(body.data, parsed);
    return { ...guarded, meta: result.meta } satisfies EmailResponse;
  });
}
