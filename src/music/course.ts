import { songFromSource, type Song, type SongSource } from './songs';
import type { HandChoice } from '../settings';
import type { Play } from '../attempts';

/**
 * Learn to play: a course for people who have never played (children from
 * about 7). Each lesson adds one thing, in the order beginner piano methods
 * usually take (middle C, three fingers, five fingers, the left hand, hands
 * in turn, hands together, then moving the hand); the order is ours, not
 * taken from a particular method. Every lesson has short exercises written
 * here, and the songs that need nothing a later lesson teaches, placed by
 * their notes (placeMelody).
 */

/** What to play: a song, with the hands to play it with. */
export interface CourseItem { id: string; hands: HandChoice }

export interface Lesson {
  id: string;
  title: string;
  /** Where to put the hand, and what is new. */
  how: string;
  items: CourseItem[];
}

const ex = (id: string, title: string, bpm: number, rh: string, lh = ''): SongSource => ({ id: `learn-${id}`, title, beatsPerBar: 4, bpm, rh, lh });

/**
 * The exercises (and Hot Cross Buns, a traditional tune), in C, 4/4. Written
 * for the course: rests fill the bars where a hand waits.
 */
export const COURSE_SOURCES: SongSource[] = [
  ex('c-quarters', 'Middle C', 80, 'C4 C4 C4 C4 | C4:2 C4:2 | C4 C4 C4:2 | C4:4'),
  ex('c-long-short', 'Long and short', 80, 'C4:2 C4 C4 | C4:4 | C4 C4 C4:2 | C4:4'),
  ex('cde-walk', 'Up and down', 84, 'C4 D4 E4:2 | E4 D4 C4:2 | C4 D4 E4 D4 | C4:4'),
  ex('cde-skip', 'Skip a key', 84, 'C4 E4 C4 E4 | D4 D4 D4:2 | E4 D4 C4 E4 | C4:4'),
  ex('hot-cross-buns', 'Hot Cross Buns', 100, 'E4 D4 C4:2 | E4 D4 C4:2 | C4:0.5 C4:0.5 C4:0.5 C4:0.5 D4:0.5 D4:0.5 D4:0.5 D4:0.5 | E4 D4 C4:2'),
  ex('five-walk', 'Five-finger walk', 88, 'C4 D4 E4 F4 | G4:4 | G4 F4 E4 D4 | C4:4'),
  ex('five-skips', 'Skipping', 88, 'C4 E4 G4:2 | G4 E4 C4:2 | D4 F4 E4 D4 | C4:4'),
  ex('left-walk', 'Left-hand walk', 84, '', 'C3 D3 E3 F3 | G3:4 | G3 F3 E3 D3 | C3:4'),
  ex('left-buns', 'Hot Cross Buns, left hand', 90, '', 'E3 D3 C3:2 | E3 D3 C3:2 | C3:0.5 C3:0.5 C3:0.5 C3:0.5 D3:0.5 D3:0.5 D3:0.5 D3:0.5 | E3 D3 C3:2'),
  ex('left-skips', 'Left-hand skipping', 84, '', 'C3 E3 G3:2 | G3 E3 C3:2 | D3 F3 E3 D3 | C3:4'),
  ex('echo', 'Echo', 84, 'C4 D4 E4:2 | r:4 | E4 D4 C4:2 | r:4', 'r:4 | C3 D3 E3:2 | r:4 | E3 D3 C3:2'),
  ex('answer', 'Question and answer', 84, 'C4 E4 G4:2 | r:4 | G4 F4 E4 D4 | r:4', 'r:4 | G3 E3 C3:2 | r:4 | C3:4'),
  ex('held-c', 'Left hand holds C', 80, 'C4 D4 E4 F4 | G4 F4 E4 D4 | C4 E4 G4:2 | C4:4', 'C3:4 | C3:4 | C3:4 | C3:4'),
  // Both hands from the thumbs out: the same fingers in both hands.
  ex('mirror', 'Mirror', 72, 'C4 D4 E4 F4 | G4:4 | G4 F4 E4 D4 | C4:4', 'G3 F3 E3 D3 | C3:4 | C3 D3 E3 F3 | G3:4'),
  ex('parallel', 'Side by side', 72, 'C4 D4 E4 F4 | G4:4 | G4 F4 E4 D4 | C4:4', 'C3 D3 E3 F3 | G3:4 | G3 F3 E3 D3 | C3:4'),
];

export const COURSE_SONGS: Song[] = COURSE_SOURCES.map(songFromSource);

/** Lesson ids, in course order. */
type LessonId = 'middle-c' | 'cde' | 'five' | 'left' | 'turns' | 'together' | 'more' | 'long' | 'pieces';

const LESSONS: Omit<Lesson, 'items'>[] = [
  { id: 'middle-c', title: 'Middle C', how: 'Find middle C: the white key just left of the two black keys in the middle. Play it with your right thumb. Some notes are long: keep the key down.' },
  { id: 'cde', title: 'Three keys: C D E', how: 'Right thumb on C, the next finger on D, the middle finger on E. Each finger stays over its key.' },
  { id: 'five', title: 'Five fingers: C to G', how: 'One finger per key, from the thumb on C to the little finger on G. The hand stays put.' },
  { id: 'left', title: 'The left hand', how: 'Left little finger on the C below middle C, the thumb on G. Your left hand plays the lower notes.' },
  { id: 'turns', title: 'Hands take turns', how: 'One hand plays, then the other answers. Keep both hands on their keys.' },
  { id: 'together', title: 'Both hands together', how: 'Start slowly (Speed). The left hand plays few, long notes; listen for both hands at once.' },
  { id: 'more', title: 'Songs with more keys', how: 'These songs go past five keys: the hand moves, or a finger reaches. Easiest first; then some with both hands.' },
  { id: 'long', title: 'Longer tunes', how: 'Folk and fiddle tunes, all one hand. Learn them a part at a time: drag the notes to start where you like.' },
  { id: 'pieces', title: 'First pieces', how: 'Real piano pieces with both hands: G. Henle Verlag’s level 1, the easiest they grade. More under Pieces by level.' },
];

