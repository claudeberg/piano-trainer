import { isBlackKey } from '../music/notes';
import { miniPiano } from './miniPiano';
import { KEY_STATES } from './keyboard';
import { bindPointers } from './pointers';

/**
 * Finger-sized keys on small screens: when the chosen range has more white
 * keys than fit at MIN_WHITE_PX each, the keyboard shows a window of it, and a
 * strip above the keys shows the whole range with the window outlined: drag
 * (or tap) the strip to move along. In a song the window follows the notes to
 * play (see follow).
 */

/** Narrowest white key (CSS px) a fingertip hits reliably (Apple's 44 pt target, less the key's own border gaps). */
export const MIN_WHITE_PX = 36;

/** White keys of a range, low to high (MIDI). */
export function whitesOf(low: number, high: number): number[] {
  const out: number[] = [];
  for (let m = low; m <= high; m++) if (!isBlackKey(m)) out.push(m);
  return out;
}

/** Index of the white key at or just below/above a note (black keys: the white below or above). */
function whiteIndex(whites: readonly number[], midi: number, side: 'below' | 'above'): number {
  if (side === 'below') { let i = 0; while (i + 1 < whites.length && whites[i + 1] <= midi) i++; return i; }
  let i = whites.length - 1; while (i > 0 && whites[i - 1] >= midi) i--; return i;
}

/** A window: `count` white keys from white index `start` of the full range. */
export interface KeyWindow { start: number; count: number }

/** The range of a window (low and high are white keys). */
export function windowRange(whites: readonly number[], w: KeyWindow): [number, number] {
  return [whites[w.start], whites[w.start + w.count - 1]];
}

export function clampWindow(whites: readonly number[], w: KeyWindow): KeyWindow {
  const count = Math.min(w.count, whites.length);
  return { start: Math.max(0, Math.min(whites.length - count, Math.round(w.start))), count };
}

/**
 * Notes due wider than the window (a bass note and a melody note far apart on
 * a narrow keyboard): the window showing as many of them as it can, moving as
 * little as possible; between two equally near, the higher (the melody).
 * Centring between them would show none.
 */
function mostNotes(whites: readonly number[], w: KeyWindow, at: readonly number[]): KeyWindow {
  const n = w.count;
  let best = clampWindow(whites, w), bestScore = -Infinity;
  for (let start = 0; start + n <= whites.length; start++) {
    const shown = at.filter((i) => i >= start && i < start + n).length;
    if (!shown) continue;
    const score = shown * whites.length * 4 - Math.abs(start - w.start) * 2 + (start > w.start ? 1 : 0);
    if (score > bestScore) { bestScore = score; best = { start, count: n }; }
  }
  return best;
}

/**
 * Move the window as little as possible so the notes are inside it, with a
 * key to spare at the edge where possible; notes wider than the window: centre
 * on them. Notes outside the full range are ignored.
 */
export function follow(whites: readonly number[], w: KeyWindow, notes: readonly number[]): KeyWindow {
  const inRange = notes.filter((m) => m >= whites[0] && m <= whites[whites.length - 1]);
  if (!inRange.length || w.count >= whites.length) return clampWindow(whites, w);
  const lo = whiteIndex(whites, Math.min(...inRange), 'below');
  const hi = whiteIndex(whites, Math.max(...inRange), 'above');
  const n = w.count;
  if (hi - lo + 1 > n) return mostNotes(whites, w, inRange.map((m) => whiteIndex(whites, m, 'below')));
  // All the notes first; then a key to spare on the side it moved to, if no note leaves.
  let start = w.start;
  if (lo < start) start = lo;
  if (hi > start + n - 1) start = hi - n + 1;
  if (start < w.start && start === lo && hi < start + n - 1) start--;
  else if (start > w.start && start + n - 1 === hi && lo > start) start++;
  return clampWindow(whites, { start, count: n });
}

/** The strip: the whole range in miniature, the shown window outlined; drag or tap to move it. */
export class KeyStrip {
  readonly el: HTMLElement;
  private readonly keysEl: HTMLElement;
  private readonly win: HTMLElement;
  private whites: number[] = [];
  private w: KeyWindow = { start: 0, count: 1 };

  constructor(private readonly onMove: (w: KeyWindow) => void) {
    this.el = document.createElement('div');
    this.el.className = 'keystrip';
    this.el.setAttribute('role', 'slider');
    this.el.setAttribute('aria-label', 'Keys shown: drag to move along the keyboard');
    this.keysEl = document.createElement('div');
    this.keysEl.className = 'ks-keys';
    this.win = document.createElement('div');
    this.win.className = 'ks-win';
    this.el.append(this.keysEl, this.win);

    let drag: { id: number; x0: number; start0: number } | null = null;
    const startAt = (x: number) => {
      const r = this.el.getBoundingClientRect();
      return ((x - r.left) / r.width) * this.whites.length;
    };
    bindPointers(this.el, {
      down: (e) => {
        if (drag) return;
        e.preventDefault();
        const at = startAt(e.clientX);
        // A touch outside the outline moves it there (centred); inside, it grabs it.
        if (at < this.w.start || at > this.w.start + this.w.count) this.move(at - this.w.count / 2);
        drag = { id: e.pointerId, x0: e.clientX, start0: this.w.start };
      },
      move: (e) => {
        if (drag?.id !== e.pointerId) return;
        const r = this.el.getBoundingClientRect();
        this.move(drag.start0 + ((e.clientX - drag.x0) / r.width) * this.whites.length);
      },
      up: (e) => { if (drag?.id === e.pointerId) drag = null; },
    });
  }

  /** The full range and the window shown of it. */
  set(low: number, high: number, w: KeyWindow): void {
    const whites = whitesOf(low, high);
    if (whites.join() !== this.whites.join()) {
      this.whites = whites;
      this.keysEl.replaceChildren(...miniPiano(low, high));
      this.setStates(this.states);
    }
    this.w = w;
    this.win.style.left = `${(w.start / whites.length) * 100}%`;
    this.win.style.width = `${(w.count / whites.length) * 100}%`;
  }

  /** The keyboard's highlights (see Keyboard.onStates), on the strip's keys too (at half strength, style.css). */
  setStates(states: ReadonlyMap<number, readonly string[]>): void {
    this.states = states;
    for (const k of this.keysEl.children as HTMLCollectionOf<HTMLElement>) {
      k.classList.remove(...KEY_STATES);
      const s = states.get(Number(k.dataset.midi));
      if (s) k.classList.add(...s);
    }
  }
  private states: ReadonlyMap<number, readonly string[]> = new Map();

  private move(start: number): void {
    const w = clampWindow(this.whites, { start, count: this.w.count });
    if (w.start === this.w.start) return;
    this.onMove(w);
  }
}
