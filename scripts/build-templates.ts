// Builds the default note dictionary (one spectral template per key, A0..C8)
// from Salamander Grand Piano recordings (Yamaha C5, Alexander Holm, CC-BY 3.0).
// Run after `npm run fixtures`:  npx tsx scripts/build-templates.ts
//
// Template for key k = mean log-frequency magnitude spectrum over 30..400 ms
// after the strike, L1-normalised. One template per note, as in the real-time
// NMF sight-reading system of Cheng, Hu & Saul (ICASSP 2008).
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SalamanderPiano } from '../tests/real';
import { Spectrogram, SAMPLE_RATE, HOP, FFT_SIZE, N_BINS } from '../src/audio/spectrum';

const FROM_S = 0.03, TO_S = 0.4, STRIKE_S = 0.2;
const piano = new SalamanderPiano(SAMPLE_RATE);
const sg = new Spectrogram();
const rows: number[][] = [];
for (let m = 21; m <= 108; m++) {
  const audio = piano.render([{ midi: m, at: STRIKE_S, until: 2, gain: 0.3 }], 1.2, { noise: 0 });
  const sum = new Float64Array(N_BINS);
  let n = 0;
  for (let s = 0; s + FFT_SIZE <= audio.length; s += HOP) {
    const centre = (s + FFT_SIZE / 2) / SAMPLE_RATE - STRIKE_S;
    if (centre < FROM_S || centre > TO_S) continue;
    const spec = sg.frame(audio.subarray(s, s + FFT_SIZE));
    for (let b = 0; b < N_BINS; b++) sum[b] += spec[b];
    n++;
  }
  const total = sum.reduce((a, b) => a + b, 0);
  rows.push([...sum].map((v) => +((v / total) || 0).toPrecision(3)));
  if (n === 0) throw new Error(`no frames for ${m}`);
}
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'audio', 'templates.json');
writeFileSync(out, JSON.stringify({ source: 'Salamander Grand Piano (Yamaha C5), CC-BY 3.0', firstMidi: 21, bins: N_BINS, templates: rows }));
console.log('wrote', out, rows.length, 'templates x', N_BINS, 'bins');
