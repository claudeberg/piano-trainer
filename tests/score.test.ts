import { describe, it, expect } from 'vitest';
import { parseVoice, barLengths, buildSteps } from '../src/music/score';
import { SONG_SOURCES, SONGS, variants, leftHand } from '../src/music/songs';

describe('parseVoice', () => {
  it('parses notes, durations, chords and rests', () => {
    const ev = parseVoice('C4 E4:1.5 | r:0.5 C3+G3:2', 'L');
    expect(ev).toEqual([
      { midi: 60, start: 0, dur: 1, hand: 'L' },
      { midi: 64, start: 1, dur: 1.5, hand: 'L' },
      { midi: 48, start: 3, dur: 2, hand: 'L' },
      { midi: 55, start: 3, dur: 2, hand: 'L' },
    ]);
  });
  it('rejects bad tokens', () => {
    expect(() => parseVoice('C4:0', 'R')).toThrow();
    expect(() => parseVoice('X4', 'R')).toThrow();
  });
});

describe('buildSteps', () => {
  const ev = [...parseVoice('C4 D4 E4', 'R'), ...parseVoice('C3:2 G3', 'L')];
  it('merges hands by start time', () => {
    const s = buildSteps(ev, new Set(['L', 'R']));
    expect(s.map((x) => [x.start, x.events.map((e) => e.midi)])).toEqual([
      [0, [48, 60]], [1, [62]], [2, [55, 64]],
    ]);
  });
  it('filters by hand', () => {
    expect(buildSteps(ev, new Set(['L'])).map((x) => x.start)).toEqual([0, 2]);
    expect(buildSteps(ev, new Set(['R'])).length).toBe(3);
  });
  it('dedupes the same key in both hands', () => {
    const s = buildSteps([...parseVoice('C4', 'R'), ...parseVoice('C4', 'L')], new Set(['L', 'R']));
    expect(s[0].events.length).toBe(1);
  });
});

describe('songs', () => {
  for (const v of variants()) {
    it(`${v.id}: bars add up and hands line up`, () => {
      const rh = barLengths(v.src.rh);
      const lh = barLengths(v.lh);
      expect(lh).toEqual(rh);
      // Inner bars are full; first (pickup) and last may be short.
      rh.slice(1, -1).forEach((b, i) => expect(b, `bar ${i + 2}`).toBe(v.src.beatsPerBar));
      expect(rh[0]).toBeLessThanOrEqual(v.src.beatsPerBar);
      expect(rh[rh.length - 1]).toBeLessThanOrEqual(v.src.beatsPerBar);
    });
  }
  it('ids unique and notes inside the detector range (B1..C7); left hand below the melody\'s range', () => {
    expect(new Set(SONGS.map((s) => s.id)).size).toBe(SONGS.length);
    for (const s of SONGS) {
      expect(s.events.some((e) => e.hand === 'L'), s.id).toBe(true);
      expect(s.events.some((e) => e.hand === 'R'), s.id).toBe(true);
      for (const e of s.events) {
        expect(e.midi).toBeGreaterThanOrEqual(35);
        expect(e.midi).toBeLessThanOrEqual(96);
      }
      // Generated left hands stay below C4 (written-out ones may reach it, e.g. the C scale).
      if (s.level !== 'easy' && s.source !== 'c-scale') for (const e of s.events) if (e.hand === 'L') expect(e.midi, s.id).toBeLessThan(60);
    }
  });
  it('every song has an Easy level, whose id is the song\'s own (saved settings and old songs keep working)', () => {
    for (const src of SONG_SOURCES) expect(SONGS.find((s) => s.id === src.id)?.level, src.id).toBe('easy');
  });
});

describe('left hands from chords', () => {
  it('Beginner: one held root per bar; Easy: the root of each chord', () => {
    expect(leftHand('C | F C', [4, 4], 'beginner', false)).toBe('C3:4 | F2:4');
    expect(leftHand('C | F C', [4, 4], 'easy', false)).toBe('C3:4 | F2:2 C3:2');
  });
  it('Intermediate: Alberti bass in eighth notes, oom-pah-pah in 3/4', () => {
    expect(leftHand('G7', [2], 'intermediate', false)).toBe('G2:0.5 D3:0.5 B2:0.5 D3:0.5');
    expect(leftHand('Am', [3], 'intermediate', false)).toBe('A2:1 C3+E3:1 C3+E3:1');
  });
  it('rests, pickups and given chord lengths', () => {
    expect(leftHand('r | C:2 G:1', [1, 3], 'easy', false)).toBe('r:1 | C3:2 G2:1');
  });
  it('rejects a chord bar count that does not match the melody', () => {
    expect(() => leftHand('C | G', [4], 'easy', false)).toThrow();
  });
});
