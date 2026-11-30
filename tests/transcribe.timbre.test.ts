// Recording must not drop clean notes of a timbre other than the Salamander
// piano the templates come from (another piano, a digital piano, the app's
// own voice). Rendered here: 16 harmonics like the app's piano voice.
import { describe, it, expect } from 'vitest';
import { transcribe } from '../src/audio/transcriber';
import { SAMPLE_RATE } from '../src/audio/spectrum';
import { midiToFreq } from '../src/music/notes';

const HARMONICS = [1, 0.7, 0.5, 0.45, 0.3, 0.25, 0.2, 0.15, 0.12, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02];

function render(notes: { midi: number; at: number; len: number }[], seconds: number): Float32Array {
  const a = new Float32Array(Math.ceil(seconds * SAMPLE_RATE));
  let seed = 3;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
  for (let i = 0; i < a.length; i++) a[i] = 10 ** (-75 / 20) * rnd(); // quiet room
  for (const n of notes) {
    const f = midiToFreq(n.midi);
    for (let i = Math.floor(n.at * SAMPLE_RATE); i < Math.min(a.length, (n.at + n.len + 0.5) * SAMPLE_RATE); i++) {
      const t = i / SAMPLE_RATE - n.at;
      let env = t < 0.005 ? t / 0.005 : Math.exp(-(t - 0.005) / 0.45);
      if (t > n.len) env *= Math.exp(-(t - n.len) / 0.08);
      let v = 0;
      for (let h = 1; h <= HARMONICS.length && h * f < SAMPLE_RATE / 2; h++) v += HARMONICS[h - 1] * Math.sin(2 * Math.PI * h * f * t);
      a[i] += 0.08 * env * v;
    }
  }
  return a;
}

describe('transcription of another timbre', { timeout: 60_000 }, () => {
  it('a melody and a chord in a 16-harmonic voice are recorded completely, nothing extra', () => {
    const seq = [[60], [64], [67], [72], [48, 60, 64, 67]];
    const notes = seq.flatMap((ch, i) => ch.map((midi) => ({ midi, at: 1 + i * 0.6, len: 0.5 })));
    const got = transcribe(render(notes, 5.5)).map((n) => [n.midi, Math.round((n.start - 1) / 0.6) + 0]); // + 0: no -0
    expect(got).toEqual(notes.map((n) => [n.midi, Math.round((n.at - 1) / 0.6)]).sort((a, b) => a[1] - b[1] || a[0] - b[0]));
  });
});
