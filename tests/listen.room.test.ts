// Listening in conditions closer to an iPad in a room than the clean renders:
// a silent room with hum and noise (should hear nothing), and
// the app's own piano played from another device's small speaker into the
// room (should be heard). Needs `npm run fixtures`.
import { describe, it, expect, beforeAll } from 'vitest';
import { SAMPLE_RATE } from '../vendor/piano-listener/src/nmf/spectrum';
import { SONGS } from '../src/music/songs';
import { type Hand } from '../src/music/score';
import { haveFixtures, SalamanderPiano } from './real';
import { listen, performance } from './listen.helpers';
import * as H from './listen.room.helpers';

const SR = SAMPLE_RATE;
const { roomNoise, room, speaker, normPeak } = H;

describe.runIf(haveFixtures)('listening in a room', { timeout: 120_000 }, () => {
  let piano: SalamanderPiano;
  beforeAll(() => { piano = new SalamanderPiano(SR); });
  const right = new Set<Hand>(['R']);
  const both = new Set<Hand>(['L', 'R']);
  const song = SONGS.find((s) => s.id === 'twinkle')!;

  for (const level of [-75, -65, -55]) {
    it(`a silent room (${level} dBFS room noise) hears nothing`, () => {
      const r = listen(song.events, right, roomNoise(8, level));
      expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: 0, mistakes: 0 });
    });
  }

  // Each key G#4..C7 of the app's piano, struck 3 times (0.8 s apart), from
  // another device's small speaker across a room: B5 was lost or heard as
  // C6/C#6 while a broadband-share rule dropped onsets (it was tuned on
  // synthetic clicks; removed). Only that every strike is credited is checked:
  // D5 and F#5 also get one false neighbour at their key release, from this
  // simulated room's echo, not confirmed on a real device.
  it('high keys from a small speaker across a room are heard', () => {
    const missed: string[] = [];
    for (let m = 68; m <= 96; m++) {
      const strikes = [0, 1, 2].map((i) => ({ midi: m, at: 0.5 + i * 0.8, until: 1.1 + i * 0.8, gain: 0.3 }));
      let audio = normPeak(room(speaker(piano.render(strikes, 3, { noise: 0 })), 0.5), -20);
      const n = roomNoise(audio.length / SR, -65);
      for (let i = 0; i < audio.length; i++) audio[i] += n[i];
      const r = listen([0, 1, 2].map((i) => ({ midi: m, start: i, dur: 1, hand: 'R' as const })), right, audio);
      if (r.pos !== 3) missed.push(`${m}: ${r.pos}/3`);
    }
    expect(missed).toEqual([]);
  });

  const speakerRoom = (hands: Set<Hand>, peakDb: number, noiseDb: number | null) => {
    const p = performance('twinkle', hands, 80, 25);
    let audio = piano.render(p.strikes, Math.max(...p.strikes.map((s) => s.until)) + 1, { noise: 0 });
    audio = normPeak(room(speaker(audio), 0.5), peakDb);
    if (noiseDb !== null) {
      const n = roomNoise(audio.length / SR, noiseDb);
      for (let i = 0; i < audio.length; i++) audio[i] += n[i];
    }
    return listen(p.events, hands, audio);
  };

  for (const peakDb of [-20, -35]) {
    it(`the app's piano (right hand) from another device's speaker across a room (peak ${peakDb} dBFS) is heard to the end`, () => {
      const r = speakerRoom(right, peakDb, -65);
      expect(r.pos).toBe(r.total);
    });
    // Known limitation, kept to measure progress: a few wrong notes are still
    // counted (1 at -20 dBFS, 3 at -35 dBFS when this was written).
    it.fails(`... and without false mistakes (peak ${peakDb} dBFS)`, () => {
      expect(speakerRoom(right, peakDb, -65).mistakes).toBe(0);
    });
  }

  // Known limitation: a small speaker drops the bass notes' fundamentals, and
  // their upper partials are credited to notes an octave or a twelfth up, so
  // the left hand is not heard (stuck at step 8 of 42 when this was written).
  // Analysing only above 250 Hz fixed this but broke the full-range tests.
  it.fails('both hands through the speaker and room', () => {
    const r = speakerRoom(both, -25, null);
    expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: r.total, mistakes: 0 });
  });
});
