import { describe, it, expect } from 'vitest';
import { StreamResampler } from '../src/audio/resample';

function tone(freq: number, sr: number, seconds: number) {
  return Float32Array.from({ length: Math.round(sr * seconds) }, (_, i) => Math.sin((2 * Math.PI * freq * i) / sr));
}
/** Amplitude of a sinusoid at freq via projection (DFT at one frequency). */
function amp(x: Float32Array, freq: number, sr: number) {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos((2 * Math.PI * freq * i) / sr); im += x[i] * Math.sin((2 * Math.PI * freq * i) / sr); }
  return (2 * Math.hypot(re, im)) / x.length;
}

describe('StreamResampler', () => {
  for (const inRate of [48000, 44100]) {
    it(`${inRate} -> 22050: passes 1 kHz at unity, rejects 15 kHz, chunking-invariant`, () => {
      const out = 22050;
      const x = tone(1000, inRate, 1);
      const whole = new StreamResampler(inRate, out).process(x);
      const r = new StreamResampler(inRate, out);
      const parts: Float32Array[] = [];
      for (let i = 0; i < x.length; i += 333) parts.push(r.process(x.subarray(i, i + 333)));
      const chunked = Float32Array.from(parts.flatMap((p) => [...p]));
      expect(Math.abs(chunked.length - whole.length)).toBeLessThanOrEqual(1);
      for (let i = 0; i < Math.min(chunked.length, whole.length); i++) expect(chunked[i]).toBeCloseTo(whole[i], 5);
      expect(Math.abs(whole.length - out)).toBeLessThanOrEqual(2);
      const steady = whole.subarray(200, whole.length - 200);
      expect(amp(steady, 1000, out)).toBeCloseTo(1, 2);
      // 15 kHz input would alias to 7.05 kHz at 22.05 kHz; must be attenuated > 60 dB.
      const alias = new StreamResampler(inRate, out).process(tone(15000, inRate, 1)).subarray(200, out - 200);
      expect(20 * Math.log10(amp(alias, out - 15000, out))).toBeLessThan(-60);
    });
  }
});
