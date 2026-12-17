import type { FastifyInstance } from "fastify";
import type { NexusClient } from "../nexus.js";
import { deepMessages } from "../prompts.js";
import { deepModelSchema, deepRequestSchema, parseModelJson } from "../schemas.js";
import type { DeepResponse } from "../types.js";

export function registerDeep(app: FastifyInstance, nexus: NexusClient): void {
  app.post("/api/deep", async (request, reply) => {
    const body = deepRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_body" });

    let result;
    try {
      result = await nexus.call("deep", deepMessages(body.data));
    } catch (err) {
      request.log.warn({ err }, "deep lane unavailable");
      return reply.code(503).send({ error: "nexus_unavailable" });
    }

    const parsed = parseModelJson(deepModelSchema, result.text);
    if (!parsed) {
      request.log.warn("deep lane returned unreadable JSON; dropping result");
      return { items: [], meta: result.meta } satisfies DeepResponse;
    }
    return { items: parsed.items, meta: result.meta } satisfies DeepResponse;
  });
}
