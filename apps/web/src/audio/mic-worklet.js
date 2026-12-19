// Runs on the audio thread. Downsamples mic audio to 16 kHz mono PCM16
// and posts a 3,200-byte chunk (100 ms) at a time.
class PcmWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000; // sampleRate is a global in worklets
    this.phase = 0;
    this.acc = 0;
    this.n = 0;
    this.out = new Int16Array(1600); // 100 ms at 16 kHz
    this.len = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.acc += ch[i];
      this.n++;
      this.phase += 1;
      if (this.phase >= this.ratio) {
        this.phase -= this.ratio;
        const s = Math.max(-1, Math.min(1, this.acc / this.n));
        this.out[this.len++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        this.acc = 0;
        this.n = 0;
        if (this.len === this.out.length) {
          const buf = this.out.slice().buffer;
          this.port.postMessage(buf, [buf]);
          this.len = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("pcm-worklet", PcmWorklet);
