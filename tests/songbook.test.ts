import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SONGBOOK } from '../src/music/songbook';
import { LIBRARY } from '../src/music/library';
import { SONGS } from '../src/music/songs';

const spec = JSON.parse(readFileSync(new URL('../scripts/library/songs.json', import.meta.url), 'utf8')) as { songs: { id: string; bpm: number; category: string }[] };

describe('songbook (melodies built from the music21 corpus by scripts/library/build_songs.py)', () => {
  it('holds exactly the songs listed in songs.json, with their tempo and category', () => {
    expect(SONGBOOK.map((s) => [s.id, s.bpm, s.category])).toEqual(spec.songs.map((s) => [s.id, s.bpm, s.category]));
  });
  it('ids are unique among all songs and pieces', () => {
    const ids = [...SONGBOOK, ...LIBRARY, ...SONGS].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('every song is a melody: right hand, one note at a time, in the piano range', () => {
    for (const s of SONGBOOK) {
      expect(s.events.length, s.id).toBeGreaterThan(0);
      for (const e of s.events) {
        expect(e.hand, s.id).toBe('R');
        expect(e.midi, s.id).toBeGreaterThanOrEqual(21);
        expect(e.midi, s.id).toBeLessThanOrEqual(108);
        expect(e.dur, s.id).toBeGreaterThan(0);
      }
      for (let i = 1; i < s.events.length; i++) expect(s.events[i].start, s.id).toBeGreaterThan(s.events[i - 1].start);
    }
  });
});
