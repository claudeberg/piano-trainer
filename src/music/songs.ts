import { parseVoice, barLengths, type NoteEvent } from './score';

/**
 * Arrangement levels. The right hand (melody) is the same at every level;
 * the left hand gets harder: Beginner holds one bass note per bar, Easy plays
 * the root of every chord, Intermediate broken chords (Alberti bass, or
 * "oom-pah-pah" in 3/4).
 */
export type Level = 'beginner' | 'easy' | 'intermediate';
export const LEVELS: readonly { id: Level; title: string }[] = [
  { id: 'beginner', title: 'Beginner' },
  { id: 'easy', title: 'Easy' },
  { id: 'intermediate', title: 'Intermediate' },
];

export interface SongSource {
  id: string;
  title: string;
  /** Composer, or "Traditional". */
  by: string;
  /** Beats per bar, for validation. */
  beatsPerBar: number;
  /** Rolling speed in beats per minute (learning tempo, not the composer's). Default DEFAULT_BPM. */
  bpm?: number;
  /** Right-hand voice in the format described in score.ts. */
  rh: string;
  /**
   * Chords, one bar per "|" as in rh: chord names (C, Dm, F#m, G7: the 7 is allowed, not played) or "r",
   * sharing the bar equally unless given lengths ("C:2 G:1"). The left hand
   * of each level not written out in `lh` is generated from them (leftHand).
   */
  chords?: string;
  /** Left hands written out by hand, per level (they win over generated ones). */
  lh?: Partial<Record<Level, string>>;
  /** Levels offered; default: those written out in `lh`, or all three when there are chords. */
  levels?: Level[];
  /** The bar is counted in eighth notes (6/8, 3/8): broken chords move in beats, not half beats. */
  eighths?: boolean;
}

export interface Song {
  id: string;
  /** Display title, with the level for built-in songs. */
  title: string;
  events: NoteEvent[];
  /** Beat at which each bar starts (for bar lines). */
  barStarts: number[];
  beatsPerBar: number;
  bpm: number;
  /** Built-in songs: the source song (library entry) and arrangement level. */
  source?: string;
  level?: Level;
}

/** Learning tempo for songs that don't set one: quarter note = 80. */
export const DEFAULT_BPM = 80;

// ---- left hands from chords ----

const PITCH_CLASS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Lowest bass root (E2): roots fall in E2..D#3, so broken chords stay below C4, clear of the melody. */
const BASS_FLOOR = 40;
const noteName = (midi: number) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

interface Chord { root: number; third: number; fifth: number }

