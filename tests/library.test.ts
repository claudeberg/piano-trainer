import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import data from '../src/music/library.json';
import { LIBRARY } from '../src/music/library';
import { SONGS } from '../src/music/songs';

const spec = JSON.parse(readFileSync(new URL('../scripts/library/pieces.json', import.meta.url), 'utf8')) as { pieces: { id: string; level?: number }[] };

describe('piece library (built from Mutopia by scripts/library/build.py)', () => {
  it('holds exactly the pieces listed in pieces.json, with their levels', () => {
    expect(LIBRARY.map((p) => [p.id, p.level])).toEqual(spec.pieces.map((p) => [p.id, p.level ?? null]));
  });
  it('ids are unique and do not clash with the songs', () => {
    const ids = [...LIBRARY.map((p) => p.id), ...SONGS.map((s) => s.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('every note is [midi 21..108, start >= 0, length > 0, hand]', () => {
    for (const p of data.pieces) {
      for (const n of p.notes) {
        expect(n.length, p.id).toBe(4);
        const [midi, start, dur, hand] = n as [number, number, number, string];
        expect(midi, p.id).toBeGreaterThanOrEqual(21);
        expect(midi, p.id).toBeLessThanOrEqual(108);
        expect(start, p.id).toBeGreaterThanOrEqual(0);
        expect(dur, p.id).toBeGreaterThan(0);
        expect(['L', 'R'], p.id).toContain(hand);
      }
    }
  });
  it('every piece has both hands, a tempo, a style, a Henle level 1..9 with its page or none, and a source with its licence', () => {
    for (const p of data.pieces) {
      const hands = new Set(p.notes.map((n) => n[3]));
      expect([...hands].sort(), p.id).toEqual(['L', 'R']);
      expect(p.bpm, p.id).toBeGreaterThan(0);
      expect(['Classical', 'Ragtime', 'March'], p.id).toContain(p.style);
      if (p.level === null) expect(p.levelUrl, p.id).toBeNull();
      else {
        expect(p.level, p.id).toBeGreaterThanOrEqual(1);
        expect(p.level, p.id).toBeLessThanOrEqual(9);
        expect(p.levelUrl, p.id).toMatch(/^https:\/\/www\.henle\.de\//);
      }
      expect(p.source.mutopia, p.id).toMatch(/^https:\/\/github\.com\/MutopiaProject\/MutopiaProject\/blob\/[0-9a-f]{40}\//);
      expect(p.source.license, p.id).toMatch(/Public Domain|Creative Commons Attribution-ShareAlike/);
    }
  });
  it('bar lines start at 0, follow the pickup, and are a bar apart', () => {
    for (const p of LIBRARY) {
      expect(p.barStarts[0]).toBe(0);
      for (let i = 2; i < p.barStarts.length; i++) expect(p.barStarts[i] - p.barStarts[i - 1], p.id).toBeCloseTo(p.beatsPerBar, 6);
    }
  });
});
