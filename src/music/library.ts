import data from './library.json';
import type { Song } from './songs';
import type { NoteEvent } from './score';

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
  /** Exercises, Studies, Classical, Ragtime or March. */
  style: string;
  /** Written for children (Album for the Young, Scenes from Childhood, ...). */
  children: boolean;
  /** G. Henle Verlag's level of difficulty, 1 (easy) .. 9 (difficult); null where Henle has not graded it. */
  level: number | null;
}

/** A song as stored in library.json and songbook.json (built by scripts/library). */
export interface RawTune {
  id: string; title: string;
  beatsPerBar: number; bpm: number; pickup: number;
  /** MIDI ticks per counted beat. */
  ticksPerBeat: number;
  /** Per note: MIDI number, ticks since the previous note's start, length in ticks, hand (0 L, 1 R); flattened. */
  notes: number[];
}

interface RawPiece extends RawTune {
  by: string; work: string; style: string; children: boolean; level: number | null;
}

/** The song of a stored tune: its notes in beats, and bar lines after the pickup, every beatsPerBar beats. */
export function tuneSong(p: RawTune): Song {
  const events: NoteEvent[] = [];
  for (let i = 0, t = 0; i + 3 < p.notes.length; i += 4) {
    t += p.notes[i + 1];
    events.push({ midi: p.notes[i], start: t / p.ticksPerBeat, dur: p.notes[i + 2] / p.ticksPerBeat, hand: p.notes[i + 3] ? 'R' : 'L' });
  }
  const end = events.reduce((m, e) => Math.max(m, e.start + e.dur), 0);
  const barStarts = [0];
  for (let t = p.pickup > 0 ? p.pickup : p.beatsPerBar; t < end - 1e-6; t += p.beatsPerBar) barStarts.push(t);
  return { id: p.id, title: p.title, events, barStarts, beatsPerBar: p.beatsPerBar, bpm: p.bpm };
}

function toSong(p: RawPiece): LibraryPiece {
  return { ...tuneSong(p), by: p.by, work: p.work, style: p.style, children: p.children, level: p.level };
}

// The JSON is typed loosely (e.g. levelUrl null or string); tests/library.test.ts checks the shape.
export const LIBRARY: LibraryPiece[] = (data.pieces as unknown as RawPiece[]).map(toSong);
