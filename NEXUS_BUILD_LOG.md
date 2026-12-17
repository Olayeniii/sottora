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
