// Listening in conditions closer to an iPad in a room than the clean renders:
// a quiet room with hum, clicks and handling noise (should hear nothing), and
// the app's own piano played from another device's small speaker into the
// room (should be heard). Needs `npm run fixtures`.
import { describe, it, expect, beforeAll } from 'vitest';
import { SAMPLE_RATE } from '../src/audio/spectrum';
import { SONGS } from '../src/music/songs';
import { type Hand } from '../src/music/score';
import { haveFixtures, SalamanderPiano } from './real';
import { listen, performance } from './listen.real.test';
import * as H from './listen.room.helpers';

const SR = SAMPLE_RATE;
const { roomNoise, addClicks, room, speaker, normPeak } = H;

describe.runIf(haveFixtures)('listening in a room', { timeout: 120_000 }, () => {
  let piano: SalamanderPiano;
  beforeAll(() => { piano = new SalamanderPiano(SR); });
  const right = new Set<Hand>(['R']);
  const both = new Set<Hand>(['L', 'R']);
  const song = SONGS.find((s) => s.id === 'twinkle')!;

  for (const level of [-75, -65, -55]) {
    it(`a quiet room (${level} dBFS) with hum, clicks and knocks hears nothing`, () => {
      const audio = addClicks(roomNoise(8, level), 2, level + 25);
      const r = listen(song.events, right, audio);
      expect({ pos: r.pos, mistakes: r.mistakes }).toEqual({ pos: 0, mistakes: 0 });
    });
  }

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
