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
