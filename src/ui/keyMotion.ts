import { keyLayout, pianoEdges, PIANO_LOW, PIANO_HIGH, type KeyRect } from './layout';
import { MOTION_MS, easeOut } from './motion';
import { isBlackKey } from '../music/notes';

/** White keys on an 88-key piano. */
const PIANO_WHITES = (() => { let n = 0; for (let m = PIANO_LOW; m <= PIANO_HIGH; m++) if (!isBlackKey(m)) n++; return n; })();

/** Left edge of `low`'s key and right edge of `high`'s, in white keys from the bottom of the piano. */
function edges(low: number, high: number): [number, number] {
  const [a, b] = pianoEdges(low, high);
  return [a * PIANO_WHITES, b * PIANO_WHITES];
}

/**
 * Keys of `low..high` laid out for a view from `a` to `b` (white keys from the
 * bottom of the piano): x and w are fractions of the view's width, so keys
 * outside the view lie outside 0..1.
 */
export function viewLayout(low: number, high: number, a: number, b: number): KeyRect[] {
  const [l, r] = edges(low, high);
  const span = r - l, view = b - a;
  return keyLayout(low, high).map((k) => ({ ...k, x: (l + k.x * span - a) / view, w: (k.w * span) / view }));
}

/**
 * Moves the keys shown (keyboard, notes above it, editor roll) to a new range
 * by sliding and zooming between the old and new view instead of jumping.
 * During a move the keys of both ranges are laid out (those outside the view
 * are off-screen); at the end only the new range's.
 */
export class KeyMotion {
  /** Range laid out, and the range moved to. */
  private built: [number, number] | null = null;
  private target: [number, number] | null = null;
  /** View: from..to in white keys from the bottom of the piano. */
  private view: [number, number] = [0, 1];
  private anim: { from: [number, number]; to: [number, number]; t0: number } | null = null;
  private raf = 0;

  /** apply: lay out these keys; `whites` is how many white keys the view is wide. */
  constructor(private readonly apply: (keys: KeyRect[], whites: number) => void) {}

  /** Show low..high: slide there (or at once, the first time and with animate false). */
  show(low: number, high: number, animate = true): void {
    const to = edges(low, high);
    const same = this.target?.[0] === low && this.target?.[1] === high;
    this.target = [low, high];
    if (!this.built || !animate) {
      this.stop();
      this.built = [low, high];
      this.view = to;
      this.draw();
      return;
    }
    if (same && this.anim) return; // already on its way there
    if (same) { this.draw(); return; }
    this.built = [Math.min(this.built[0], low), Math.max(this.built[1], high)];
    this.anim = { from: [...this.view], to, t0: performance.now() };
    if (!this.raf) this.raf = requestAnimationFrame(() => this.frame(performance.now()));
  }

  private frame(now: number): void {
    this.raf = 0;
    const a = this.anim;
    if (!a) return;
    const t = (now - a.t0) / MOTION_MS;
    const e = easeOut(t);
    this.view = [a.from[0] + (a.to[0] - a.from[0]) * e, a.from[1] + (a.to[1] - a.from[1]) * e];
    if (t >= 1) {
      this.anim = null;
      this.view = a.to;
      this.built = this.target;
    } else this.raf = requestAnimationFrame(() => this.frame(performance.now())); // timed on the clock t0 was read from, not the frame's own timestamp
    this.draw();
  }

  private stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.anim = null;
  }

  private draw(): void {
    const [lo, hi] = this.built!;
    this.apply(viewLayout(lo, hi, ...this.view), this.view[1] - this.view[0]);
  }
}
