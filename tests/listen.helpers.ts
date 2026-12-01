// Wait-mode listening helpers shared by the listening tests.
import { Listener } from '../vendor/piano-listener/src/nmf/listener';
import { WaitDriver } from '../src/audio/waitDriver';
import { PracticeSession } from '../src/practice';
import { buildSteps, type Hand, type NoteEvent } from '../src/music/score';
import { SONGS } from '../src/music/songs';
import type { RealStrike } from './real';

/**
 * The songs the listening simulations run on: the first seven, at their Easy
 * level (the arrangements the measured figures in README.md come from).
 * Other songs and levels are checked for structure in score.test.ts.
 */
export const LISTEN_SONGS = ['c-scale', 'mary', 'twinkle', 'frere-jacques', 'ode-to-joy', 'jingle-bells', 'fur-elise']
  .map((id) => SONGS.find((s) => s.id === id)!);

/** Score-informed listening as in main.ts (built-in listener): where the session got to, and mistakes. */
export function listen(events: NoteEvent[], hands: Set<Hand>, audio: Float32Array) {
  const session = new PracticeSession(buildSteps(events, hands), { ignoreOctave: false });
  const driver = new WaitDriver(session);
  const listener = new Listener();
  const latencies: number[] = [];
  const CHUNK = 128; // AudioWorklet render quantum
  for (let i = 0; i < audio.length; i += CHUNK) {
    listener.push(audio.subarray(i, i + CHUNK), () => driver.candidates(), (r) => {
      for (const m of driver.feed(r.onsets)) if (m.result !== 'wrong') latencies.push(listener.time - m.t);
    });
  }
  return { pos: session.position, total: session.steps.length, mistakes: session.mistakes, latencies };
}

export function performance(songId: string, hands: Set<Hand>, bpm: number, jitterMs: number) {
  const song = SONGS.find((s) => s.id === songId)!;
  const beat = 60 / bpm;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
  const strikes: RealStrike[] = song.events.filter((e) => hands.has(e.hand)).map((e) => ({
    midi: e.midi,
    at: 0.6 + e.start * beat + (jitterMs / 1000) * rnd(),
    until: 0.6 + (e.start + e.dur) * beat - 0.03,
    gain: (e.hand === 'L' ? 0.2 : 0.3) * (0.8 + 0.2 * rnd()),
  }));
  return { events: song.events, strikes };
}
