/**
 * Streaming sample-rate converter for the microphone (typically 48 kHz or
 * 44.1 kHz on iPad) to Basic Pitch's 22050 Hz.
 *
 * Anti-alias filter: 127-tap windowed-sinc low-pass (Blackman) at the input
 * rate, cutoff 0.45 x output rate (9.9 kHz for 22050 Hz out); Blackman
 * stopband is about -74 dB. Then linear interpolation at the output instants.
 * State is kept between chunks so the output is continuous.
 */
const TAPS = 127;

export class StreamResampler {
  private readonly kernel: Float32Array;
  private readonly step: number;        // input samples per output sample
  private hist: Float32Array;           // last TAPS-1 input samples
  private filtered: number[] = [];      // filtered samples not yet consumed
  private pos = 0;                      // next output position, in filtered-sample units

  constructor(readonly inRate: number, readonly outRate: number) {
    this.step = inRate / outRate;
    const fc = (0.45 * outRate) / inRate; // cycles per input sample
    const k = new Float32Array(TAPS);
    const m = (TAPS - 1) / 2;
    let sum = 0;
    for (let i = 0; i < TAPS; i++) {
      const x = i - m;
      const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
      const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (TAPS - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (TAPS - 1));
      k[i] = sinc * w;
      sum += k[i];
    }
    for (let i = 0; i < TAPS; i++) k[i] /= sum; // unity gain at DC
    this.kernel = k;
    this.hist = new Float32Array(TAPS - 1);
  }

  process(input: Float32Array): Float32Array {
    // FIR over [history, input]; output aligned with input (group delay (TAPS-1)/2).
    const buf = new Float32Array(this.hist.length + input.length);
    buf.set(this.hist);
    buf.set(input, this.hist.length);
    for (let n = 0; n < input.length; n++) {
      let acc = 0;
      for (let j = 0; j < TAPS; j++) acc += this.kernel[j] * buf[n + j];
      this.filtered.push(acc);
    }
    this.hist = buf.slice(buf.length - (TAPS - 1));

    const out: number[] = [];
    while (this.pos + 1 < this.filtered.length) {
      const i = Math.floor(this.pos);
      const f = this.pos - i;
      out.push(this.filtered[i] + f * (this.filtered[i + 1] - this.filtered[i]));
      this.pos += this.step;
    }
    // pos can run past the buffered samples; keep the excess so the next
    // chunk starts at the right input position.
    const drop = Math.min(Math.floor(this.pos), this.filtered.length);
    this.filtered.splice(0, drop);
    this.pos -= drop;
    return Float32Array.from(out);
  }
}
