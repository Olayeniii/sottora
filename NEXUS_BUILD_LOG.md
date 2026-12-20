# Nexus build log

Proof of Nexus use during the build week, one entry per session (SPEC §13).
Entries are added by the person who ran the session, with the commits it produced.

## 2026-12-17 — repo start and Brain scaffold (Ifeolayeni)

Agent: Nexus activation pending on this machine; scaffold prepared so the first Nexus session can run against real code. This entry is updated with the Nexus session details once the account is activated.
Did: repo created; shared types from SPEC §8 and §12; Nexus client with served-model capture and open-only guard; coach, deep, summary and email lanes with Zod-validated JSON; sample call script and replay engine; offline pipeline tests.
Commits: see git history for 2026-12-17.
Notes: runtime lanes call model "auto" with no Anthropic or OpenAI credentials configured, so Auto serves Fireworks open-weight models only. Live proof runs with `pnpm prove:nexus` once the key is in the server .env.

## 2026-12-17 — first Nexus session: deep-lane tests (Ifeolayeni)

Agent: Nexus CLI v0.12.9, Codex harness routed through Nexus Auto (providers restricted to Fireworks, model "auto"). Served model reported by the session: Muse Spark.
Did: added five tests to `apps/server/test/server.test.ts`: deep lane returns items and meta with served model and latency; deep rejects an invalid body (400); deep returns empty items with meta when model output is unreadable; deep returns 503 when the Nexus client throws; summary merge re-adds a live promise the summary output missed entirely.
Commits: "Add deep-lane and promise-merge tests" (this entry).
Notes: verified after the session: `pnpm test` 11/11 pass, `pnpm typecheck` clean (server and web). Only the test file changed in the session; no production source, dependencies, or env files touched.

## 2026-12-17 — live Nexus proof and real sample replay (Ifeolayeni)

Agent: production Nexus client on model "auto", key exported from the signed-in Nexus CLI into the server .env (gitignored).
Did: `pnpm prove:nexus` PASS (served glm-5p3, 1979 ms, open-weight only, valid coach JSON, real card printed). `pnpm replay:sample` with no mock: 36 model calls served by deepseek-v4p1-flash-1214-ultrafast, glm-5p3-flash and glm-5p3; coach cards, 3+ promises and reference numbers SKY-118/SKY-48213 captured; summary returned ("Full $240 refund agreed within 7 working days; confirmation email today.").
Fixes from the live run: runtime fetch now uses the platform fetch (proxy-aware); lane token budgets raised (reasoning models returned empty content when starved); coach lane runs with reasoning off (median 1932 ms to about 1196 ms from this VM); card schema length caps relaxed.
Commits: "Prove Nexus live and tune lane budgets".
Notes: coach median from this sandbox VM is about 1196 ms, above the 1000 ms acceptance bar; the bar stays, and the deployed host (direct egress) is where it gets measured for the README.

## 2026-12-17 — VPS deploy

