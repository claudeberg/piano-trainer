// The neural listener (piano-listener's realtime model: vendor/piano-listener, used via src/audio/neural/) on
// the same material as the built-in listener's tests, for comparison.
// Needs `npm run fixtures` (which also downloads the model, 54 MB).
import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RealtimeTranscriber, type NoteEvent } from '../vendor/piano-listener/src/realtime';
import { GATE_THRESHOLD } from '../src/audio/neural/model';
import { WaitDriver } from '../src/audio/waitDriver';
import { PracticeSession } from '../src/practice';
import { buildSteps, type Hand, type NoteEvent as ScoreEvent } from '../src/music/score';
import { SONGS } from '../src/music/songs';
import { SAMPLE_RATE } from '../src/audio/spectrum';
import { FIXTURES, haveFixtures, decode, readMidiNotes, onsetF1, SalamanderPiano } from './real';
import { performance } from './listen.helpers';
import * as H from './listen.room.helpers';

const MODEL = join(FIXTURES, 'amt');
const haveModel = haveFixtures && existsSync(join(MODEL, 'amt-step.onnx'));
/** Same rate as the built-in listener's tests, so the room helpers apply; the model resamples to 16 kHz. */
const SR = SAMPLE_RATE;
/** AudioWorklet render quantum. */
const CHUNK = 128;

let tr: RealtimeTranscriber;
/** Compute per 32 ms hop in the last run (ms). */
let lastMsPerHop = 0;

/** Stream audio through the model; every event, with the stream time ("now") it was reported at. */
async function run(audio: Float32Array): Promise<{ e: NoteEvent; now: number }[]> {
  const s = tr.stream(SR);
  const out: { e: NoteEvent; now: number }[] = [];
  for (let i = 0; i < audio.length; i += CHUNK) {
    const now = Math.min(audio.length, i + CHUNK) / SR;
    for (const e of await s.push(audio.subarray(i, i + CHUNK))) out.push({ e, now });
  }
  lastMsPerHop = s.computeMs / s.hops;
  return out;
}

/** Notes (onset .. release) from the events. */
function notes(events: { e: NoteEvent }[]) {
  const open = new Map<number, number>();
  const out: { midi: number; start: number; end: number }[] = [];
  for (const { e } of events) {
    if (e.type === 'on') { open.set(e.pitch, e.time); continue; }
    const s = open.get(e.pitch);
    if (s !== undefined) out.push({ midi: e.pitch, start: s, end: e.time });
    open.delete(e.pitch);
  }
  for (const [midi, start] of open) out.push({ midi, start, end: start + 0.1 });
  return out;
}

/** Wait mode as in main.ts: note starts -> WaitDriver (exact). */
async function listen(events: ScoreEvent[], hands: Set<Hand>, audio: Float32Array) {
  const session = new PracticeSession(buildSteps(events, hands), { ignoreOctave: false });
  const driver = new WaitDriver(session, undefined, true);
  const latencies: number[] = [];
  const wrong: number[] = [];
  // One feed per batch of events, as the worker posts them.
  const batches = new Map<number, NoteEvent[]>();
  for (const { e, now } of await run(audio)) if (e.type === 'on') batches.set(now, [...(batches.get(now) ?? []), e]);
  for (const [now, events] of batches) {
    for (const m of driver.feed(events.map((e) => ({ midi: e.pitch, t: e.time, gain: 1 })), now)) {
      if (m.result === 'wrong') wrong.push(m.midi);
      else latencies.push(now - m.t);
    }
  }
  return { pos: session.position, total: session.steps.length, mistakes: session.mistakes, wrong, latencies };
}

