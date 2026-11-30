// Score-informed listening on a REAL recording: Lang Lang's Liszt excerpt
// (another piano, pedal, room), with its reference transcription used as the
// score. Measures what wait mode depends on: are the score's notes confirmed
// when played, and are confident wrong notes reported where none were played.
// Needs `npm run fixtures`. The reference is a model's transcription
// (ByteDance high-resolution), not hand-annotated.
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { Listener } from '../src/audio/listener';
import { SAMPLE_RATE } from '../src/audio/spectrum';
import { CREDIT_GAIN, WRONG_GAIN } from '../src/audio/waitDriver';
import { FIXTURES, haveFixtures, decode, readMidiNotes, type RefNote } from './real';

/** Score window around now (s): notes the player may be playing (recent, current, next). */
const AROUND_S = 0.5;
/** Onset tolerance (MIREX standard). */
const TOL_S = 0.05;
/** Likely mistakes modelled around each score note, as WaitDriver.candidates. */
const MISTAKE_OFFSETS = [-2, -1, 1, 2];
/** Wait mode does not count these intervals to a nearby score note as mistakes (NMF splits energy onto them). */
const RELATED = new Set([0, 12, 19, 24]);

export interface FollowScore { ref: number; confirmed: number; recall: number; wrong: number; wrongPerMin: number }

/** Built-in listener over a real recording, candidates from the reference score. */
export function followBuiltIn(audio: Float32Array, ref: readonly RefNote[], listener = new Listener()): FollowScore {
  const near = (t: number) => ref.filter((n) => Math.abs(n.start - t) <= AROUND_S || (n.start <= t && n.end >= t));
  const confirmed = new Set<RefNote>();
  let wrong = 0;
  const CHUNK = 128;
  for (let i = 0; i < audio.length; i += CHUNK) {
    listener.push(audio.subarray(i, i + CHUNK), () => {
      const set = new Set<number>();
      for (const n of near(listener.time)) for (const d of [0, ...MISTAKE_OFFSETS]) set.add(n.midi + d);
      return [...set];
    }, (r) => {
      for (const o of r.onsets) {
        const hit = ref.find((n) => n.midi === o.midi && Math.abs(n.start - o.t) <= TOL_S && !confirmed.has(n));
        if (hit) { if (o.gain >= CREDIT_GAIN) confirmed.add(hit); continue; }
        if (o.gain < WRONG_GAIN || o.fallback) continue;
        if (near(o.t).some((n) => RELATED.has(Math.abs(n.midi - o.midi)))) continue;
        wrong++;
      }
    });
  }
  const minutes = audio.length / SAMPLE_RATE / 60;
  return { ref: ref.length, confirmed: confirmed.size, recall: confirmed.size / ref.length, wrong, wrongPerMin: wrong / minutes };
}

describe.runIf(haveFixtures)('score-following a real recording (Liszt excerpt)', { timeout: 300_000 }, () => {
  it('built-in listener', () => {
    const audio = decode(join(FIXTURES, 'cut_liszt.mp3'), SAMPLE_RATE);
    const s = followBuiltIn(audio, readMidiNotes(join(FIXTURES, 'cut_liszt.mid')));
    console.log('liszt follow built-in', JSON.stringify(s));
    // Measured 2026-11-30: 111 of 506 confirmed (0.22), 0 wrong. The neural
    // listener transcribes the same clip at onset F1 0.90 without the score.
    // Not raised by: flux threshold K 5 -> 3 (0.26, breaks 2 tests), shares of
    // the spectral increase instead of the frame (0.52 but 31 wrong; real and
    // false shares overlap at every threshold), calibrating on the first half
    // (second half 0.19 -> 0.22). Floors under the measurement:
    expect(s.recall).toBeGreaterThanOrEqual(0.2);
    expect(s.wrong).toBeLessThanOrEqual(2);
  });
});
