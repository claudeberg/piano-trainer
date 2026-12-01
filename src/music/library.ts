import data from './library.json';
import type { Song } from './songs';

/**
 * Complete piano pieces from the Mutopia Project's scores, built by
 * scripts/library/build.py (see pieces.json there for sources, licences and
 * the difficulty levels' sources). Times are in beats of the time
 * signature's denominator; the tempo is the score's.
 */
export interface LibraryPiece extends Song {
  by: string;
  /** Catalogue number or collection, e.g. "Op. 68 No. 10". */
  work: string;
  /** Classical, Ragtime or March. */
  style: string;
  /** G. Henle Verlag's level of difficulty, 1 (easy) .. 9 (difficult); null where Henle has not graded it. */
  level: number | null;
}

interface RawPiece {
  id: string; title: string; by: string; work: string; style: string; level: number | null;
  beatsPerBar: number; bpm: number; pickup: number;
  notes: [number, number, number, string][];
}

function toSong(p: RawPiece): LibraryPiece {
  const events = p.notes.map(([midi, start, dur, hand]) => ({ midi, start, dur, hand: hand as 'L' | 'R' }));
  const end = events.reduce((m, e) => Math.max(m, e.start + e.dur), 0);
  // Bar lines: after the pickup, every beatsPerBar beats.
  const barStarts = [0];
  for (let t = p.pickup > 0 ? p.pickup : p.beatsPerBar; t < end - 1e-6; t += p.beatsPerBar) barStarts.push(t);
  return { id: p.id, title: p.title, by: p.by, work: p.work, style: p.style, level: p.level, events, barStarts, beatsPerBar: p.beatsPerBar, bpm: p.bpm };
}

// JSON arrays are typed as (string | number)[]; tests/library.test.ts checks the shape.
export const LIBRARY: LibraryPiece[] = (data.pieces as unknown as RawPiece[]).map(toSong);
