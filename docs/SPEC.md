# SOTTORA — Build Spec

> **Every promise. On record.**
> Your quiet helper on customer-service calls. It coaches you live, captures every promise the company makes, and writes the follow-up that holds them to it.

**Event:** Fireworks Ultra-fast Buildathon (HackerSquad) · **Track:** Indie · **Model path:** Open-weight models only
**Deadline:** Mon 21 Dec 2026, 07:59 UTC (08:59 Lagos). Plan to submit by **Sun 20 Dec, 20:00 UTC**.
**Team project.** Hosted on the team's own domain (placeholder: `sottora.app`). Do not use any one member's personal domain.
**UI source of truth:** the Design canvas "Sottora", page **App UI** (5 linked phone screens). This spec copies its tokens and layouts in §9.

---

## 0. Rules this build must follow (read first)

These come from the event page, checked on 17 Dec 2026.

1. **New project.** All code is written during build week (Dec 14–20). Start the repo now and commit small and often. Commit timestamps are your evidence.
2. **Built with Nexus.**
   - Every team member registers with their Nexus account email and builds under that account.
   - Run your coding agent through Nexus (`nexus claude`, `nexus codex` or `nexus opencode`) with the model set to **Nexus Auto**.
   - Keep `NEXUS_BUILD_LOG.md` (§13) as proof.
3. **Open weights only.**
   - **Build side:** in Nexus, choose "Open weights only". With the CLI, the providers setting lives in `~/.nexus/config.json`, and the only supported `--providers` value is `fireworks`.
   - **Runtime side:** without Anthropic or OpenAI credentials, `auto` uses only Fireworks open models. Never send `x-anthropic-api-key` or `x-openai-api-key` headers, and make sure no closed-model Provider Keys are connected to the Fireworks account.
4. **Demo video needs a human speaker.** AI-generated voiceovers make the submission ineligible. A native language is allowed.
5. **Judging (Indie):** Nexus use (required), originality, ambition, and whether it works end to end. Every section below exists to score on one of these.
6. **Check the submission guide.** Video details live in a separate HackerSquad submission guide. Read it on Fri 18 Dec, when submissions open, and adjust §14.

---

## 1. Product in one paragraph

You open Sottora, type who you're calling and what you want ("Skyline Air — full refund of $240"), press **Start call helper**, and put the call on speaker.

- Sottora transcribes the conversation live using Fireworks streaming Whisper.
- Every new line goes to **Nexus Auto**, which returns a coaching card in well under a second, e.g. *"Ask for a reference number before anything else."*
- When the agent commits to something, Sottora pins it as a **promise**, with the exact words, who said it, the time, and the due date.
- When the call ends, you get a summary, a follow-up email that quotes their promises back with timestamps, and a reminder.
- If the promise is broken, one tap drafts the escalation.

## 2. Why it wins (map to judging)

| Criterion | How Sottora scores |
|---|---|
| **Nexus use** | Nexus is in the product's live loop, not just the build. There are 5 kinds of runtime calls (coach, deep check, summary, email, escalation), all on `model: "auto"`. Every card shows **which model Nexus picked and the measured latency**. A **Routing log** screen lists every call. Speed *is* the product: a coaching tip only helps if it arrives before the agent's next sentence. |
| **Originality** | Customer-service AI copilots exist for the *company's* agent. Sottora is the **customer-side** copilot. The promise ledger, with timestamped quotes, is the hook. |
| **Ambition** | Live audio → streaming ASR → per-line model calls → structured promise extraction → reminders → escalation. A full loop. |
| **Works end to end** | Real mic and real ASR, plus a clearly labelled **Sample call replay** so judges can try it without a phone call. |

---

## 3. Scope

### Must have (demo-critical)
1. Home: company, category chips, goal, "Start call helper", open promises list.
2. Live call: mic capture → Fireworks streaming ASR (via our server relay) → transcript.
3. Coach lane (fast): per finalized line → `auto` → "Say this now" card + promise extraction.
4. Deep lane (slower, periodic): rights/"watch" checks → secondary cards.
5. Promise ledger: auto-captured plus a manual "Mark a promise" button.
6. End call → Summary (outcome, reference numbers, promises, watch items, reminder switch).
7. Follow-up email (Polite / Firm), Copy, Open in mail (`mailto:`).
8. Cases list with status (Waiting / Due soon / Broken / Kept) and an Escalate button that drafts an escalation email.
9. Model badge on every AI output (`<served model> · <ms> · via Nexus Auto`) and a Routing log.
10. Sample call replay (scripted transcript fed through the *real* model pipeline), labelled "Sample call".
11. Local-first storage (IndexedDB). No accounts.

