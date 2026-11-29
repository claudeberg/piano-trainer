// YIN fundamental-frequency estimator (de Cheveigné & Kawahara, 2002).
// Monophonic only: with two notes sounding it returns one of them or null.

export interface PitchResult {
  /** Estimated fundamental in Hz. */
  freq: number;
  /** 1 - cumulative-mean-normalised difference at the chosen lag; 1 = perfectly periodic. */
  clarity: number;
}

export interface YinOptions {
  sampleRate: number;
  /** Lowest detectable fundamental. Default 60 Hz (just below B1 = 61.7 Hz). */
  minFreq?: number;
  /** Highest detectable fundamental. Default 2100 Hz (just above C7 = 2093 Hz). */
  maxFreq?: number;
  /** YIN absolute threshold on d'(tau). 0.15 is the paper's typical value. */
  threshold?: number;
}

/**
 * Reusable detector: allocates its scratch buffer once, so it can run every
 * animation frame without GC pressure.
 * Window must hold at least 2 periods of minFreq: buffer.length >= 2 * sampleRate / minFreq.
 */
export class YinDetector {
  private readonly sampleRate: number;
  private readonly minLag: number;
  private readonly maxLag: number;
  private readonly threshold: number;
  private diff: Float32Array = new Float32Array(0);

  constructor(opts: YinOptions) {
    this.sampleRate = opts.sampleRate;
    const minFreq = opts.minFreq ?? 60;
    const maxFreq = opts.maxFreq ?? 2100;
    this.minLag = Math.max(2, Math.floor(this.sampleRate / maxFreq));
    this.maxLag = Math.ceil(this.sampleRate / minFreq);
    this.threshold = opts.threshold ?? 0.15;
  }

  detect(buf: Float32Array): PitchResult | null {
    // Integration window W = half the buffer; lags up to maxLag must fit in the other half.
    const w = Math.floor(buf.length / 2);
    const maxLag = Math.min(this.maxLag, w);
    if (maxLag <= this.minLag + 2) return null;
    if (this.diff.length < maxLag + 1) this.diff = new Float32Array(maxLag + 1);
    const d = this.diff;

    // Step 2: difference function.
    for (let tau = 1; tau <= maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < w; i++) {
        const delta = buf[i] - buf[i + tau];
        sum += delta * delta;
      }
      d[tau] = sum;
    }

    // Step 3: cumulative mean normalised difference d'(tau).
    d[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= maxLag; tau++) {
      running += d[tau];
      d[tau] = running > 0 ? (d[tau] * tau) / running : 1;
    }

    // Step 4: first dip below threshold, then walk to its local minimum.
    let tau = -1;
    for (let t = this.minLag; t <= maxLag; t++) {
      if (d[t] < this.threshold) {
        while (t + 1 <= maxLag && d[t + 1] < d[t]) t++;
        tau = t;
        break;
      }
    }
    if (tau < 0) return null;

    // Step 5: parabolic interpolation for sub-sample lag.
    let betterTau = tau;
    if (tau > 1 && tau < maxLag) {
      const s0 = d[tau - 1], s1 = d[tau], s2 = d[tau + 1];
      const denom = s0 + s2 - 2 * s1;
      if (denom !== 0) betterTau = tau + (s0 - s2) / (2 * denom);
    }

    return { freq: this.sampleRate / betterTau, clarity: 1 - d[tau] };
  }
}

/** Root-mean-square level of a buffer (full scale = 1.0). */
export function rms(buf: Float32Array): number {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}
