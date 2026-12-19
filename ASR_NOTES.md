# ASR notes: Fireworks streaming transcription

Written 2026-12-19 for the Ears fallback relay (`apps/server/src/asrRelay.ts`).
Upstream shape verified against the LiveKit FireworksAI plugin source
(read 2026-12-19) and the Fireworks streaming transcription docs. The live
upstream probe (generated speech through the deployed relay) runs right
after deploy; its result belongs in the "Live probe" section below.

## Upstream connection

- Endpoint: `wss://audio-streaming.us-virginia-1.direct.fireworks.ai/v1/audio/transcriptions/streaming`
  (server env `ASR_WS_URL`).
- Query config the relay sends: `language=<lang>`,
  `response_format=verbose_json`, `timestamp_granularities=word,segment`,
  `text_timeout_seconds=1.0`.
- Auth: header `Authorization: <FIREWORKS_API_KEY>` with the raw key
  (the LiveKit plugin passes the raw key). If the handshake returns 401,
  the relay retries once with `Authorization: Bearer <key>` and records
  which form opened the socket (`getAsrAuthMode()`).
- Audio in: binary frames of 16 kHz mono PCM16 little-endian. The browser
  worklet posts 100 ms chunks (1600 samples, 3200 bytes); the upstream
  accepts chunks of 50 ms or more.
- End of stream: send the text message `{"checkpoint_id":"final"}`.

## Upstream messages

JSON text messages carry segments:

```json
{
  "segments": [
    {
      "id": 0,
      "text": "The refund is 240 dollars to your original card within 7 working days",
      "start": 0.5,
      "end": 4.0,
      "words": [
        { "word": "The", "is_final": true },
        { "word": "days", "is_final": true }
      ]
    }
  ]
}
```

- `id` is a per-session segment number; interim updates reuse the same id
  with longer text.
- A segment is final when its last word has `is_final: true`. A newer
  segment id in the same message also finalizes older segments.
- `start`/`end` are seconds from stream start when present.

## Relay behaviour (`/ws/asr?lang=en`)

- Forwards upstream text events down unchanged, then emits one normalized
  event per segment: `{ "type": "transcript", "id", "text", "isFinal",
  "start"?, "end"? }`. Status events are `{ "type": "status", "asr":
  "up" | "down", "note"? }`.
- Client text `{ "type": "stop" }` sends the upstream checkpoint and
  closes after a short grace so final transcripts still land.
- Caps: 3 concurrent sessions per IP, 30 minutes per session, 256 KB of
  buffered audio while the upstream connects.
- Privacy: audio is relayed only. Nothing is written to disk and
  transcript text is never logged. Transcripts live in the browser
  (IndexedDB); the server keeps no copy.

## Browser side

- `apps/web/public/mic-worklet.js` downsamples the mic to 16 kHz mono
  PCM16 (echo cancellation off so the speakerphone voice survives).
  It lives in `public/` so every browser loads it as a real file.
- `apps/web/src/audio/useAsr.ts` owns capture, the socket, reconnects
  (3 attempts, transcript preserved), and the browser-speech fallback.
- Browser speech (Web Speech API) is labelled "Browser speech · not
  Fireworks" in the UI and is used only when the relay is down or the
  user picks it in Settings.

## Live probe

Upstream probe (VPS container, Sat 19 Dec 2026 ~11:35 WAT, after deploy
of main 2146367): the deployed relay registered (health asr up), but
Fireworks streaming ASR returned 503 "no healthy upstream" on four
attempts (raw key and Bearer auth). Service-side at Fireworks; a
30-minute watch probes until recovery or Sun 20 Dec 12:00 Lagos. The
labelled browser-speech fallback carries live transcription meanwhile.

Phone test (Bona, Sat 19 Dec 2026, deployed app, iPhone):
- Live mic source: Browser speech (not Fireworks); relay path not
  exercised while upstream is down.
- Transcript lines appeared quickly and matched what was spoken (no
  stopwatch timing).
- Tester's own lines were labelled Agent instead of You. Fix: the
  coach prompt now states the microphone is held by the customer and
  prefers "you" for ambiguous short lines; tap-to-flip remains.
- Coach card: deepseek-v4p1-flash-1214-ultrafast, 1085 ms via Nexus
  Auto.
- Summary: 5 model calls, median 991 ms, open-weight only.
- Not yet tested: agent audio from a second device, tap-to-flip,
  airplane mode, Fireworks source.
