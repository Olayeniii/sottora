// Typed client for the Sottora API (SPEC §12). Same-origin by default:
// in production the Fastify server serves the SPA, /api/* and /ws/asr.
import type {
  CoachRequest,
  CoachResponse,
  DeepRequest,
  DeepResponse,
  EmailRequest,
  EmailResponse,
  HealthResponse,
  SummaryRequest,
  SummaryResponse,
} from "./types.js";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(`API ${status}: ${code}`);
  }
}

export interface ApiClient {
  coach(req: CoachRequest): Promise<CoachResponse>;
  deep(req: DeepRequest): Promise<DeepResponse>;
  summary(req: SummaryRequest): Promise<SummaryResponse>;
  email(req: EmailRequest): Promise<EmailResponse>;
  health(): Promise<HealthResponse>;
}

export function createApi(baseUrl = "", fetchFn: typeof fetch = fetch): ApiClient {
  async function post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetchFn(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(res.status, data.error ?? "request_failed");
    }
    return (await res.json()) as T;
  }

  return {
    coach: (req) => post("/api/coach", req),
    deep: (req) => post("/api/deep", req),
    summary: (req) => post("/api/summary", req),
    email: (req) => post("/api/email", req),
    async health() {
      const res = await fetchFn(`${baseUrl}/api/health`);
      if (!res.ok) throw new ApiError(res.status, "health_failed");
      return (await res.json()) as HealthResponse;
    },
  };
}

export const api = createApi();