### Nice to have (only if time remains)
- `.ics` calendar file for each promise due date.
- Browser notifications for due promises while the app is open.
- Dark theme.
- Language selector for ASR.

### Out of scope
Making or receiving the phone call inside the app, storing audio, user accounts, sending email from our server, and legal advice.

---

## 4. Architecture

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

**Why a server relay:** browsers can't set an `Authorization` header on a WebSocket, and the Fireworks API key must never reach the client. The server holds the key, opens the upstream WS, and pipes audio up and text down.

### Stack
- **Frontend:** Vite + React 18 + TypeScript + Tailwind CSS, React Router, Dexie (IndexedDB), Zod (validating model JSON). PWA manifest.
- **Backend:** Node 20 + Fastify + `@fastify/websocket` + `ws` (upstream) + `openai` SDK (pointed at Fireworks) + Zod + `@fastify/rate-limit`.
- **Hosting:** the team VPS behind Caddy (auto HTTPS). **The mic only works on HTTPS.** One process serves the built SPA, `/api/*` and `/ws/asr`.

### Repo layout
```
sottora/
  apps/web/            # Vite React SPA
    src/
      pages/ Home.tsx Live.tsx Summary.tsx FollowUp.tsx Cases.tsx Routing.tsx Settings.tsx
      components/ CoachCard.tsx PromiseStrip.tsx Transcript.tsx ModelBadge.tsx Chip.tsx BottomNav.tsx
      audio/ mic-worklet.js useAsr.ts
      lib/ db.ts api.ts types.ts time.ts replay.ts
      brand/ (logo files)
  apps/server/
    src/ index.ts asrRelay.ts nexus.ts prompts.ts routes/{coach,deep,summary,email}.ts schemas.ts
  samples/skyline-air.json      # Sample call script (fictional)
  NEXUS_BUILD_LOG.md
  README.md
  .env.example
```

### Environment (`.env`, gitignored — never commit, never paste in chat)
```
FIREWORKS_API_KEY=
NEXUS_BASE_URL=https://api.fireworks.ai/inference/v1
NEXUS_MODEL=auto
ASR_WS_URL=wss://audio-streaming.us-virginia-1.direct.fireworks.ai/v1/audio/transcriptions/streaming
# Preview alternative (lower latency, noisier rooms): wss://audio-streaming-v2.api.fireworks.ai/v1/audio/transcriptions/streaming
ASR_LANGUAGE=en
PORT=8787
```
**Do not** add `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` anywhere in this project.

---

## 5. Nexus integration (the heart of the score)

### 5.1 Client
```ts
// apps/server/src/nexus.ts
import OpenAI from "openai";
const client = new OpenAI({ apiKey: process.env.FIREWORKS_API_KEY!, baseURL: process.env.NEXUS_BASE_URL });

const CLOSED = /claude|gpt|^o\d|gemini/i;

export async function nexus(lane: Lane, messages: Msg[], maxTokens = 220) {
  const t0 = performance.now();
  const res = await client.chat.completions.create({
    model: process.env.NEXUS_MODEL ?? "auto",
    messages, max_tokens: maxTokens, temperature: 0.2,
  });
  const latencyMs = Math.round(performance.now() - t0);
  const served = res.model;                      // the model Nexus Auto picked for this turn
  if (CLOSED.test(served)) console.warn(`[open-only violation] ${served}`); // must never happen
  return { text: res.choices[0]?.message?.content ?? "", meta: { lane, model: served, latencyMs, at: Date.now() } };
}
```
- Return `meta` with every API response. The UI shows it and stores it in the Routing log.
- **Never hard-code or invent model names in the UI.** Show whatever `res.model` says.
- Streaming isn't confirmed for Nexus Auto in the docs. Build it non-streaming. Only add `stream: true` later if a quick test proves it works and keeps the served-model field.
- On error or timeout (coach 4 s, deep 10 s): retry once, then show a quiet "Helper is catching up…" state. Never block the transcript.

### 5.2 Lanes

