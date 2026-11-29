import { describe, it, expect } from 'vitest';
import { YinDetector, rms } from '../src/audio/pitch';
import { freqToMidiFloat } from '../src/music/notes';
import { renderPiano } from './synth';

const SR = 48000;
const WIN = 2048; // matches AnalyserNode fftSize used in the app

function sine(freq: number, n = WIN, sr = SR) {
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) b[i] = 0.5 * Math.sin(2 * Math.PI * freq * i / sr);
  return b;
}

describe('YinDetector', () => {
  const det = new YinDetector({ sampleRate: SR });

  it('detects pure sines within 5 cents across the range', () => {
    for (const f of [65.4, 130.8, 261.6, 440, 880, 1760, 2093]) {
      const r = det.detect(sine(f));
      expect(r, `freq ${f}`).not.toBeNull();
      const cents = 1200 * Math.log2(r!.freq / f);
      expect(Math.abs(cents), `freq ${f}`).toBeLessThan(5);
    }
  });

  it('returns null for noise and silence', () => {
    const noise = new Float32Array(WIN);
    let s = 7;
    for (let i = 0; i < WIN; i++) noise[i] = ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
    expect(det.detect(noise)).toBeNull();
    expect(det.detect(new Float32Array(WIN))).toBeNull();
  });

  it('detects piano-like tones on the correct semitone for every key C2..C7', () => {
    for (let midi = 36; midi <= 96; midi++) {
      const sig = renderPiano([{ midi, at: 0 }], 0.3, SR);
      const win = sig.subarray(SR * 0.1, SR * 0.1 + WIN);
      const r = det.detect(win);
      expect(r, `midi ${midi}`).not.toBeNull();
      expect(Math.round(freqToMidiFloat(r!.freq)), `midi ${midi}`).toBe(midi);
    }
  });

  it('works at 44.1 kHz too', () => {
    const d = new YinDetector({ sampleRate: 44100 });
    const r = d.detect(sine(196, WIN, 44100));
    expect(r!.freq).toBeCloseTo(196, 0);
  });

  it('rms', () => {
    expect(rms(sine(440, 48000))).toBeCloseTo(0.5 / Math.SQRT2, 3);
  });
});
