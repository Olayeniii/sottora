import type { FastifyInstance } from "fastify";
import type { NexusClient } from "../nexus.js";
import { mergeSummaryPromises } from "../promises.js";
import { summaryMessages } from "../prompts.js";
import { parseModelJson, summaryModelSchema, summaryRequestSchema } from "../schemas.js";
import type { SummaryResponse } from "../types.js";

export function registerSummary(app: FastifyInstance, nexus: NexusClient): void {
  app.post("/api/summary", async (request, reply) => {
    const body = summaryRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_body" });

    let result;
    try {
      result = await nexus.call("summary", summaryMessages(body.data));
    } catch (err) {
      request.log.warn({ err }, "summary lane unavailable");
      return reply.code(503).send({ error: "nexus_unavailable" });
    }

    const parsed = parseModelJson(summaryModelSchema, result.text);
    if (!parsed) {
      request.log.warn("summary lane returned unreadable JSON");
      return reply.code(502).send({ error: "model_unreadable", meta: result.meta });
    }

    const promises = mergeSummaryPromises(parsed.promises, body.data.promises, body.data.lines);
    return { ...parsed, promises, meta: result.meta } satisfies SummaryResponse;
  });
}
