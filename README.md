<div align="center">

# SOTTORA

### Every promise. On record.

**Your quiet helper on customer-service calls.** It coaches you live, captures every promise the company makes, and writes the follow-up that holds them to it.

[**Try it live →** sottora.iyforge.xyz](https://sottora.iyforge.xyz) · [Try without a call — "sample call"](https://sottora.iyforge.xyz) · [Build spec](docs/SPEC.md) · [Nexus build log](NEXUS_BUILD_LOG.md)

![Fireworks Ultra-fast Buildathon](https://img.shields.io/badge/Fireworks-Ultra--fast%20Buildathon-F07855?style=flat-square) ![Track: Indie](https://img.shields.io/badge/Track-Indie-211A2B?style=flat-square) ![Nexus Auto](https://img.shields.io/badge/Nexus-Auto-211A2B?style=flat-square) ![Open-weight only](https://img.shields.io/badge/Open--weight-only%20%E2%9C%93-2F7A55?style=flat-square) ![Tests 46/46](https://img.shields.io/badge/tests-46%2F46-2F7A55?style=flat-square)

</div>

---

## 📱 In one paragraph

You open Sottora, type who you're calling and what you want (*"Skyline Air — full refund of $240"*), press **Start call helper**, and put the call on speaker. Sottora transcribes live, feeds every finalised line to **Nexus Auto**, and shows a coaching card in under a second — *"Ask for a reference number before anything else."* When the agent commits to something, Sottora pins it as a **promise**, with the exact words, who said it, the time, and the due date. When the call ends, you get a summary, a follow-up email that quotes their promises back with timestamps, and a reminder. If the promise is broken, one tap drafts the escalation.

Customer-service AI copilots exist for the *company's* agent. **Sottora is the customer-side copilot.**

---

## 🖼️ The product

| Home | Live call | Summary | Follow-up |
| :---: | :---: | :---: | :---: |
| ![Home](docs/images/home.png) | ![Live call](docs/images/live.png) | ![Summary](docs/images/summary.png) | ![Follow-up](docs/images/followup.png) |
| Pick a company, name the goal, press the mic | Hero coaching card, promise strip, live transcript | Outcome, promises with verbatim quotes, routing stats | Polite / Firm regeneration, Copy, Open in mail |

Desktop frames the phone column on a sand backdrop with a hairline border + soft shadow:

![Desktop](docs/images/desktop.png)

---

## 🏆 Why it wins (mapped to judging)

| Criterion | How Sottora scores |
| :--- | :--- |
| **Nexus use** | Nexus is in the **product's live loop**, not just the build. **5 runtime lanes** (coach, deep, summary, email, escalate) all call `model: "auto"`. Every card shows the **served model and measured latency**. The `/routing` screen lists every call so judges can verify. Speed *is* the product: a coaching tip only helps if it lands before the agent's next sentence. |
| **Originality** | The customer-side copilot. Vendors build these for the company's agent; Sottora builds it for *you*. The **promise ledger** — timestamped verbatim quotes you can quote back — is the hook. |
| **Ambition** | Live audio → streaming ASR → per-line model calls → structured promise extraction → summary → draftable email → reminders → escalation. A complete loop end-to-end in 6 days. |
| **Works end-to-end** | Live at [sottora.iyforge.xyz](https://sottora.iyforge.xyz) over HTTPS. Real mic + live transcription + real Nexus. A clearly labelled **Sample call replay** so judges can try it without a phone call. **46/46 tests**, typecheck clean, production build green. |

---

## 🔥 Nexus proof

**In the product (runtime).** Every AI output is produced by Nexus Auto. The UI shows the served model + latency on every card; the `/routing` screen aggregates it:

- Coach lane median latency on the deployed host: **690 ms** (36 live model calls in the sample replay, 2026-12-20).
- Served by `deepseek-v4p1-flash-1214-ultrafast` and `glm-5p3` — open-weight only.
- A `CLOSED = /claude|gpt|^o\d|gemini/i` guard logs a violation if any served model ever matches; it never has.

**In the build.** Full session-by-session log in [NEXUS_BUILD_LOG.md](NEXUS_BUILD_LOG.md): Codex via Nexus Auto (providers restricted to Fireworks), with per-session token usage and cost logged.

**Prove it yourself in one command** (needs a Fireworks key in `apps/server/.env`):

```bash
pnpm prove:nexus      # one real call; prints served model + ms + valid JSON
pnpm replay:sample    # 36-call replay through the real pipeline
```

---

## 🏗️ Architecture

```
Browser (React SPA, PWA)                   Node server (Fastify)              Fireworks
──────────────────────────                 ─────────────────────              ─────────
mic → AudioWorklet (16 kHz PCM16) ─WS─▶    /ws/asr relay    ───────WS──────▶ streaming ASR (Whisper)
transcript lines ◀──────────────────WS──   (forwards text events) ◀──────────

new final line   ──POST /api/coach ─▶      build prompt     ─────HTTPS─────▶ /inference/v1/chat/completions
card + {model, latencyMs} ◀──────────────  parse JSON, measure     ◀──────── model:"auto" (Nexus Auto)
every ~25 s / trigger ─POST /api/deep ─▶   same, bigger context
end call ─POST /api/summary, /api/email─▶  same

IndexedDB on the client: cases, calls, lines, promises, cards, routing log
```

The server holds the Fireworks key and relays audio because browsers can't set an `Authorization` header on a WebSocket. **The key never reaches the client.** Relay auth uses the raw key in `Authorization` (with Bearer retry on 401); upstream message shapes and the normalized client events are in [ASR_NOTES.md](ASR_NOTES.md).

### Stack

| Layer | Tech |
| :--- | :--- |
| **Web** | Vite + React 18 + TypeScript + Tailwind CSS, React Router, Dexie (IndexedDB), Zod. PWA manifest. |
| **Server** | Node 20 + Fastify + `@fastify/websocket` + `ws` (upstream) + `openai` SDK (pointed at Fireworks) + Zod + rate limit. |
| **Models** | Nexus Auto (`model: "auto"`), open-weight providers only. |
| **ASR** | Fireworks streaming Whisper (via server relay) · labelled browser-speech fallback when upstream is unhealthy. |
| **Hosting** | Docker + nginx + Let's Encrypt on team VPS; one process serves the built SPA, `/api/*` and `/ws/asr`. |

### Repo layout

```
sottora/
  apps/
    web/      Vite SPA — pages, components, Dexie, mic worklet + useAsr
    server/   Fastify — Nexus client, prompts, routes, asrRelay, schemas, replay
  samples/    skyline-air.json — fictional sample call script
  docs/       SPEC.md (build spec), images/ (screenshots)
```

---

## 🚀 Setup

```bash
cp .env.example apps/server/.env    # paste your FIREWORKS_API_KEY
pnpm i
pnpm dev:server                     # API + web on http://localhost:8787
```

In another shell for the web dev server with hot reload:

```bash
pnpm --filter @sottora/web dev      # http://localhost:5173
```

Useful one-shots:

```bash
pnpm prove:nexus                                     # one real Nexus Auto call
pnpm replay:sample                                   # live sample replay
pnpm --filter @sottora/server replay:sample --mock   # offline pipeline check
pnpm test                                            # 46/46 server tests
pnpm typecheck                                       # server + web
```

---

## 🔒 Privacy, honesty and trust

- **Recording laws.** Sottora transcribes your call so it can help you. Recording and transcription laws differ by country and state; some places need everyone's consent. If unsure, tell the agent you're taking notes. Shown once before the first live call.
- **No audio is stored.** Transcripts, cases and promises stay in your browser (IndexedDB). The server only relays audio to Fireworks for transcription and sends text to Fireworks models. It keeps no copy.
- **Not legal advice.** The "rights" cards are phrased as questions you can ask, never as legal claims.
- **Honest ASR.** When the Fireworks streaming service is unhealthy (it returned 503 "no healthy upstream" during build weekend), Sottora falls back to browser speech, **labelled in the UI and the routing log**. See [ASR_NOTES.md](ASR_NOTES.md).
- **Sample data.** The replay uses a fictional company ("Skyline Air") and is labelled **Sample call** everywhere it appears.
- **Secrets.** The API key exists only in the server `.env`. It never goes to the client bundle or the repo.

---

## 👥 Team

Built during the Fireworks Ultra-fast Buildathon build week (Dec 14–20, 2026).

| Owner | Area | What they built |
| :--- | :--- | :--- |
| **Ifeolayeni** | Brain | Nexus client + all 5 lanes, prompts, schemas, promise merge + quote-snap, VPS deploy |
| **Bona** | Ears | ASR relay 503 test, Live probe phone results (PR #5) |
| **Vickman** | Face | Web app scaffold, tokens, Home / Cases / Routing / Settings, brand mark, desktop frame |

---

## 📚 Further reading

- [`docs/SPEC.md`](docs/SPEC.md) — the full build spec (product, architecture, prompts, UI, acceptance checklist)
- [`NEXUS_BUILD_LOG.md`](NEXUS_BUILD_LOG.md) — per-session Nexus use with token counts and cost
- [`ASR_NOTES.md`](ASR_NOTES.md) — Fireworks streaming shapes, auth, fallback behaviour, live probe notes

---

<div align="center">

Made for the <a href="https://ultra-fast-buildathon.fireworks.ai/">Fireworks Ultra-fast Buildathon</a> — Indie track — open-weight models only.

**Every promise. On record.**

</div>
