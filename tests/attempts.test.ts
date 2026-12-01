import { describe, it, expect, beforeEach } from 'vitest';
import { keepPlay, playsOf, beatAt, playedNotes, playSummary, MAX_PER_SONG, NOTE_DEFAULT_S, type Play } from '../src/attempts';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
});

const play = (id: string, songId = 'twinkle', over: Partial<Play> = {}): Play => ({
  id, songId, at: '2026-12-01T10:42:00.000Z', hands: 'LR', speed: 1, duration: 10, finished: true,
  steps: 42, reached: 42, mistakes: 0, missed: 0, timing: { early: 0, ontime: 42, late: 0 }, events: [], beats: [], ...over,
});

describe('kept plays', () => {
  it('newest first, at most MAX_PER_SONG per song', () => {
    for (let i = 1; i <= MAX_PER_SONG + 2; i++) keepPlay(play(`p${i}`));
    const list = playsOf('twinkle');
    expect(list.map((p) => p.id)).toEqual(['p7', 'p6', 'p5', 'p4', 'p3']);
  });
  it('each song keeps its own', () => {
    keepPlay(play('a', 'twinkle'));
    keepPlay(play('b', 'mary'));
    expect(playsOf('twinkle').map((p) => p.id)).toEqual(['a']);
    expect(playsOf('mary').map((p) => p.id)).toEqual(['b']);
    expect(playsOf('ode')).toEqual([]);
  });
  it('broken storage: no plays', () => {
    store.set('piano-trainer.plays.v1', '{');
    expect(playsOf('twinkle')).toEqual([]);
  });
});

describe('beatAt', () => {
  const beats: [number, number][] = [[0, -4], [1, -2], [3, 2]];
  it('interpolates between samples', () => {
    expect(beatAt(beats, 0.5)).toBeCloseTo(-3);
    expect(beatAt(beats, 2)).toBeCloseTo(0);
  });
  it('holds before the first and after the last', () => {
    expect(beatAt(beats, -1)).toBe(-4);
    expect(beatAt(beats, 9)).toBe(2);
    expect(beatAt([], 1)).toBe(0);
  });
});

describe('playedNotes', () => {
  it('pairs key downs with ups; a struck-again key ends the earlier note', () => {
    const p = play('x', 'twinkle', { duration: 5, events: [
      { t: 1, type: 'on', midi: 60, source: 'keys', result: 'right' },
      { t: 1.5, type: 'off', midi: 60 },
      { t: 2, type: 'on', midi: 62, source: 'keys' },
      { t: 2.5, type: 'on', midi: 62, source: 'keys' },
      { t: 3, type: 'off', midi: 62 },
    ] });
    expect(playedNotes(p)).toEqual([
      { midi: 60, start: 1, duration: 0.5 },
      { midi: 62, start: 2, duration: 0.5 },
      { midi: 62, start: 2.5, duration: 0.5 },
    ]);
  });
  it('heard notes (no ends) and keys still down at the end get a length', () => {
    const p = play('x', 'twinkle', { duration: 4, events: [
      { t: 1, type: 'on', midi: 60, source: 'mic' },
      { t: 3, type: 'on', midi: 64, source: 'keys' },
    ] });
    expect(playedNotes(p)).toEqual([
      { midi: 60, start: 1, duration: NOTE_DEFAULT_S },
      { midi: 64, start: 3, duration: 1 },
    ]);
  });
});

describe('playSummary', () => {
  it('reached, mistakes, missed, stopped', () => {
    const s = playSummary(play('x', 'twinkle', { reached: 12, mistakes: 1, missed: 2, finished: false }));
    expect(s).toMatch(/· 12 \/ 42 · 1 mistake · 2 missed · stopped$/);
    expect(playSummary(play('y'))).toMatch(/· 42 \/ 42 · no mistakes$/);
  });
});
