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