| Lane | Trigger | Context sent | max_tokens | Target |
|---|---|---|---|---|
| **coach** | each *final* ASR line (debounce 600 ms; skip lines under 3 words) | goal, company, category, last 8 lines, open promises | 220 | < 1 s |
| **deep** | every 25 s, or immediately when a line contains: policy, unable, can't, terms, fee, non-refundable, escalate, supervisor, manager, cancel | goal + last 40 lines | 350 | < 3 s |
| **summary** | End call | full transcript + captured promises | 700 | < 6 s |
| **email** | open Follow-up or Escalate | summary JSON + tone | 600 | < 5 s |

Run at most **one coach call in flight**. If a newer line arrives, queue only the latest. Deep calls run in parallel with coach calls.

### 5.3 Routing log (judge-facing proof)
- Every call is stored as `{lane, model, latencyMs, at, ok}`.
- **Routing** screen (Settings → "How Sottora thinks", plus a link from Summary) shows:
  - total calls this session;
  - a count per served model (e.g. `glm-5p3 ×14 · kimi-k3 ×3`);
  - the median and p90 latency for each lane;
  - the latest 50 calls, newest first.
- The Summary screen also has one line: `18 model calls · median 140 ms · open-weight only ✓`. The ✓ appears only if no served model matched `CLOSED`.

---

## 6. Prompts (put in `prompts.ts`)

All lanes return **JSON only**. Validate with Zod. If parsing fails, try extracting the first `{…}` block. If that also fails, drop the result silently and log it.

### 6.1 Coach (system)
```
You are Sottora, a quiet coach for a customer on a live customer-service call.
The customer wants: {{goal}} from {{company}} ({{category}}).
You see the latest transcript lines. Lines may be mislabeled; infer who is speaking from content.

Return ONLY JSON:
{
  "speaker": "you" | "agent" | "unknown",          // who said NEW_LINE
  "card": null | {
     "kind": "say" | "watch",
     "say": string,     // ≤ 22 words. Exact words the customer can say next, in first person, polite and firm.
     "why": string      // ≤ 14 words. Why it helps.
  },
  "promise": null | {
     "text": string,    // the commitment in plain words, e.g. "Refund of $240 to original card within 7 working days"
     "quote": string,   // agent's words, verbatim from NEW_LINE, ≤ 30 words
     "who": string | null,  // agent's name if said in the call, else null
     "due_text": string | null,  // e.g. "within 7 working days"
     "due_iso": string | null    // ISO date if computable from today={{today}}, else null
  },
  "ref_number": string | null  // any case/reference number spoken in NEW_LINE
}

Rules:
- Only output a card when it genuinely helps right now. Otherwise card=null.
- A promise is a commitment BY THE COMPANY to do something. Questions, maybes and policies are not promises.
- Never invent facts, laws, amounts or names. Never threaten. No legal advice.
- If the agent gives a vague time ("soon", "shortly"), suggest asking for a specific date.
- Priorities: get a reference number early; get the agent's name; turn vague promises into dated ones; ask for written confirmation; stay calm.
```
User message: `OPEN_PROMISES: …\nRECENT:\n[you] …\n[agent] …\nNEW_LINE: "…"`

### 6.2 Deep check (system)
```
You review a live customer-service call for the customer. Goal: {{goal}}. Company: {{company}}.
Return ONLY JSON: { "items": [ { "kind": "watch" | "rights", "title": string (≤10 words), "say": string (≤25 words, first person), "why": string (≤18 words) } ] }  (0–2 items)
- "rights": only general, widely applicable consumer points phrased as questions or requests
  (e.g. "Can you send me that policy in writing?"). Never state that a law applies. Never cite statutes.
- "watch": things the agent said that the customer should pin down (vague dates, "policy", transfers, fees).
- Do not repeat these already-shown cards: {{shown_titles}}.
```

### 6.3 Summary (system)
```
Summarize this customer-service call for the customer. Return ONLY JSON:
{ "outcome": string (≤12 words), "outcome_kind": "agreed" | "partial" | "refused" | "unclear",
  "ref_numbers": string[], "agent_names": string[],
  "promises": [ { "text", "quote", "who", "said_at_line": number, "due_text", "due_iso" } ],
  "watch": string[] (≤3, each ≤20 words),
  "next_step": string (≤20 words) }
Only include promises actually stated by the company. Quotes must be verbatim from the transcript.
```
Merge the summary's promises with the live-captured ones (match on similar `text`). The **live capture wins for timestamps.**

