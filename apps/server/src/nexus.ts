// Nexus Auto client (SPEC §5.1). Every runtime lane goes through model "auto"
// on Fireworks with no Anthropic or OpenAI credentials, so Auto can only pick
// Fireworks open-weight models. The served model is read from res.model and
// returned as meta on every response; the UI never invents a model name.
import OpenAI from "openai";
import type { Lane, Meta } from "./types.js";
import type { Msg } from "./prompts.js";

export const CLOSED_MODEL = /claude|gpt|^o\d|gemini/i;

export interface NexusResult {
  text: string;
  meta: Meta;
}

export interface NexusTransport {
  complete(messages: Msg[], maxTokens: number, lane?: Lane): Promise<{ text: string; model: string }>;
}

export interface NexusClient {
  call(lane: Lane, messages: Msg[], maxTokens?: number): Promise<NexusResult>;
  /** True when a real Fireworks key is configured (or the mock is on for tests). */
  configured: boolean;
}

const LANE_TIMEOUT_MS: Record<Lane, number> = {
  coach: 6_000,
  deep: 15_000,
  summary: 30_000,
  email: 30_000,
  escalate: 30_000,
};

// Budgets are generous: Auto may serve reasoning models whose thinking tokens
// count against max_tokens, and a starved budget returns empty content.
const LANE_MAX_TOKENS: Record<Lane, number> = {
  coach: 1200,
  deep: 2000,
  summary: 4000,
  email: 3000,
  escalate: 3000,
};

function openAiTransport(apiKey: string, baseURL: string, model: string): NexusTransport {
  // Use the runtime's global fetch: it honours proxy env vars where present
  // (some hosts route egress through a proxy) and behaves identically without.
  const client = new OpenAI({ apiKey, baseURL, fetch: globalThis.fetch as never });
  return {
    async complete(messages, maxTokens, lane) {
      const res = await client.chat.completions.create({
        model,
        messages,
        max_tokens: maxTokens,
        temperature: 0.2,
        // The coach lane is latency-critical and simple; reasoning models
        // served by Auto answer it well with thinking off (~0.9s vs ~2.5s).
        // "none" is a Fireworks extension the SDK types do not list yet.
        ...(lane === "coach" ? { reasoning_effort: "none" as never } : {}),
      });
      return { text: res.choices[0]?.message?.content ?? "", model: res.model };
    },
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`nexus timeout after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Build a Nexus client. Pass a transport in tests; production reads the key
 * from the server .env. On error or timeout the call retries once, then throws
 * so the route can answer with a quiet "catching up" state instead of blocking.
 */
export function createNexusClient(transport?: NexusTransport): NexusClient {
  const apiKey = process.env.FIREWORKS_API_KEY ?? "";
  const baseURL = process.env.NEXUS_BASE_URL ?? "https://api.fireworks.ai/inference/v1";
  const model = process.env.NEXUS_MODEL ?? "auto";
  const active = transport ?? (apiKey ? openAiTransport(apiKey, baseURL, model) : null);

  return {
    configured: active !== null,
    async call(lane, messages, maxTokens) {
      if (!active) throw new Error("FIREWORKS_API_KEY is not set on the server");
      const tokens = maxTokens ?? LANE_MAX_TOKENS[lane];
      const timeout = LANE_TIMEOUT_MS[lane];
      const t0 = performance.now();
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { text, model: served } = await withTimeout(active.complete(messages, tokens, lane), timeout);
          const latencyMs = Math.round(performance.now() - t0);
          if (CLOSED_MODEL.test(served)) {
            // Must never happen with open-weights-only routing. Surface it loudly.
            console.warn(`[open-only violation] lane=${lane} served=${served}`);
          }
          return { text, meta: { lane, model: served, latencyMs, at: Date.now() } };
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError instanceof Error ? lastError : new Error("nexus call failed");
    },
  };
}
