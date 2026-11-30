import { describe, it, expect } from 'vitest';
import { fft, Spectrogram, binHz, N_BINS, SAMPLE_RATE, FFT_SIZE, BINS_PER_SEMITONE } from '../src/audio/spectrum';
import { writeMidi, readMidi } from '../src/music/midiFile';
import { midiToFreq } from '../src/music/notes';

describe('fft', () => {
  it('matches a direct DFT', () => {
    const n = 64;
    const x = Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) + 0.5 * Math.cos(i * 1.9));
    const re = Float64Array.from(x), im = new Float64Array(n);
    fft(re, im);
    for (let k = 0; k < n; k++) {
      let r = 0, j = 0;
      for (let t = 0; t < n; t++) { r += x[t] * Math.cos((2 * Math.PI * k * t) / n); j -= x[t] * Math.sin((2 * Math.PI * k * t) / n); }
      expect(re[k]).toBeCloseTo(r, 9);
      expect(im[k]).toBeCloseTo(j, 9);
    }
  });
});

describe('Spectrogram', () => {
  const sg = new Spectrogram();
  const sine = (f: number) => Float32Array.from({ length: FFT_SIZE }, (_, i) => Math.sin((2 * Math.PI * f * i) / SAMPLE_RATE));
  // Peak position error: up to half an FFT bin (2.69 Hz = 0.59 semitone at
  // D#2, 78 Hz) where the log axis interpolates between FFT bins, plus half a
  // log bin (1/6 semitone) of quantisation; 1/3 semitone where FFT bins are finer.
  // Bass notes are identified by their upper partials, so this is by design.
  it('peaks within the front end resolution with ~unit magnitude for every key C2..C8', () => {
    for (let m = 36; m <= 108; m++) {
      const f = midiToFreq(m);
      const spec = sg.frame(sine(f));
      let best = 0;
      for (let b = 1; b < N_BINS; b++) if (spec[b] > spec[best]) best = b;
      const tol = Math.max(1 / BINS_PER_SEMITONE, 12 * Math.log2(1 + SAMPLE_RATE / FFT_SIZE / 2 / f) + 1 / (2 * BINS_PER_SEMITONE));
      expect(Math.abs(12 * Math.log2(binHz(best) / f)), `midi ${m}`).toBeLessThanOrEqual(tol);
      expect(spec[best], `midi ${m}`).toBeGreaterThan(0.8);
      expect(spec[best], `midi ${m}`).toBeLessThan(1.05);
    }
  });
});

describe('MIDI file', () => {
  it('round-trips notes, including overlapping and repeated keys', () => {
    const notes = [
      { midi: 60, start: 0.5, duration: 0.4, velocity: 100 },
      { midi: 48, start: 0.5, duration: 1.0, velocity: 60 },
      { midi: 60, start: 0.9, duration: 0.25, velocity: 80 },
    ];
    const back = readMidi(writeMidi(notes)).map((n) => ({ ...n, start: +n.start.toFixed(3), duration: +n.duration.toFixed(3) }));
    expect(back).toEqual([...notes].sort((a, b) => a.start - b.start || a.midi - b.midi));
  });
  it('reads running status across a meta event', () => {
    // Format 0, PPQ 480: note on C4 (status 0x90), meta text, running-status note on E4, offs.
    const track = [0x00, 0x90, 60, 100, 0x00, 0xff, 0x01, 0x01, 0x41, 0x00, 64, 90,
      0x83, 0x60, 0x80, 60, 0, 0x00, 0x80, 64, 0, 0x00, 0xff, 0x2f, 0x00];
    const file = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0,
      0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]);
    expect(readMidi(file).map((n) => [n.midi, +n.duration.toFixed(3)])).toEqual([[60, 0.5], [64, 0.5]]);
  });
  it('reads a format-1 file with a tempo track and a note track', () => {
    const t1 = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, 0x00, 0xff, 0x2f, 0x00]; // 500000 us/qn
    const t2 = [0x00, 0x90, 60, 100, 0x83, 0x60, 0x80, 60, 0, 0x00, 0xff, 0x2f, 0x00];
    const file = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, 0x01, 0xe0,
      0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, t1.length, ...t1, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, t2.length, ...t2]);
    expect(readMidi(file).map((n) => [n.midi, +n.duration.toFixed(3)])).toEqual([[60, 0.5]]);
  });
  it('starts with a valid header', () => {
    const b = writeMidi([]);
    expect(String.fromCharCode(...b.slice(0, 4))).toBe('MThd');
    expect(String.fromCharCode(...b.slice(14, 18))).toBe('MTrk');
  });
});