### 6.4 Email (system)
```
Write a short email from the customer to {{company}} confirming what was agreed on a call.
Tone: {{tone}} (polite = warm and clear; firm = courteous but direct, sets a deadline for reply).
Use ONLY these facts: {{summary_json}}. Quote each promise with its time, e.g. (said by Mike at 14:29).
Include the reference number in the subject. ≤ 140 words body. Sign with {{user_first_name or "[Your name]"}}.
Return ONLY JSON: { "subject": string, "body": string }
```
**Escalation** is the same prompt with `kind: "escalate"`. The extra rule: *"State plainly which promise was not kept and by when it was due, ask for it to be completed within 5 working days, and ask for escalation to a supervisor if not. No threats, no legal claims."*

---

## 7. Live audio (ASR)

### 7.1 Browser capture
- `getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } })`. Echo cancellation is **off** so the speakerphone voice is not removed.
- An AudioWorklet downsamples to **16 kHz mono PCM16 little-endian** and posts ~100 ms chunks (3,200 bytes).
- Open `wss://<host>/ws/asr?lang=en` and send binary chunks.

### 7.2 Server relay (`asrRelay.ts`)
- On client connect, open the upstream WS to `ASR_WS_URL?language=<lang>` with the header `Authorization: <FIREWORKS_API_KEY>`. The docs' sample passes the raw key in the header. If you get 401, try `Bearer <key>`, and record which one worked in the README.
- Pipe binary up. Forward upstream JSON text events down **unchanged**, plus your own `{type:"status"}` messages.
- **The first task in this file:** log the first ~10 upstream messages and write their exact shape into `ASR_NOTES.md`. Then map them to `{ id, text, isFinal }`. Don't guess the schema; read it.
- Close the upstream when the client closes. Hard cap of 30 min per session. Rate-limit by IP.
- Never write audio to disk. Never log transcript text in production logs.

### 7.3 Speaker labels
A single mic on speakerphone hears both people, and ASR text has no speaker labels.
- Use the coach lane's `speaker` guess to label each line.
- The user can **tap a line to flip You/Agent**, and the flip is saved.
- Lines with an uncertain speaker show a muted "?" label.
- Optional "Hold to talk" button: lines finalized while it's held are labelled "You" for certain.

### 7.4 Fallback
In Settings, an "ASR source" switch offers **Fireworks (default)** or **Browser speech (Chrome only)**, using the Web Speech API. The fallback is labelled "not Fireworks" in the UI and the Routing log, and is only for when the relay is down.

---

## 8. Data model (Dexie / IndexedDB)

```ts
type Category = "refund" | "billing" | "cancellation" | "delivery" | "other";
interface Case     { id; company: string; category: Category; goal: string; createdAt: number; status: "open"|"closed" }
interface Call     { id; caseId; startedAt; endedAt?; refNumbers: string[]; agentNames: string[]; source: "live"|"sample" }
interface Line     { id; callId; t: number; speaker: "you"|"agent"|"unknown"; text: string; flipped?: boolean }
interface Promise_ { id; caseId; callId; text; quote; who: string|null; saidAt: number; dueText: string|null;
                     dueISO: string|null; status: "waiting"|"kept"|"broken"; source: "auto"|"manual" }
interface Card     { id; callId; t; kind: "say"|"watch"|"rights"; say: string; why: string; title?: string;
                     model: string; latencyMs: number; done?: boolean }
interface RouteLog { id; at; lane: "coach"|"deep"|"summary"|"email"|"escalate"; model: string; latencyMs: number; ok: boolean; callId? }
interface Settings { firstName?: string; asrSource: "fireworks"|"browser"; reminders: boolean }
```

**Promise status rules:**
- `waiting` until `dueISO` passes.
- Then Cases shows a "Did this happen?" prompt with Yes → `kept` and No → `broken`.
- Never auto-mark a promise `broken` without asking the user.
- "Due soon" means 2 days or less remain. It's a display state only.

---

## 9. UI / UX (match the canvas exactly)

**Canvas:** "Sottora" → page **App UI** → artboards `1 · Home`, `2 · Live call`, `3 · Call summary`, `4 · Follow-up email`, `5 · Cases`. The prototype links show the flow.

