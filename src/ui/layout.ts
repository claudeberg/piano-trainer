import { isBlackKey } from '../music/notes';

/**
 * Key geometry shared by the keyboard and the falling-notes view, so a
 * falling note lines up exactly with its key. x and w are fractions of the
 * full width. Black key width 0.6 of a white key (real pianos: 13.7 mm vs
 * 23.5 mm), centred on the boundary between its two white neighbours.
 */
export const BLACK_W = 0.6;
export const BLACK_H = 0.62;

export interface KeyRect { midi: number; x: number; w: number; black: boolean }

export function keyLayout(low: number, high: number): KeyRect[] {
  let whites = 0;
  for (let m = low; m <= high; m++) if (!isBlackKey(m)) whites++;
  const ww = 1 / whites;
  const out: KeyRect[] = [];
  let wi = 0;
  for (let m = low; m <= high; m++) {
    if (isBlackKey(m)) out.push({ midi: m, x: wi * ww - (BLACK_W * ww) / 2, w: BLACK_W * ww, black: true });
    else { out.push({ midi: m, x: wi * ww, w: ww, black: false }); wi++; }
  }
  return out;
}

/** Keyboard range for a set of notes: whole octaves C..B, at least two octaves (C3..B4 if none). */
export function rangeFor(notes: readonly number[]): [number, number] {
  if (!notes.length) return [48, 71];
  const min = Math.min(...notes);
  const max = Math.max(...notes);
  const low = Math.floor(min / 12) * 12;
  let high = Math.floor(max / 12) * 12 + 11;
  if (high - low + 1 < 24) high = low + 23;
  return [low, high];
}

// ---- user-chosen keyboard range ----
/** 88-key piano: A0 (MIDI 21) to C8 (MIDI 108). */
export const PIANO_LOW = 21;
export const PIANO_HIGH = 108;
/**
 * Range endstops snap to octave boundaries: the low end to a C (or A0, the
 * bottom of the piano), the high end to a B (or C8, the top). Every range is
 * therefore whole octaves plus, at the extremes, the piano's partial octaves.
 */
export const LOW_STOPS: readonly number[] = [PIANO_LOW, ...Array.from({ length: 7 }, (_, i) => 24 + 12 * i)];   // A0, C1..C7
export const HIGH_STOPS: readonly number[] = [...Array.from({ length: 7 }, (_, i) => 35 + 12 * i), PIANO_HIGH]; // B1..B7, C8
/** Smallest range: one octave. */
export const MIN_SPAN = 12;

/** Left edge of `low`'s key and right edge of `high`'s key, as fractions of the full piano width. */
export function pianoEdges(low: number, high: number): [number, number] {
  const keys = keyLayout(PIANO_LOW, PIANO_HIGH);
  const lo = keys.find((k) => k.midi === low)!;
  const hi = keys.find((k) => k.midi === high)!;
  return [lo.x, hi.x + hi.w];
}

/** The stop whose key edge is nearest to x (fraction of the full piano width). */
export function nearestStop(x: number, end: 'low' | 'high'): number {
  const stops = end === 'low' ? LOW_STOPS : HIGH_STOPS;
  let best = stops[0], bestD = Infinity;
  for (const s of stops) {
    const [l, r] = pianoEdges(s, s);
    const d = Math.abs((end === 'low' ? l : r) - x);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

/**
 * Move one end of a range to `stop`, keeping at least MIN_SPAN keys by
 * pushing the other end along when they would collide.
 */
export function moveEnd(range: [number, number], end: 'low' | 'high', stop: number): [number, number] {
  let [low, high] = range;
  if (end === 'low') {
    low = Math.min(stop, LOW_STOPS[LOW_STOPS.length - 1]);
    if (high - low + 1 < MIN_SPAN) high = HIGH_STOPS.find((h) => h - low + 1 >= MIN_SPAN)!;
  } else {
    high = Math.max(stop, HIGH_STOPS[0]);
    if (high - low + 1 < MIN_SPAN) low = [...LOW_STOPS].reverse().find((l) => high - l + 1 >= MIN_SPAN)!;
  }
  return [low, high];
}

/**
 * Move a whole range by `octaves` (negative = down), keeping its ends on
 * stops: each end moves the same number of stops, clamped as a pair at the
 * piano's ends. A0 and C8 count as stops, so a range reaching one of them
 * gains or loses those 3 or 1 extra keys when it moves away or back. A range
 * not on stops (fitted to a song) is first widened to the stops around it.
 */
export function panRange(range: [number, number], octaves: number): [number, number] {
  const li = LOW_STOPS.reduce((best, s, i) => (s <= range[0] ? i : best), 0);
  const found = HIGH_STOPS.findIndex((s) => s >= range[1]);
  const hi = found < 0 ? HIGH_STOPS.length - 1 : found;
  const k = Math.max(-Math.min(li, hi), Math.min(octaves, LOW_STOPS.length - 1 - Math.max(li, hi)));
  return [LOW_STOPS[li + k], HIGH_STOPS[hi + k]];
}

export function isValidRange(low: unknown, high: unknown): boolean {
  return LOW_STOPS.includes(low as number) && HIGH_STOPS.includes(high as number)
    && (high as number) - (low as number) + 1 >= MIN_SPAN;
}
