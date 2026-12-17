import type { FastifyInstance } from "fastify";
import type { NexusClient } from "../nexus.js";
import { coachMessages } from "../prompts.js";
import { coachModelSchema, coachRequestSchema, parseModelJson } from "../schemas.js";
import type { CoachResponse } from "../types.js";

export function registerCoach(app: FastifyInstance, nexus: NexusClient): void {
  app.post("/api/coach", async (request, reply) => {
    const body = coachRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_body" });

    let result;
    try {
      result = await nexus.call("coach", coachMessages(body.data));
    } catch (err) {
      request.log.warn({ err }, "coach lane unavailable");
      return reply.code(503).send({ error: "nexus_unavailable" });
    }

    const parsed = parseModelJson(coachModelSchema, result.text);
    if (!parsed) {
      // Unreadable model output is dropped, never shown. The transcript keeps moving.
      request.log.warn("coach lane returned unreadable JSON; dropping result");
      const empty: CoachResponse = {
        speaker: "unknown",
        card: null,
        promise: null,
        ref_number: null,
        meta: result.meta,
      };
      return empty;
    }
    return { ...parsed, meta: result.meta } satisfies CoachResponse;
  });
}