### 9.1 Brand
- **Logo:** the team's chosen mark: a split "S" with two Persimmon bars in the middle, plus the "sottora" wordmark.
  - Files go in `apps/web/src/brand/`.
  - The current source is a raster brand board. **Before launch, trace it to SVG** (`sottora-mark.svg`, `sottora-lockup.svg`, `sottora-icon.svg`).
  - Never redraw or approximate it.
- **Tagline:** "Every promise. On record."
- **Fonts:** DM Sans (400/500/600/700) for UI, and DM Mono (400/500) for timestamps, reference numbers and model badges.

### 9.2 Tokens
| Token | Hex | Use |
|---|---|---|
| `ink` (Ink Plum) | `#211A2B` | text, dark surfaces, primary dark buttons |
| `persimmon` | `#F07855` | primary CTA fill (with **ink text**), live dot, accents |
| `persimmon-text` | `#B4462A` | persimmon-coloured **text** on light (passes 4.5:1) |
| `ivory` | `#F7F2E9` | app background |
| `surface` | `#FFFDF8` | cards, inputs, nav |
| `line` | `#E5DCCD` | borders, dividers |
| `muted` | `#5E5566` | secondary text |
| `sand` | `#EFE7DA` | neutral chips, segmented control, progress track |
| `promise-tint` | `#FBE7DE` / border `#F3C7B6` | promise-captured strip |
| `broken-tint` | `#FBE3DA` | Broken chip bg (text `persimmon-text`) |
| `good` | `#2F7A55` on `#DCEFE4` | Kept / Refund agreed chips, "listening" |

- **Radius:** inputs and buttons 12–14px; cards 14–16px; the hero coach card 20px; chips are full pills.
- **Spacing:** 20px screen gutter; 12–18px gaps between blocks.
- **Touch targets:** ≥ 44px. The primary CTA is 54px tall.
- Never put persimmon text on ivory below 18px; use `persimmon-text` instead.

### 9.3 Screens
1. **Home**
   - Lockup at top-left and the tagline at top-right (muted, 12px).
   - H1 "Who are you calling?" (28/700).
   - Company input (48px tall).
   - "What is it about?" chips: Refund, Billing error, Cancellation, Late delivery, Something else. The selected chip is an ink fill with ivory text.
   - Goal textarea (~78px).
   - Persimmon CTA with mic icon: **Start call helper**.
   - Helper note: *"Put the call on speaker. Sottora listens only while this screen is open."*
   - **Open promises** (with "See all" → Cases), showing up to 2 cards with status chips.
   - Bottom nav: Home / Cases / Settings.
2. **Live call**
   - Top row: ink pill "● Live · mm:ss" with a persimmon dot, company name, the goal in muted text, and an **End call** button (ink).
   - **Hero card** (ink background):
     - an eyebrow "SAY THIS NOW" in persimmon;
     - the quote at 23/700;
     - a "why" line in light muted text;
     - a footer showing a mono `model · ms · via Nexus Auto` badge and a persimmon **Done** button.
     - When a new card arrives, the old hero card slides down into the history stack (dimmed). Only one hero card at a time.
   - **Promise strip** (promise-tint): pin icon, "PROMISE CAPTURED · hh:mm", the promise text, and "Said by {who}, {company}". Tapping it shows the verbatim quote.
   - **Secondary cards** (surface): watch/rights items, each with a mono badge.
   - **Transcript:** the last ~4 lines, labelled Agent/You, a green "● listening" indicator, and tap-to-flip on each line.
   - Bottom bar: **Mark a promise** (outlined; it opens a sheet pre-filled with the last agent line) and **Mute helper** (ink; pauses cards but keeps the transcript).
   - **Empty state:** "Listening… tips appear when they'll help."
3. **Call summary**
   - Back button and title.
   - Company (24/700), then "date · start · duration · Ref `XXX`" (ref in mono).
   - Outcome chip.
   - "Promises they made (n)" cards: text, "{who} · said at hh:mm", a bold due line, and a status chip.
   - "Worth watching" cards.
   - Reminder switch row (bell icon).
   - Routing line (§5.3).
   - Sticky persimmon CTA: **Draft follow-up email**.
