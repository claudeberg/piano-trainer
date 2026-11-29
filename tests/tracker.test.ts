import { describe, it, expect } from 'vitest';
import { NoteTracker } from '../src/audio/noteTracker';
import { YinDetector, rms } from '../src/audio/pitch';
import { nameToMidi, midiToName } from '../src/music/notes';
import { renderPiano, Strike } from './synth';

const SR = 48000;
const WIN = 2048;
const ONSET_WIN = 512; // matches the app (10.7 ms at 48 kHz)

/** Run the full mic pipeline (YIN + tracker) over a rendered signal at a given frame rate. */
function runPipeline(sig: Float32Array, fps = 60): number[] {
  const det = new YinDetector({ sampleRate: SR });
  const tr = new NoteTracker();
  const hop = SR / fps;
  const events: number[] = [];
  for (let end = WIN; end <= sig.length; end += hop) {
    const e = Math.floor(end);
    const win = sig.subarray(e - WIN, e);
    const p = det.detect(win);
    const info = tr.process({
      t: (e / SR) * 1000, level: rms(win), onsetLevel: rms(win.subarray(WIN - ONSET_WIN)), freq: p?.freq ?? null,
    });
    if (info.event !== null) events.push(info.event);
  }
  return events;
}

function strikes(names: string, interval: number, gain = 0.3): Strike[] {
  return names.split(' ').map((n, i) => ({ midi: nameToMidi(n), at: 0.2 + i * interval, gain }));
}

describe('NoteTracker end-to-end on synthetic piano', () => {
  const twinkle = 'C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4';

  for (const fps of [60, 120]) {
    it(`detects repeated notes with overlapping sustain at ${fps} fps`, () => {
      const s = strikes(twinkle, 0.45);
      const sig = renderPiano(s, 0.2 + s.length * 0.45 + 0.8, SR);
      expect(runPipeline(sig, fps).map(midiToName)).toEqual(twinkle.split(' '));
    });
  }

  it('handles quiet playing above the noise floor', () => {
    const s = strikes('E4 D4 C4 D4 E4 E4 E4', 0.4, 0.05);
    const sig = renderPiano(s, 3.5, SR, { noise: 0.002 });
    expect(runPipeline(sig).map(midiToName)).toEqual('E4 D4 C4 D4 E4 E4 E4'.split(' '));
  });

  it('handles faster playing (~4 notes/s)', () => {
    const line = 'C4 D4 E4 F4 G4 A4 B4 C5 C5 B4 A4 G4';
    const s = strikes(line, 0.25);
    const sig = renderPiano(s, 0.2 + s.length * 0.25 + 0.8, SR);
    expect(runPipeline(sig).map(midiToName)).toEqual(line.split(' '));
  });

  it('does not double-trigger on slow string beating (+/-3 dB at 2 Hz)', () => {
    const sig = renderPiano([{ midi: 64, at: 0.2 }], 4, SR);
    const depth = 1 - Math.pow(10, -6 / 20); // 6 dB peak-to-peak
    for (let i = 0; i < sig.length; i++) {
      sig[i] *= 1 - depth / 2 + (depth / 2) * Math.sin(2 * Math.PI * 2 * i / SR);
    }
    expect(runPipeline(sig)).toEqual([64]);
  });

  it('emits nothing for background noise', () => {
    const sig = renderPiano([], 3, SR, { noise: 0.01 });
    expect(runPipeline(sig)).toEqual([]);
  });

  it('the same note again after it has died away counts again', () => {
    const sig = renderPiano([{ midi: 60, at: 0.2 }, { midi: 60, at: 4.0, gain: 0.1 }], 5, SR);
    expect(runPipeline(sig)).toEqual([60, 60]);
  });

  it('a single long note decaying to silence emits once', () => {
    const sig = renderPiano([{ midi: 57, at: 0.2 }], 5, SR);
    expect(runPipeline(sig)).toEqual([57]);
  });
});

describe('NoteTracker unit behaviour', () => {
  const C4 = 261.63, G4 = 392.0, C5 = 523.25;
  function feed(tr: NoteTracker, frames: [number, number | null][], dt = 16.7, t0 = 0) {
    const out: number[] = [];
    frames.forEach(([level, freq], i) => {
      const r = tr.process({ t: t0 + i * dt, level, freq });
      if (r.event !== null) out.push(r.event);
    });
    return out;
  }
  const silence = (n: number) => Array.from({ length: n }, () => [0.001, null] as [number, null]);
  const tone = (n: number, f: number, start = 0.2, decay = 0.97) =>
    Array.from({ length: n }, (_, i) => [start * decay ** i, f] as [number, number]);

  it('ignores an octave jump during decay without a new onset', () => {
    const tr = new NoteTracker();
    const frames = [...silence(10), ...tone(15, C4), ...tone(30, C5, 0.2 * 0.97 ** 15)];
    expect(feed(tr, frames)).toEqual([60]);
  });

  it('accepts a legato change to a non-harmonic note without onset', () => {
    const tr = new NoteTracker();
    const frames = [...silence(10), ...tone(15, C4), ...tone(30, G4, 0.2 * 0.97 ** 15)];
    expect(feed(tr, frames)).toEqual([60, 67]);
  });

  it('drops a pitch more than 40 cents out of tune', () => {
    const tr = new NoteTracker();
    const off = C4 * Math.pow(2, 45 / 1200);
    expect(feed(tr, [...silence(10), ...tone(20, off)])).toEqual([]);
  });
});