Agent: deployed Brain server (Docker, nginx + Let's Encrypt) at https://sottora.iyforge.xyz; runtime key placed by Ifeolayeni in the VPS .env.
Did: image built on the VPS, container healthy after restart check. HTTPS /api/health: ok true, nexus up, asr down (Ears relay pending). Live coach calls over HTTPS: 10 calls, 8 cards, served models deepseek-v4p1-flash-1214-ultrafast and glm-5p3.
Notes: coach median on the deployed host is 823 ms, under the 1000 ms acceptance bar (sandbox proxy measurement was 1196 ms). DNS: A record sottora -> VPS in Vercel DNS (iyforge.xyz nameservers are Vercel's).
Commits: "Add VPS deploy for the Brain server", "Record VPS deploy and coach median".

## 2026-12-17 — summary quotes verbatim by construction (Nexus session 2)

Agent: Nexus CLI v0.12.9, Codex harness routed through Nexus Auto (providers restricted to Fireworks, model "auto", provider fireworks-ai). Served model reported by the session: not exposed by the harness.
Did: added quote snapping to `apps/server/src/promises.ts` so `mergeSummaryPromises` snaps both summary-lane and live promises to transcript lines (case-insensitive full-quote substring, longest contained segment for multi-line quotes, then >= 0.5 shared-token fallback). A source line becomes the exact quote text and `said_at_line`; unmatched summary promises are dropped, and unmatched live promises keep their quote with the best-similarity or last-line index (never line 0). Added four tests to `apps/server/test/server.test.ts`: paraphrased quote snapped, unmatched summary promise dropped, unmatched live promise kept off line 0, out-of-range `said_at_line` corrected.
Commits: "Snap summary quotes to the transcript" (pushed as ec81fc3, redeployed; live summary proof over HTTPS returned both promises verbatim with correct line indices, served by deepseek-v4p1-flash-1214-ultrafast in 1331 ms).
Notes: verified 15/15 tests pass and typecheck clean for server and web. In this sandbox `pnpm` was not on PATH and localhost listen was blocked, so tests ran with `node --import tsx test/server.test.ts`, typecheck with `tsc --noEmit` in `apps/server` and `apps/web`, and the mock replay through the same pipeline via `app.inject` (24 lines, 6 cards, 2 promises, SKY-48213, summary quotes verbatim at lines 9 and 15). Closes SPEC §16 "Summary quotes are verbatim from the transcript" in code, not prompt-only.

## 2026-12-18 — email finish line (Ember, not a Nexus session)

Agent: Ember. No Nexus session; adds no Nexus usage. The runtime email lane itself runs on Nexus Auto like every lane.
Did: follow-up emails now carry the reference in the subject and timestamped promises by construction (email guard enforces both), escalate states the due date with the 5-working-day window and supervisor ask and invents no date when none was agreed, and promise-merge edges are covered (same quote on the same line dedupes; the same words on different lines stay separate). A live proof then caught the model prose writing "a refund of 40" for $240; amounts in the draft are now repaired against the record, and the email prompt keeps amounts out of model sentences.
Verified: 23/23 tests pass, typecheck and production build clean. Live email proofs over HTTPS after deploy: subject carries SKY-48213, body carries both promises with verbatim quotes and due dates, prose amount reads $240.
Commits: "Record timestamped promises in follow-up emails" (pushed as 5013bbf), "Repair email amounts against the record" (pushed as a1c24f7).

## 2026-12-18 — demo flow wiring (Ember, not a Nexus session)

Agent: Ember, wiring the Brain's replay engine into Vickman's Face screens ahead of Saturday integration. No Nexus session; adds no Nexus usage.
Did: Live screen runs the sample call through the real pipeline (coach, deep, promise capture, summary) and persists lines, cards, promises, and route logs to Dexie under the call's ids; hero card with Done, promise strips, secondary cards, transcript with speaker flip, Mark a promise (manual pin from the last agent line), Mute helper, SAMPLE CALL ribbon. Live-source calls show an honest relay-not-connected state until the Ears relay lands. Summary screen renders outcome, promises with verbatim quotes and said-at times, watch items, and the routing line (model calls, median, open-weight check). Follow-up screen drafts via the email lane with Polite/Firm regeneration, Copy, and Open in mail; escalation passes the broken promise. Summary responses are cached per call and merged into Dexie so Cases and Home share one record.
Verified: typecheck clean (server and web), 23/23 server tests pass, web build clean. End-to-end browser run of Home sample call to Live to Summary to Follow-up to Cases against the real server with the labelled mock transport (mock-open-model): hero card, two promise strips, summary with ref SKY-48213 and routing line, firm-tone regeneration, and the Routing screen populated. Pushed (177c3dc) and deployed; live proof on the deployed site with real Nexus Auto models: hero card badge deepseek-v4p1-flash-1214-ultrafast, 753 ms; promise strip captured the $240 refund; Summary verbatim quotes; follow-up subject carries SKY-48213. The proof caught three polish flaws (internal "transcript line" wording in the email, a "[Your name]" sign-off placeholder, and the restated $240 promise appearing twice); all three were fixed, redeployed, and re-proven live (final run: "Promises they made (2)", no duplicates).
Commits: "Wire the sample call demo flow" (pushed as 177c3dc), "Polish email locators and collapse restated promises" (pushed as cacd76d), "Collapse live and summary promise twins in Dexie merge" (pushed as 26e77fe).

## 2026-12-18 — Nexus session 4: escalate-lane test coverage
- Harness: Codex via Nexus Auto (Fireworks providers only). Session usage: 19 calls, 64.4K in / 17.4K out tokens, $0.0222 estimated.
- Change: 4 escalate-lane tests (due-date clause, no-date honesty, no duplication, lane meta). No production code changed; no defect exposed.
- Verification (Ember, independent): 31/31 tests pass, typecheck clean.

## 2026-12-19 — Ears fallback relay (prepared for the evening decision)
- Context: Bona's Ears relay had not landed by Saturday morning (repo access verified active, no branch or commits; his Fireworks key hit CREDIT_DEPLETED on Friday). Ifeolayeni directed an 18:00 check with a fallback build using her Nexus Pass key if he has not pushed. This entry records the fallback built locally ahead of that decision; it is not pushed or deployed until she says so.
- Harness note: a Nexus Codex session was attempted first and the preparation environment refused the inference call, so Ember built the fallback directly. Runtime lanes in the product still run Nexus Auto; no Nexus usage is claimed for this build.
- Change: server ASR relay (apps/server/src/asrRelay.ts: upstream Fireworks streaming socket, raw-key auth with Bearer retry on 401, segment normalization, session caps, no audio stored or logged), relay tests with a fake upstream, browser mic capture (apps/web/public/mic-worklet.js, 16 kHz mono PCM16), useAsr with reconnects and the labelled browser-speech fallback, live pipeline mirroring the sample replay lanes, Live screen wiring with the first-call privacy notice, ASR_NOTES.md.
- Verification (Ember): server tests 40/40 (31 existing + 9 relay), server and web typecheck clean, production web build clean with the worklet emitted as a real file and no key material in the bundle. Browser proof with a fake mic device, fake upstream and the mock Nexus transport (badges read mock-open-model): transcript, hero card, two promise strips, summary with SKY-48213. Live Fireworks ASR probe runs on the VPS right after deploy; the preparation sandbox blocks direct WebSocket egress.

## 2026-12-20 — Nexus session 5: Ears relay refusal and 401 retry (Bona)
- Harness: OpenCode 1.19.6 via Nexus CLI v0.12.9, Nexus Auto (providers restricted to Fireworks, model "auto"). Served model reported by the session: [fill in from the OpenCode status line or Nexus Usage page, or write "not exposed by the harness"]. Session usage: [fill in calls and tokens from the Nexus Usage page].
- Context: the first version of the relay 503 refusal test (apps/server/test/asrRelayRefusal.test.ts, commit c09f2a1) was drafted outside Nexus in a chat assistant, then reviewed and run by me. This session was run through Nexus to review it against apps/server/src/asrRelay.ts.
- Change: the session found a real defect: the relay's 401 -> Bearer retry was broken, because the terminated first socket's close handler ran cleanup() and killed the retry socket, so the client saw "Could not reach the transcription service" after one attempt. Fix in asrRelay.ts: the upstream error and close handlers now ignore events from a socket that is no longer the current upstream (6 lines). The session also extended asrRelayRefusal.test.ts: Bearer retry succeeds, 401 twice reports down after exactly 2 attempts, unreachable upstream, not configured, per-IP cap and readmission after a slot frees, exact 503 refusal note, and shared test helpers.
- Verification: the session reported typecheck clean and the full server suite 46/46. I re-ran the suite myself: 46/46 pass.
- Commits: c09f2a1 (test drafted outside Nexus), f6c2be0 (the fix).
