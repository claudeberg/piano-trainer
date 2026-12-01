import { describe, it, expect } from 'vitest';
import { buildCourse, placeMelody, learned, COURSE_SONGS, COURSE_SOURCES } from '../src/music/course';
import { barLengths } from '../src/music/score';
import { SONGS } from '../src/music/songs';
import { SONGBOOK } from '../src/music/songbook';
import { LIBRARY } from '../src/music/library';

const course = buildCourse([...SONGS, ...SONGBOOK], LIBRARY.filter((x) => x.level === 1 && x.style !== 'Exercises'));
const all = [...SONGS, ...SONGBOOK, ...COURSE_SONGS, ...LIBRARY];
const find = (id: string) => all.find((x) => x.id === id)!;

describe('Learn to play (course.ts)', () => {
  it('exercises have whole bars of 4 beats, both hands the same length', () => {
    for (const s of COURSE_SOURCES) {
      for (const v of [s.rh, s.lh].filter((x) => x.trim())) expect(barLengths(v), s.id).toEqual(barLengths(v).map(() => 4));
      if (s.rh.trim() && s.lh.trim()) expect(barLengths(s.lh).length, s.id).toBe(barLengths(s.rh).length);
    }
  });
  it('places melodies by their notes', () => {
    expect(placeMelody([60, 62, 64, 62, 60])).toBe('cde');
    expect(placeMelody([60, 67, 65])).toBe('five');
    expect(placeMelody([60, 69])).toBe('more');
    expect(placeMelody(Array(121).fill(69))).toBe('long');
    expect(placeMelody([60, 61])).toBeNull();
  });
  it('lessons come in order, every item exists and has notes for its hands', () => {
    expect(course.map((l) => l.id)).toEqual(['middle-c', 'cde', 'five', 'left', 'turns', 'together', 'more', 'long', 'pieces']);
    for (const l of course) for (const i of l.items) {
      const s = find(i.id);
      expect(s, i.id).toBeTruthy();
      for (const h of i.hands === 'LR' ? ['L', 'R'] : [i.hands]) expect(s.events.some((e) => e.hand === h), `${i.id} ${h}`).toBe(true);
    }
  });
  it('no song in a lesson before First pieces needs a black key or a key beyond what that lesson teaches', () => {
    const allowed: Record<string, (m: number) => boolean> = {
      'middle-c': (m) => m === 60,
      cde: (m) => [60, 62, 64].includes(m),
      five: (m) => [60, 62, 64, 65, 67].includes(m),
    };
    for (const l of course.filter((x) => x.id !== 'pieces')) for (const i of l.items) {
      const s = find(i.id);
      const played = s.events.filter((e) => i.hands.includes(e.hand));
      expect(played.every((e) => ![1, 3, 6, 8, 10].includes(e.midi % 12)), `${l.id} ${i.id}`).toBe(true);
      if (allowed[l.id]) expect(played.every((e) => allowed[l.id](e.midi)), `${l.id} ${i.id}`).toBe(true);
    }
  });
  it('the finger exercises for pianists are not in the course', () => {
    const ids = new Set(course.flatMap((l) => l.items.map((i) => i.id)));
    expect(LIBRARY.filter((x) => x.style === 'Exercises').some((x) => ids.has(x.id))).toBe(false);
  });
  it('a song counts as learned when played to the end with its hands and few mistakes', () => {
    const p = { hands: 'R' as const, finished: true, steps: 30, mistakes: 2, missed: 1 };
    expect(learned([p], 'R')).toBe(true);
    expect(learned([{ ...p, mistakes: 3 }], 'R')).toBe(false);
    expect(learned([{ ...p, finished: false }], 'R')).toBe(false);
    expect(learned([p], 'LR')).toBe(false);
    expect(learned([{ ...p, steps: 4, mistakes: 1, missed: 0 }], 'R')).toBe(true);
  });
});