function parseChord(name: string): Chord {
  const m = /^([A-G])([#b]?)(m?)(7?)$/.exec(name);
  if (!m) throw new Error(`Unknown chord "${name}"`);
  const pc = (PITCH_CLASS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? 11 : 0)) % 12;
  const root = BASS_FLOOR + ((pc - (BASS_FLOOR % 12) + 12) % 12);
  return { root, third: root + (m[3] ? 3 : 4), fifth: root + 7 };
}

/** One bar of chords: [chord or null for a rest, beats][]. */
function chordBar(src: string, beats: number): [Chord | null, number][] {
  const toks = src.split(/\s+/).filter(Boolean);
  const sized = toks.filter((t) => t.includes(':'));
  if (sized.length && sized.length !== toks.length) throw new Error(`Chord bar "${src}": give every chord a length, or none`);
  return toks.map((t) => {
    const [name, d] = t.split(':');
    return [name === 'r' ? null : parseChord(name), d === undefined ? beats / toks.length : Number(d)];
  });
}

/**
 * The left hand of a level from chords, bar by bar, with the melody's bar
 * lengths (pickup and last bars included). `eighths`: the bar is counted in
 * eighth notes (6/8, 3/8), so broken chords move in beats, not half beats.
 */
export function leftHand(chords: string, barBeats: readonly number[], level: Level, eighths: boolean): string {
  const bars = chords.split('|');
  if (bars.length !== barBeats.length) throw new Error(`${bars.length} chord bars for ${barBeats.length} melody bars`);
  const n = (midi: number, d: number) => `${noteName(midi)}:${+d.toFixed(4)}`;
  const rest = (d: number) => `r:${+d.toFixed(4)}`;
  return bars.map((bar, b) => {
    const parts = chordBar(bar, barBeats[b]);
    if (level === 'beginner') {
      // One held note: the bar's first chord's root for the whole bar.
      const first = parts.find(([c]) => c);
      return first ? n(first[0]!.root, barBeats[b]) : rest(barBeats[b]);
    }
    return parts.map(([c, d]) => {
      if (!c) return rest(d);
      if (level === 'easy') return n(c.root, d);
      const step = eighths ? 1 : 0.5;
      if (d % 3 === 0 && !eighths) {
        // waltz: oom-pah-pah (root, then third + fifth on the other beats)
        return [n(c.root, 1), ...Array.from({ length: d - 1 }, () => `${noteName(c.third)}+${n(c.fifth, 1)}`)].join(' ');
      }
      if (d < step * 2) return n(c.root, d);
      // Alberti bass: root, fifth, third, fifth...
      const cycle = [c.root, c.fifth, c.third, c.fifth];
      const count = Math.floor(d / step + 1e-9);
      const out = Array.from({ length: count }, (_, i) => n(cycle[i % 4], step));
      const left = d - count * step;
      return [...out, ...(left > 1e-9 ? [rest(left)] : [])].join(' ');
    }).join(' ');
  }).join(' | ');
}

// Melodies are public domain (traditional, or composers who died before
// 1950). Left hands are simple accompaniments generated from the chords
// (leftHand), kept below C4 so they don't collide with the melody on screen;
// the Easy left hands of the first seven songs and Beethoven's own for Für
// Elise are written out.
export const SONG_SOURCES: SongSource[] = [
  {
    id: 'c-scale',
    title: 'C major scale',
    by: 'Exercise',
    beatsPerBar: 4,
    rh: 'C4 D4 E4 F4 | G4 A4 B4 C5 | B4 A4 G4 F4 | E4 D4 C4:2',
    lh: {
      // hands in parallel, an octave apart
      easy: 'C3 D3 E3 F3 | G3 A3 B3 C4 | B3 A3 G3 F3 | E3 D3 C3:2',
      // contrary motion: the left hand goes down while the right goes up
      intermediate: 'C3 B2 A2 G2 | F2 E2 D2 C2 | D2 E2 F2 G2 | A2 B2 C3:2',
    },
  },
  {
    id: 'hot-cross-buns',
    title: 'Hot Cross Buns',
    by: 'Traditional',
    beatsPerBar: 4,
    rh: 'E4 D4 C4:2 | E4 D4 C4:2 | C4:0.5 C4:0.5 C4:0.5 C4:0.5 D4:0.5 D4:0.5 D4:0.5 D4:0.5 | E4 D4 C4:2',
    chords: 'C | C | C G | C',
  },
  {
    id: 'mary',
    title: 'Mary Had a Little Lamb',
    by: 'Traditional',
    beatsPerBar: 4,
    rh: 'E4 D4 C4 D4 | E4 E4 E4:2 | D4 D4 D4:2 | E4 G4 G4:2 | ' +
      'E4 D4 C4 D4 | E4 E4 E4 E4 | D4 D4 E4 D4 | C4:4',
    chords: 'C | C | G | C | C | C | G | C',
    lh: { easy: 'C3:4 | C3:4 | G2:4 | C3:4 | C3:4 | C3:4 | G2:4 | C3:4' },
  },
  {
    id: 'au-clair',
    title: 'Au clair de la lune',
    by: 'Traditional (French)',
    beatsPerBar: 4,
    rh: 'C4 C4 C4 D4 | E4:2 D4:2 | C4 E4 D4 D4 | C4:4 | ' +
      'C4 C4 C4 D4 | E4:2 D4:2 | C4 E4 D4 D4 | C4:4 | ' +
      'D4 D4 D4 D4 | A3:2 A3:2 | D4 C4 B3 A3 | G3:4 | ' +
      'C4 C4 C4 D4 | E4:2 D4:2 | C4 E4 D4 D4 | C4:4',
    chords: 'C | C G | C G | C | C | C G | C G | C | G | Dm | G | G | C | C G | C G | C',
  },
  {
    id: 'twinkle',
    title: 'Twinkle Twinkle Little Star',
    by: 'Traditional',
    beatsPerBar: 4,
    rh: 'C4 C4 G4 G4 | A4 A4 G4:2 | F4 F4 E4 E4 | D4 D4 C4:2 | ' +
      'G4 G4 F4 F4 | E4 E4 D4:2 | G4 G4 F4 F4 | E4 E4 D4:2 | ' +
      'C4 C4 G4 G4 | A4 A4 G4:2 | F4 F4 E4 E4 | D4 D4 C4:2',
    chords: 'C | F C | F C | G C | C F | C G | C F | C G | C | F C | F C | G C',
    lh: {
      easy: 'C3:4 | F3:2 C3:2 | F3:2 C3:2 | G2:2 C3:2 | ' +
        'C3:2 F3:2 | C3:2 G2:2 | C3:2 F3:2 | C3:2 G2:2 | ' +
        'C3:4 | F3:2 C3:2 | F3:2 C3:2 | G2:2 C3:2',
    },
  },
  {
    id: 'frere-jacques',
    title: 'Frère Jacques',
    by: 'Traditional',
    beatsPerBar: 4,
    rh: 'C4 D4 E4 C4 | C4 D4 E4 C4 | E4 F4 G4:2 | E4 F4 G4:2 | ' +
      'G4:0.5 A4:0.5 G4:0.5 F4:0.5 E4 C4 | G4:0.5 A4:0.5 G4:0.5 F4:0.5 E4 C4 | ' +
      'C4 G3 C4:2 | C4 G3 C4:2',
    chords: 'C | C | C | C | C | C | C G | C',
    lh: { easy: 'C3:4 | C3:4 | C3:4 | C3:4 | C3:4 | C3:4 | C3:2 G2:2 | C3:4' },
  },
  {
    id: 'london-bridge',
    title: 'London Bridge',
    by: 'Traditional',
    beatsPerBar: 4,
    rh: 'G4:1.5 A4:0.5 G4 F4 | E4 F4 G4:2 | D4 E4 F4:2 | E4 F4 G4:2 | ' +
      'G4:1.5 A4:0.5 G4 F4 | E4 F4 G4:2 | D4:2 G4:2 | E4 C4:3',
    chords: 'C | C | G | C | C | C | G | C',
  },
  {
    id: 'row-your-boat',
    title: 'Row, Row, Row Your Boat',
    by: 'Traditional',
    beatsPerBar: 6,
    eighths: true,
    bpm: 140, // eighth = 140
    rh: 'C4:3 C4:3 | C4:2 D4:1 E4:3 | E4:2 D4:1 E4:2 F4:1 | G4:6 | ' +
      'C5 C5 C5 G4 G4 G4 | E4 E4 E4 C4 C4 C4 | G4:2 F4:1 E4:2 D4:1 | C4:6',
    chords: 'C | C | C | C | C | C | G | C',
  },
  {
    id: 'ode-to-joy',
    title: 'Ode to Joy',
    by: 'Beethoven',
    beatsPerBar: 4,
    rh: 'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4:1.5 D4:0.5 D4:2 | ' +
      'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4:1.5 C4:0.5 C4:2 | ' +
      'D4 D4 E4 C4 | D4 E4:0.5 F4:0.5 E4 C4 | D4 E4:0.5 F4:0.5 E4 D4 | C4 D4 G3:2 | ' +
      'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4:1.5 C4:0.5 C4:2',
    chords: 'C | G | C | G | C | G | C | G C | G | G C | G C | C G | C | G | C | G C',
    lh: {
      easy: 'C3:4 | G2:4 | C3:4 | G2:4 | ' +
        'C3:4 | G2:4 | C3:4 | G2:2 C3:2 | ' +
        'G2:4 | G2:2 C3:2 | G2:2 C3:2 | C3:2 G2:2 | ' +
        'C3:4 | G2:4 | C3:4 | G2:2 C3:2',
    },
  },
  {
    id: 'yankee-doodle',
    title: 'Yankee Doodle',
    by: 'Traditional',
    beatsPerBar: 4,
    rh: 'C4 C4 D4 E4 | C4 E4 D4 G3 | C4 C4 D4 E4 | C4:2 B3:2 | ' +
      'C4 C4 D4 E4 | F4 E4 D4 C4 | B3 G3 A3 B3 | C4:2 C4:2',
    chords: 'C | C G | C | C G | C | F | G | C',
  },
  {
    id: 'old-macdonald',
    title: 'Old MacDonald Had a Farm',
    by: 'Traditional',
    beatsPerBar: 4,
    rh: 'C5 C5 C5 G4 | A4 A4 G4:2 | E5 E5 D5 D5 | C5:3 G4 | ' +
      'C5 C5 C5 G4 | A4 A4 G4:2 | E5 E5 D5 D5 | C5:4',
    chords: 'C | F C | C G | C | C | F C | C G | C',
  },
  {
    id: 'jingle-bells',
    title: 'Jingle Bells (chorus)',
    by: 'James Lord Pierpont',
    beatsPerBar: 4,
    rh: 'E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:0.5 | E4:4 | ' +
      'F4 F4 F4:1.5 F4:0.5 | F4 E4 E4 E4:0.5 E4:0.5 | E4 D4 D4 E4 | D4:2 G4:2 | ' +
      'E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:0.5 | E4:4 | ' +
      'F4 F4 F4 F4 | F4 E4 E4 E4:0.5 E4:0.5 | G4 G4 F4 D4 | C4:4',
    chords: 'C | C | C | C | F | C | G | G | C | C | C | C | F | C | G | C',
    lh: {
      easy: 'C3:4 | C3:4 | C3:4 | C3:4 | F3:4 | C3:4 | G2:4 | G2:4 | ' +
        'C3:4 | C3:4 | C3:4 | C3:4 | F3:4 | C3:4 | G2:4 | C3:4',
    },
  },
  {
    id: 'happy-birthday',
    title: 'Happy Birthday',
    by: 'Mildred & Patty Hill',
    beatsPerBar: 3,
    // first bar: the 1-beat pickup
    rh: 'G4:0.75 G4:0.25 | A4 G4 C5 | B4:2 G4:0.75 G4:0.25 | A4 G4 D5 | C5:2 G4:0.75 G4:0.25 | ' +
      'G5 E5 C5 | B4 A4 F5:0.75 F5:0.25 | E5 C5 D5 | C5:3',
    chords: 'r | C | G | G | C | C | F | C:2 G:1 | C',
  },
  {
    id: 'minuet-g',
    title: 'Minuet in G',
    by: 'Christian Petzold',
    beatsPerBar: 3,
    bpm: 72,
    rh: 'D5 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5 G4 G4 | E5 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5 G4 G4 | ' +
      'C5 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4 C5:0.5 B4:0.5 A4:0.5 G4:0.5 | F#4 G4:0.5 A4:0.5 B4:0.5 G4:0.5 | A4:3 | ' +
      'D5 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5 G4 G4 | E5 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5 G4 G4 | ' +
      'C5 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4 C5:0.5 B4:0.5 A4:0.5 G4:0.5 | A4 B4:0.5 A4:0.5 G4:0.5 F#4:0.5 | G4:3',
    chords: 'G | G | C | G | C | G | D | D | G | G | C | G | C | G | D | G',
  },
  {
    id: 'fur-elise',
    title: 'Für Elise (opening)',
    by: 'Beethoven',
    // 3/8 time counted in eighth notes; first bar is the 1-beat pickup,
    // last bar is shortened to the final A.
    beatsPerBar: 3,
    eighths: true,
    bpm: 90, // eighth = 90: about half the usual concert tempo, for learning
    rh: 'E5:0.5 D#5:0.5 | E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 | ' +
      'A4 r:0.5 C4:0.5 E4:0.5 A4:0.5 | B4 r:0.5 E4:0.5 G#4:0.5 B4:0.5 | ' +
      'C5 r:0.5 E4:0.5 E5:0.5 D#5:0.5 | E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 | ' +
      'A4 r:0.5 C4:0.5 E4:0.5 A4:0.5 | B4 r:0.5 E4:0.5 C5:0.5 B4:0.5 | A4:1.5',
    chords: 'r | r | Am | E | Am | r | Am | E | Am',
    // Beethoven's left hand is the Easy level; a generated "Intermediate" would be simpler than it.
    levels: ['beginner', 'easy'],
    lh: {
      // Beethoven's own left hand
      easy: 'r:1 | r:3 | ' +
        'A2:0.5 E3:0.5 A3:0.5 r:1.5 | E2:0.5 E3:0.5 G#3:0.5 r:1.5 | ' +
        'A2:0.5 E3:0.5 A3:0.5 r:1.5 | r:3 | ' +
        'A2:0.5 E3:0.5 A3:0.5 r:1.5 | E2:0.5 E3:0.5 G#3:0.5 r:1.5 | A2:0.5 E3:0.5 A3:0.5',
    },
  },
];

function levelsOf(src: SongSource): Level[] {
  return src.levels ?? LEVELS.map((l) => l.id).filter((l) => src.lh?.[l] !== undefined || src.chords !== undefined);
}

/** Id of a song at a level: the Easy level keeps the song's own id (saved settings, tests). */
export const variantId = (source: string, level: Level) => (level === 'easy' ? source : `${source}-${level}`);

/** Every level of every source, with its left hand (written out, or generated from the chords). */
export function variants(): { src: SongSource; level: Level; id: string; lh: string }[] {
  return SONG_SOURCES.flatMap((src) => {
    const bars = barLengths(src.rh);
    const all = levelsOf(src).map((level) => ({
      src, level, id: variantId(src.id, level),
      lh: src.lh?.[level] ?? leftHand(src.chords!, bars, level, src.eighths ?? false),
    }));
    // With one chord per bar, Beginner plays what Easy plays (octaves aside): then only Easy is offered.
    const shape = (lh: string) => lh.replace(/([A-G]#?)\d/g, '$1').replace(/\s+/g, ' ');
    const same = (a: string, b: string) => shape(a) === shape(b);
    return all.filter((v) => !(v.level === 'beginner' && all.some((w) => w !== v && same(w.lh, v.lh))));
  });
}

const levelTitle = (l: Level) => LEVELS.find((x) => x.id === l)!.title;

export const SONGS: Song[] = variants().map(({ src, level, id, lh }) => {
  const lengths = barLengths(src.rh);
  const barStarts: number[] = [];
  lengths.reduce((t, len) => (barStarts.push(t), t + len), 0);
  return {
    id,
    title: `${src.title} · ${levelTitle(level)}`,
    events: [...parseVoice(src.rh, 'R'), ...parseVoice(lh, 'L')],
    barStarts,
    beatsPerBar: src.beatsPerBar,
    bpm: src.bpm ?? DEFAULT_BPM,
    source: src.id,
    level,
  };
});

/**
 * Free play: no notes to follow. Shown first in the song list and the
 * default; what is played rises up the screen (ui/risingNotes.ts).
 */
export const FREE_PLAY: Song = { id: 'free', title: 'Free play', events: [], barStarts: [], beatsPerBar: 4, bpm: DEFAULT_BPM };
