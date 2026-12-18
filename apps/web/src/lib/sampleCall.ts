// The bundled sample call (SPEC §11). Single source of truth stays
// samples/skyline-air.json at the repo root; this re-exports it typed
// for the Live screen's replay wiring.
import sampleJson from "../../../../samples/skyline-air.json";
import type { SampleCall } from "./replay.js";

export const sampleCall = sampleJson as SampleCall;