4. **Follow-up email**
   - Back button and title.
   - Polite | Firm segmented control (regenerates the email).
   - Email card: a "To" row (editable; empty by default with the placeholder "company email"), the subject row (bold), and the body (pre-line text).
   - Note: *"Their promises are quoted as captured, with the time they were said."*
   - Buttons: **Copy** (outlined) and **Open in mail** (persimmon). Open in mail uses `mailto:` with an encoded subject and body.
5. **Cases**
   - H1 "Cases" with a "+" (ink square) that starts a new call.
   - Filter chips: All / Open / Broken / Kept.
   - Case cards: company, status chip, promise text with who and when.
     - Broken cases show a persimmon **Escalate →** button that opens an escalation email.
     - Waiting cases show a thin progress bar and "n days left".
   - Bottom nav.
6. **Routing** (new; not on the canvas): use the same components and the layout in §5.3, with mono numbers.
7. **Settings** (new):
   - first name (used to sign emails);
   - ASR source;
   - reminders;
   - "Delete all data" (confirm dialog);
   - an About section with the privacy text from §10.

### 9.4 Motion and feel
- New card: fade and slide up, 180 ms.
- Promise captured: the strip pulses once (persimmon border, 600 ms) and the phone vibrates once (`navigator.vibrate(30)`) if supported.
- No sounds. The user is on a call.
- Respect `prefers-reduced-motion`.

---

## 10. Trust, privacy and honesty (put this in the app and the README)

- **Recording laws:** "Sottora transcribes your call so it can help you. Recording and transcription laws differ by country and state. Some places need everyone's consent. If unsure, tell the agent you're taking notes." Show this once, before the first live call, with an "I understand" button.
- **No audio is stored.** Transcripts, cases and promises stay in your browser (IndexedDB). Our server only relays audio to Fireworks for transcription and sends text to Fireworks models. It keeps no copy.
- **Not legal advice.** The cards are suggestions. The "rights" cards are phrased as questions, never as legal claims.
- **Sample data:** the replay uses a fictional company ("Skyline Air") and is labelled **Sample call** everywhere it appears.
- **Secrets:** the API key exists only in the server `.env`. It never goes to the client or the repo, and never into chat.

---

## 11. Sample call replay (`samples/skyline-air.json`)

A 2–3 minute fictional script, about 24 lines, with `{ t, speaker, text }`. It must include:
- the agent's name (Mike);
- a reference number (`SKY-48213`);
- a vague promise ("soon");
- a dated promise ("refund of $240 within 7 working days");
- "company policy";
- a transfer threat;
- a promise of a confirmation email.

Replay feeds the lines on their timestamps into the **same pipeline** (coach → deep → promise → summary), so real Nexus calls happen and real badges appear. Start it from Home with a small link under the CTA: **"No call right now? Try a sample call"**. The Live screen shows a "SAMPLE CALL" ribbon.

---

## 12. API contract

| Method | Path | Body | Returns |
|---|---|---|---|
| WS | `/ws/asr?lang=en` | binary PCM16 frames | upstream text events + `{type:"status"}` |
| POST | `/api/coach` | `{goal, company, category, today, recent:[{speaker,text}], newLine, openPromises}` | `{speaker, card, promise, ref_number, meta}` |
| POST | `/api/deep` | `{goal, company, lines:[…], shownTitles:[…]}` | `{items:[…], meta}` |
| POST | `/api/summary` | `{goal, company, lines, promises}` | `{…summary, meta}` |
| POST | `/api/email` | `{kind:"followup"|"escalate", tone, company, summary, firstName}` | `{subject, body, meta}` |
| GET | `/api/health` | – | `{ok, asr:"up"|"down", nexus:"up"|"down"}` |

- `meta = { lane, model, latencyMs, at }`.
- Validate all bodies with Zod.
- Limit bodies to 64 KB.
- Rate limit: 120 requests per minute per IP.

---

## 13. Build plan and Nexus evidence

Run the coding agent through Nexus the whole time, with Nexus Auto and Open weights only.

`NEXUS_BUILD_LOG.md` gets one entry per session:
```
## 2026-12-17 10:05 UTC — scaffold + ASR relay
Agent: nexus claude (Nexus Auto, open weights only)
Did: …   Commits: abc123, def456   Notes: …
```