/** White keys from middle C to G above it (MIDI). */
const C_POSITION = new Set([60, 62, 64, 65, 67]);
const CDE = new Set([60, 62, 64]);
/** Black keys by pitch class. */
const BLACK = new Set([1, 3, 6, 8, 10]);
/** A melody with more notes than this is a longer tune (the folk tunes have 180 or more; the children's songs 110 or fewer). */
export const LONG_TUNE_NOTES = 120;

/**
 * The lesson a one-hand melody belongs in, by its notes: only C D E; only
 * the five keys C to G; more keys; more than LONG_TUNE_NOTES notes. Null:
 * it has black keys (no lesson teaches them yet).
 */
export function placeMelody(midis: readonly number[]): LessonId | null {
  if (!midis.length || midis.some((m) => BLACK.has(m % 12))) return null;
  if (midis.every((m) => CDE.has(m))) return 'cde';
  if (midis.every((m) => C_POSITION.has(m))) return 'five';
  return midis.length > LONG_TUNE_NOTES ? 'long' : 'more';
}

/**
 * The course: the exercises, then the songs placed by placeMelody (right
 * hand; songs with a left-hand part come again with both hands, see together),
 * then the first pieces. Within a lesson, songs go easiest first (byNotes).
 */
export function buildCourse(songs: readonly Song[], firstPieces: readonly Song[]): Lesson[] {
  const items = new Map<LessonId, CourseItem[]>(LESSONS.map((l) => [l.id as LessonId, []]));
  const add = (l: LessonId, id: string, hands: HandChoice) => items.get(l)!.push({ id, hands });
  const placed = COURSE_SONGS.map((s): [LessonId, Song] => [exerciseLesson(s.id), s]);
  for (const [l, s] of placed) add(l, s.id, handsOf(s));
  /** Easiest first: the fewest keys from lowest to highest (the hand moves least), then the fewest notes. */
  const span = (x: Song) => { const m = x.events.filter((e) => e.hand === 'R').map((e) => e.midi); return Math.max(...m) - Math.min(...m); };
  const byNotes = (list: Song[]) => [...list].sort((a, b) => span(a) - span(b) || a.events.length - b.events.length);
  const melodies: [LessonId, Song][] = [];
  /** Songs with an accompaniment, by the lesson their right hand is in: with five keys or fewer, under Both hands together; else at the end of Songs with more keys. */
  const together: Song[] = [], moreTogether: Song[] = [];
  for (const s of songs) {
    const right = s.events.filter((e) => e.hand === 'R').map((e) => e.midi);
    const l = placeMelody(right);
    if (!l) continue;
    melodies.push([l, s]);
    const left = s.events.filter((e) => e.hand === 'L').map((e) => e.midi);
    if (left.length && !left.some((m) => BLACK.has(m % 12))) (l === 'cde' || l === 'five' ? together : moreTogether).push(s);
  }
  for (const l of ['cde', 'five', 'more', 'long'] as const) for (const s of byNotes(melodies.filter(([x]) => x === l).map(([, s]) => s))) add(l, s.id, 'R');
  for (const s of byNotes(together)) add('together', s.id, 'LR');
  for (const s of byNotes(moreTogether)) add('more', s.id, 'LR');
  for (const s of byNotes([...firstPieces])) add('pieces', s.id, 'LR');
  return LESSONS.map((l) => ({ ...l, items: items.get(l.id as LessonId)! })).filter((l) => l.items.length);
}

function handsOf(s: Song): HandChoice {
  const r = s.events.some((e) => e.hand === 'R'), l = s.events.some((e) => e.hand === 'L');
  return r && l ? 'LR' : l ? 'L' : 'R';
}

/** The lesson of an exercise: by the keys and hands it uses. */
function exerciseLesson(id: string): LessonId {
  const s = COURSE_SONGS.find((x) => x.id === id)!;
  const hands = handsOf(s);
  if (hands === 'L') return 'left';
  if (hands === 'LR') return s.events.some((r) => r.hand === 'R' && s.events.some((l) => l.hand === 'L' && l.start === r.start)) ? 'together' : 'turns';
  const midis = s.events.map((e) => e.midi);
  if (midis.every((m) => m === 60)) return 'middle-c';
  return placeMelody(midis)!;
}

/** A play counts as played well with at most this share of its steps wrong or missed (and at least one allowed). */
export const LEARNED_ERROR_SHARE = 0.1;

/** Played well: some kept play went to the end, with the item's hands and few mistakes (at any speed). */
export function learned(plays: readonly Pick<Play, 'hands' | 'finished' | 'steps' | 'mistakes' | 'missed'>[], hands: HandChoice): boolean {
  return plays.some((p) => p.finished && p.hands === hands && p.mistakes + p.missed <= Math.max(1, Math.floor(p.steps * LEARNED_ERROR_SHARE)));
}
