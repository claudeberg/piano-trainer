// Downloads real piano recordings used by the tests into tests/fixtures/
// (git-ignored). Run: npm run fixtures
//
// - Salamander Grand Piano (Yamaha C5, recorded by Alexander Holm, CC-BY 3.0),
//   one sample every 3 semitones A0..C8, as mirrored in the Tone.js audio repo.
// - "cut_liszt": Lang Lang playing Liszt's Liebestraum (excerpt) with a
//   reference transcription by ByteDance's high-resolution piano transcription
//   model, from the piano_transcription_inference repo. The reference is a
//   model output, not hand-annotated ground truth.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { MODEL_BASE, MODEL_FILES } from '../src/audio/neural/model.ts'; // run with tsx (npm run fixtures)

const DIR = new URL('../tests/fixtures/', import.meta.url).pathname;
const SAL = 'https://raw.githubusercontent.com/Tonejs/audio/master/salamander/';
const LISZT = 'https://raw.githubusercontent.com/qiuqiangkong/piano_transcription_inference/master/resources/';

const names = ['A0'];
for (let o = 1; o <= 7; o++) names.push(`C${o}`, `Ds${o}`, `Fs${o}`, `A${o}`);
names.push('C8');

const files = [
  ...names.map((n) => [`${SAL}${n}.mp3`, `salamander/${n}.mp3`]),
  [`${LISZT}cut_liszt.mp3`, 'cut_liszt.mp3'],
  [`${LISZT}cut_liszt.mid`, 'cut_liszt.mid'],
  ...MODEL_FILES.map((n) => [`${MODEL_BASE}${n}`, `amt/${n}`]),
];

await mkdir(join(DIR, 'salamander'), { recursive: true });
await mkdir(join(DIR, 'amt'), { recursive: true });
for (const [url, rel] of files) {
  const out = join(DIR, rel);
  try { await access(out); continue; } catch { /* missing: download */ }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  await writeFile(out, Buffer.from(await res.arrayBuffer()));
  console.log('fetched', rel);
}
