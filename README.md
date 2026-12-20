SOTTORA — Every promise. On record.
Live: https://sottora.iyforge.xyz · Try without a call: Home → "Try a sample call"
Built for Fireworks Ultra-fast Buildathon · Indie · Open-weight models only
Nexus in the product: 5 runtime lanes on model "auto" — see /routing for every call, served model and latency. Coach lane median latency on the deployed host: 690 ms (36 live model calls in the sample replay, 2026-12-20; served by deepseek-v4p1-flash-1214-ultrafast and glm-5p3).

## Screenshots

| Home | Live call | Summary | Follow-up |
| --- | --- | --- | --- |
| ![Home](docs/images/home.png) | ![Live call](docs/images/live.png) | ![Summary](docs/images/summary.png) | ![Follow-up](docs/images/followup.png) |

Desktop frames the phone column on a sand backdrop:

![Desktop](docs/images/desktop.png)
Nexus in the build: NEXUS_BUILD_LOG.md
Mic needs HTTPS + permission. Best on Chrome (Android/desktop) or Safari (iOS) with the call on speaker.
Sample call uses a fictional company. No audio is stored.

## What it does

You open Sottora, type who you are calling and what you want ("Skyline Air — full refund of $240"), press **Start call helper**, and put the call on speaker.

- Sottora transcribes the conversation live using Fireworks streaming Whisper. If the Fireworks streaming service is unavailable, it falls back to browser speech, labelled in the UI and the Routing log, so the call helper keeps working (Fireworks streaming returned 503 "no healthy upstream" during the build weekend; see ASR_NOTES.md).
- Every new line goes to **Nexus Auto**, which returns a coaching card in well under a second.
- When the agent commits to something, Sottora pins it as a **promise**, with the exact words, who said it, the time, and the due date.
- When the call ends, you get a summary, a follow-up email that quotes their promises back with timestamps, and a reminder.
- If the promise is broken, one tap drafts the escalation.

Customer-service AI copilots exist for the company's agent. Sottora is the customer-side copilot.

## Setup

```bash
cp .env.example apps/server/.env   # add your FIREWORKS_API_KEY
pnpm i
pnpm dev:server                    # API on http://localhost:8787
```

Prove the Nexus Auto path (one real call, prints the served model and latency):

```bash
pnpm prove:nexus
```

Drive the fictional sample call through the real pipeline:

```bash
pnpm replay:sample                 # live Nexus Auto
pnpm --filter @sottora/server replay:sample --mock   # offline pipeline check
```

## Architecture

```
Browser (React SPA, PWA)                     Node server (Fastify)                Fireworks
──────────────────────────                   ─────────────────────                ─────────
mic → AudioWorklet (16 kHz mono PCM16) ─WS─▶ /ws/asr  relay  ───────────WS──────▶ streaming ASR (Whisper)
transcript lines ◀──────────────────────WS── (forwards text events)  ◀──────────

new final line ──POST /api/coach──────────▶ build prompt ─────HTTPS────────────▶ /inference/v1/chat/completions
card + {model, latencyMs} ◀───────────────── parse JSON, measure  ◀──────────────  model:"auto"  (Nexus Auto)
every ~25 s / trigger ─POST /api/deep──────▶ same, bigger context
end call ─POST /api/summary, /api/email────▶ same
IndexedDB (cases, calls, promises, cards, routing log)
```

The server holds the Fireworks key and relays audio because browsers cannot set an `Authorization` header on a WebSocket. The key never reaches the client. The relay authenticates upstream with the raw key in the `Authorization` header (Bearer retry on 401); upstream message shapes and the normalized client events are documented in [ASR_NOTES.md](ASR_NOTES.md). Full spec: [docs/SPEC.md](docs/SPEC.md).

## Privacy

- **Recording laws:** Sottora transcribes your call so it can help you. Recording and transcription laws differ by country and state. Some places need everyone's consent. If unsure, tell the agent you're taking notes.
- **No audio is stored.** Transcripts, cases and promises stay in your browser (IndexedDB). Our server only relays audio to Fireworks for transcription and sends text to Fireworks models. It keeps no copy.
- **Not legal advice.** The cards are suggestions. The "rights" cards are phrased as questions, never as legal claims.
- **Sample data:** the replay uses a fictional company ("Skyline Air") and is labelled **Sample call** everywhere it appears.
- **Secrets:** the API key exists only in the server `.env`. It never goes to the client or the repo.

## Team

Built during the Fireworks Ultra-fast Buildathon build week (Dec 14–20, 2026) with Nexus Auto, open-weight models only.
