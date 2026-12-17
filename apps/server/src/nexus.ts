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
  complete(messages: Msg[], maxTokens: number): Promise<{ text: string; model: string }>;
}

export interface NexusClient {
  call(lane: Lane, messages: Msg[], maxTokens?: number): Promise<NexusResult>;
  /** True when a real Fireworks key is configured (or the mock is on for tests). */
  configured: boolean;
}

const LANE_TIMEOUT_MS: Record<Lane, number> = {
  coach: 4_000,
  deep: 10_000,
  summary: 15_000,
  email: 15_000,
  escalate: 15_000,
};

const LANE_MAX_TOKENS: Record<Lane, number> = {
  coach: 220,
  deep: 350,
  summary: 700,
  email: 600,
  escalate: 600,
};

function openAiTransport(apiKey: string, baseURL: string, model: string): NexusTransport {
  const client = new OpenAI({ apiKey, baseURL });
  return {
    async complete(messages, maxTokens) {
      const res = await client.chat.completions.create({
        model,
        messages,
        max_tokens: maxTokens,
        temperature: 0.2,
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
          const { text, model: served } = await withTimeout(active.complete(messages, tokens), timeout);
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