| When (UTC) | Goal |
|---|---|
| **Thu 17 Dec** | Repo, scaffold (web + server), tokens and fonts, Home/Cases UI with Dexie, Nexus client + `/api/coach` returning `meta`, sample-call replay driving coach cards. **End of day:** the sample call shows real cards with real model badges. |
| **Fri 18 Dec** | ASR relay + AudioWorklet (write ASR_NOTES.md first), Live screen fully wired, promise capture + manual mark, deep lane. **End of day:** a live role-play on speaker produces cards and promises. |
| **Sat 19 Dec** | End call → Summary → Email → Cases → Escalate. Routing screen. Settings, privacy notice. Deploy to VPS with HTTPS. Test on a real phone (Android Chrome and iOS Safari). |
| **Sun 20 Dec** | Polish, empty/error states, README, record the video, submit by 20:00 UTC. Leave Mon morning as a buffer only. |

---

## 14. Demo video (human voices only)

**2–3 minutes.** Two teammates speak in their own voices: one is the customer, one plays the airline agent. No AI voiceover anywhere; captions are fine.

1. **0:00–0:15 — Hook** (customer to camera): "When you call a company, they have scripts and supervisors. You have nobody. Sottora is your side."
2. **0:15–0:30:** Home → type "Skyline Air", choose Refund, enter the goal, press Start.
3. **0:30–1:40:** Live role-play on speaker. Show:
   - the reference-number card arriving fast, with the model badge on screen;
   - the agent saying "company policy" and the watch card appearing;
   - the agent promising "$240 within 7 working days" and the promise strip pulsing.
4. **1:40–2:10:** End call → Summary → Follow-up email (switch Polite to Firm) → Open in mail.
5. **2:10–2:30:** Cases, a broken promise → Escalate.
6. **2:30–2:50:** Routing screen: "every tip came from Nexus Auto on open-weight models; here's each model it picked and how fast". Close with the tagline.

Show real latency numbers. Don't edit the video to fake speed.

---

## 15. README (judge box at the top)

```
SOTTORA — Every promise. On record.
Live: https://sottora.app   ·   Try without a call: Home → "Try a sample call"
Built for Fireworks Ultra-fast Buildathon · Indie · Open-weight models only
Nexus in the product: 5 runtime lanes on model "auto" — see /routing for every call, served model and latency.
Nexus in the build: NEXUS_BUILD_LOG.md
Mic needs HTTPS + permission. Best on Chrome (Android/desktop) or Safari (iOS) with the call on speaker.
Sample call uses a fictional company. No audio is stored.
```
Then add: setup (`cp .env.example .env`, `pnpm i`, `pnpm dev`), architecture diagram (§4), privacy (§10) and team.

---

## 16. Acceptance checklist (test before you record)

- [ ] Sample call produces at least 5 coach cards, at least 2 promises and 1 reference number, all with real `model · ms` badges.
- [ ] Coach-lane median latency on the Routing screen is under 1,000 ms. Record the actual number in the README.
- [ ] No served model ever matches `claude|gpt|o\d|gemini`, and the Routing screen shows "open-weight only ✓".
- [ ] Live mic on a real phone on speaker: transcript appears within about 1 s; tapping a line flips the speaker.
- [ ] Manual "Mark a promise" works when the model misses one.
- [ ] Summary quotes are verbatim from the transcript.
- [ ] Follow-up email contains the reference number in the subject and timestamped promises; `mailto:` opens on iOS and Android.
- [ ] A broken promise → Escalate produces a firm, polite email with the due date.
- [ ] Kill the network mid-call: the transcript keeps the lines it has, cards show "catching up", no crash.
- [ ] Refresh the page: cases, promises and the routing log persist (IndexedDB).
- [ ] The API key is not visible in the client bundle (`grep` the build), and `.env` is not in git.
- [ ] Privacy notice is shown before the first live call; "Delete all data" works.
- [ ] Every touch target is ≥ 44px, the colour contrast checks pass, and the app works at 360px wide.
- [ ] Video has human voices only and is under 3 minutes.

---

### Sources checked (17 Dec 2026)
- Buildathon page: https://ultra-fast-buildathon.fireworks.ai/
- Nexus Auto overview (base URL, `auto`, open-only behaviour, `model` field): https://docs.fireworks.ai/ecosystem/firerouter/overview
- Streaming transcription (WebSocket endpoints, 16 kHz mono PCM): https://docs.fireworks.ai/api-reference/audio-streaming-transcriptions
