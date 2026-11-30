// Wait-mode listening (score-informed NMF) on real piano recordings.
// Needs `npm run fixtures`. NOTE: the default templates are built from the
// same Salamander piano, so these numbers are optimistic for other pianos;
// see the cross-instrument test at the end.
import { describe, it, expect, beforeAll } from 'vitest';
import { Listener } from '../src/audio/listener';
import { SAMPLE_RATE } from '../src/audio/spectrum';
import { StreamResampler } from '../src/audio/resample';
import { WaitDriver } from '../src/audio/waitDriver';
import { PracticeSession } from '../src/practice';
import { buildSteps, parseVoice, type Hand, type NoteEvent } from '../src/music/score';
import { SONGS } from '../src/music/songs';
import { nameToMidi } from '../src/music/notes';
import { haveFixtures, SalamanderPiano, type RealStrike } from './real';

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

// Each test analyses up to ~40 s of audio; allow 60 s per test (default is 5 s).
describe.runIf(haveFixtures)('wait-mode listening on real piano recordings (Salamander Yamaha C5)', { timeout: 60_000 }, () => {
  let piano: SalamanderPiano;
  beforeAll(() => { piano = new SalamanderPiano(SAMPLE_RATE); });
  const render = (strikes: RealStrike[], noise?: number) =>
    piano.render(strikes, Math.max(...strikes.map((s) => s.until)) + 1, { noise });

  const both = new Set<Hand>(['L', 'R']);
  const allLatencies: number[] = [];
  for (const song of SONGS) {
    it(`${song.id}: both hands, human timing (+/-25 ms), completes with no false mistakes`, () => {
      const p = performance(song.id, both, song.id === 'fur-elise' ? 110 : 80, 25);
      const r = listen(p.events, both, render(p.strikes));
      allLatencies.push(...r.latencies);
      expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: r.total, mistakes: 0 });
    });
  }

  it('Für Elise right hand at 140 BPM (same key repeated 214 ms apart)', () => {
    const R = new Set<Hand>(['R']);
    const p = performance('fur-elise', R, 140, 10);
    const r = listen(p.events, R, render(p.strikes));
    expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: r.total, mistakes: 0 });
  });

  it('noisy room (noise 10x higher)', () => {
    const p = performance('twinkle', both, 80, 25);
    const r = listen(p.events, both, render(p.strikes, 0.02));
    expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: r.total, mistakes: 0 });
  });

  it('full microphone chain: 48 kHz capture resampled to 22050 Hz', () => {
    const p = performance('ode-to-joy', both, 80, 25);
    const mic = new SalamanderPiano(48000).render(p.strikes, Math.max(...p.strikes.map((s) => s.until)) + 1);
    const rs = new StreamResampler(48000, SAMPLE_RATE);
    const parts: Float32Array[] = [];
    for (let i = 0; i < mic.length; i += 128) parts.push(rs.process(mic.subarray(i, i + 128)));
    const r = listen(p.events, both, Float32Array.from(parts.flatMap((x) => [...x])));
    expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: r.total, mistakes: 0 });
  });

  // Negative cases: these must not be let through.
  const n = nameToMidi;
  const ev = (rh: string, lh = 'r:100') => [...parseVoice(rh, 'R'), ...parseVoice(lh, 'L')];

  it('wrong melody note (F#4 for E4) is a mistake and does not advance', () => {
    const r = listen(ev('C4:2 E4:2'), both, render([{ midi: n('C4'), at: 0.5, until: 1.4 }, { midi: n('F#4'), at: 1.5, until: 2.5 }]));
    expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: 1, mistakes: 1 });
  });
  it('chord with the left-hand note missing does not advance', () => {
    expect(listen(ev('E4:2 F4:2', 'C3:2 r:2'), both, render([{ midi: n('E4'), at: 0.5, until: 2 }])).pos).toBe(0);
  });
  it('chord with the left hand a semitone off (C#3 for C3) does not advance', () => {
    expect(listen(ev('E4:2 F4:2', 'C3:2 r:2'), both, render([
      { midi: n('E4'), at: 0.5, until: 2 }, { midi: n('C#3'), at: 0.5, until: 2, gain: 0.2 },
    ])).pos).toBe(0);
  });
  it('a held note does not count again for the next step without a new strike', () => {
    expect(listen(ev('E4:2 E4:2'), both, render([{ midi: n('E4'), at: 0.5, until: 3.5 }])).pos).toBe(1);
  });
  it('a held bass note does not count again under a new melody note', () => {
    expect(listen(ev('E4 G4', 'C3 C3'), both, render([
      { midi: n('C3'), at: 0.5, until: 2.5, gain: 0.2 }, { midi: n('E4'), at: 0.5, until: 1.2 }, { midi: n('G4'), at: 1.3, until: 2.5 },
    ])).pos).toBe(1);
  });

  for (const noise of [0.002, 0.02, 0.05]) {
    it(`room noise alone (level ${noise}) produces no notes`, () => {
      let seed = 3;
      const audio = Float32Array.from({ length: SAMPLE_RATE * 6 }, () => noise * (((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1));
      const r = listen(ev('C4 D4 E4', 'C3:3'), both, audio);
      expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: 0, mistakes: 0 });
    });
  }

  it('reports response latency (frame centre to credit)', () => {
    const s = [...allLatencies].sort((a, b) => a - b);
    const q = (p: number) => s[Math.floor(p * (s.length - 1))];
    console.log(`latency over ${s.length} notes: median ${(q(0.5) * 1000).toFixed(0)} ms, p95 ${(q(0.95) * 1000).toFixed(0)} ms`);
    expect(s.length).toBeGreaterThan(0);
  });
});
