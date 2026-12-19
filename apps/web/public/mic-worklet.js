// Sottora mic capture worklet (SPEC §7.1). Downsamples the microphone to
// 16 kHz mono PCM16 little-endian and posts ~100 ms chunks (1600 samples,
// 3200 bytes) to the main thread, which forwards them to /ws/asr.
// Plain JavaScript with no imports: AudioWorklet modules load as-is.
const TARGET_RATE = 16000;
const CHUNK_SAMPLES = 1600; // 100 ms at 16 kHz

class SottoraMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / TARGET_RATE;
    this.carry = []; // resampled samples waiting for a full chunk
    this.phase = 0; // fractional read position into the input stream
    this.tail = null; // last input sample, for interpolation across blocks
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === "flush") this.flush(true);
    };
  }

  flush(partial) {
    if (this.carry.length === 0) return;
    if (!partial && this.carry.length < CHUNK_SAMPLES) return;
    const count = partial ? this.carry.length : CHUNK_SAMPLES;
    const samples = this.carry.splice(0, count);
    const buffer = new ArrayBuffer(samples.length * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(i * 2, Math.round(clamped * 32767), true);
    }
    this.port.postMessage(buffer, [buffer]);
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel || channel.length === 0) return true;

    // Linear-interpolation resample with a fractional phase carried
    // across blocks, so chunk boundaries never click or drift.
    let position = this.phase;
    while (position < channel.length) {
      const index = Math.floor(position);
      const fraction = position - index;
      const current = channel[index];
      const next = index + 1 < channel.length ? channel[index + 1] : current;
      this.carry.push(current + (next - current) * fraction);
      position += this.ratio;
      if (this.carry.length >= CHUNK_SAMPLES) this.flush(false);
    }
    this.phase = position - channel.length;
    this.tail = channel[channel.length - 1];
    return true;
  }
}

registerProcessor("sottora-mic", SottoraMic);