describe.runIf(haveModel)('neural listener (piano-listener realtime model)', { timeout: 300_000 }, () => {
  let piano: SalamanderPiano;
  beforeAll(async () => {
    piano = new SalamanderPiano(SR);
    const mel = readFileSync(join(MODEL, 'amt-mel-basis.f32'));
    tr = await RealtimeTranscriber.create({
      step: new Uint8Array(readFileSync(join(MODEL, 'amt-step.onnx'))),
      melBasis: new Float32Array(mel.buffer, mel.byteOffset, mel.byteLength / 4),
    }, { numThreads: 1, gateThreshold: GATE_THRESHOLD });
  });
  const render = (strikes: { midi: number; at: number; until: number; gain?: number }[], noise?: number) =>
    piano.render(strikes, Math.max(...strikes.map((s) => s.until)) + 1, { noise });
  const both = new Set<Hand>(['L', 'R']);
  const right = new Set<Hand>(['R']);

  for (const song of SONGS) {
    // Known limit, kept to measure progress: in Ode to Joy the model misses
    // C3 struck with C4 at 6.62 s (it reports only the C4), and this open-loop
    // simulation does not replay a missed note, so it stays at step 8 and every
    // later note counts as a mistake. C3+C4 at 23.10 s is heard.
    (song.id === 'ode-to-joy' ? it.fails : it)(`${song.id}: both hands, human timing (+/-25 ms), completes with no false mistakes`, async () => {
      const p = performance(song.id, both, song.id === 'fur-elise' ? 110 : 80, 25);
      const r = await listen(p.events, both, render(p.strikes));
      const lat = r.latencies.sort((a, b) => a - b);
      console.log(song.id, JSON.stringify({ pos: r.pos, total: r.total, wrong: r.wrong, latencyMedianMs: Math.round(1000 * lat[lat.length >> 1]) }));
      expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: r.total, mistakes: 0 });
    });
  }

  it('Für Elise right hand at 140 BPM (same key repeated 214 ms apart)', async () => {
    const p = performance('fur-elise', right, 140, 10);
    const r = await listen(p.events, right, render(p.strikes));
    expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: r.total, mistakes: 0 });
  });

  // Transcription (record -> notes), same material and scoring as transcribe.real.test.ts.
  for (const [id, bpm] of [['twinkle', 100], ['fur-elise', 140], ['ode-to-joy', 100]] as const) {
    it(`transcribes ${id} (both hands)`, async () => {
      const song = SONGS.find((s) => s.id === id)!;
      const beat = 60 / bpm;
      const strikes = song.events.map((e) => ({ midi: e.midi, at: 0.5 + e.start * beat, until: 0.5 + (e.start + e.dur) * beat - 0.03, gain: e.hand === 'L' ? 0.2 : 0.3 }));
      const score = onsetF1(strikes.map((s) => ({ midi: s.midi, start: s.at, end: s.until })), notes(await run(render(strikes))));
      console.log('transcribe', id, JSON.stringify(score));
      expect(score.f1).toBeGreaterThanOrEqual(0.9);
    });
  }

  it('transcribes a real performance (Liszt excerpt, other piano, pedal)', async () => {
    const score = onsetF1(readMidiNotes(join(FIXTURES, 'cut_liszt.mid')), notes(await run(decode(join(FIXTURES, 'cut_liszt.mp3'), SR))));
    console.log('transcribe liszt', JSON.stringify(score), `${lastMsPerHop.toFixed(2)} ms per 32 ms hop`);
    expect(score.f1).toBeGreaterThanOrEqual(0.5);
  });

  // The room tests of listen.room.test.ts.
  const song = SONGS.find((s) => s.id === 'twinkle')!;
  for (const level of [-75, -65, -55]) {
    it(`a quiet room (${level} dBFS) with hum, clicks and knocks hears nothing`, async () => {
      const r = await listen(song.events, right, H.addClicks(H.roomNoise(8, level), 2, level + 25));
      expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: 0, mistakes: 0 });
    });
  }

  const speakerRoom = async (hands: Set<Hand>, peakDb: number, noiseDb: number | null) => {
    const p = performance('twinkle', hands, 80, 25);
    let audio = piano.render(p.strikes, Math.max(...p.strikes.map((s) => s.until)) + 1, { noise: 0 });
    audio = H.normPeak(H.room(H.speaker(audio), 0.5), peakDb);
    if (noiseDb !== null) {
      const n = H.roomNoise(audio.length / SR, noiseDb);
      for (let i = 0; i < audio.length; i++) audio[i] += n[i];
    }
    return listen(p.events, hands, audio);
  };
  for (const peakDb of [-20, -35]) {
    it(`the app's piano (right hand) from another device's speaker across a room (peak ${peakDb} dBFS)`, async () => {
      const r = await speakerRoom(right, peakDb, -65);
      console.log('speaker R', peakDb, JSON.stringify({ pos: r.pos, total: r.total, wrong: r.wrong }));
      expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: r.total, mistakes: 0 });
    });
  }
  it('both hands through the speaker and room', async () => {
    const r = await speakerRoom(both, -25, null);
    console.log('speaker LR', JSON.stringify({ pos: r.pos, total: r.total, wrong: r.wrong }));
    expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: r.total, mistakes: 0 });
  });
});
