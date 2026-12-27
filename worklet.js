// The microphone at the phone's own rate goes in, 16 kHz 16-bit pieces of 40 ms come out.
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.sum = 0;
    this.count = 0;
    this.at = 0;
    this.out = new Int16Array(640);
    this.n = 0;
    this.power = 0;
  }
  process(inputs) {
    const mic = inputs[0][0];
    if (!mic) return true;
    for (const x of mic) {
      this.sum += x;
      this.count++;
      this.at++;
      if (this.at < this.step) continue;
      this.at -= this.step;
      const v = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = this.count = 0;
      this.power += v * v;
      this.out[this.n++] = v * 32767;
      if (this.n < 640) continue;
      this.port.postMessage({ pcm: this.out.buffer, level: Math.sqrt(this.power / 640) }, [this.out.buffer]);
      this.out = new Int16Array(640);
      this.n = this.power = 0;
    }
    return true;
  }
}
registerProcessor("mic", Mic);
