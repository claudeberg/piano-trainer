import { describe, it, expect } from 'vitest';
import { parseVoice, barLengths, buildSteps } from '../src/music/score';
import { SONG_SOURCES, SONGS } from '../src/music/songs';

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
  for (const src of SONG_SOURCES) {
    it(`${src.id}: bars add up and hands line up`, () => {
      const rh = barLengths(src.rh);
      const lh = barLengths(src.lh);
      expect(lh).toEqual(rh);
      // Inner bars are full; first (pickup) and last may be short.
      rh.slice(1, -1).forEach((b, i) => expect(b, `bar ${i + 2}`).toBe(src.beatsPerBar));
      expect(rh[0]).toBeLessThanOrEqual(src.beatsPerBar);
      expect(rh[rh.length - 1]).toBeLessThanOrEqual(src.beatsPerBar);
    });
  }
  it('ids unique and notes inside the detector range (B1..C7)', () => {
    expect(new Set(SONGS.map((s) => s.id)).size).toBe(SONGS.length);
    for (const s of SONGS) {
      expect(s.events.some((e) => e.hand === 'L')).toBe(true);
      expect(s.events.some((e) => e.hand === 'R')).toBe(true);
      for (const e of s.events) {
        expect(e.midi).toBeGreaterThanOrEqual(35);
        expect(e.midi).toBeLessThanOrEqual(96);
      }
    }
  });
});
