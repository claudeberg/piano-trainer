import { afterEach, describe, expect, it, vi } from 'vitest';
import { KeyMotion } from '../src/ui/keyMotion';
import type { KeyRect } from '../src/ui/layout';
import { MOTION_MS } from '../src/ui/motion';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Frames every 16 ms on fake timers (node has no requestAnimationFrame). */
function fakeFrames(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
}

/** The keys laid out last, and the first and last fully on screen. */
function track() {
  let last: KeyRect[] = [];
  const m = new KeyMotion((keys) => { last = keys; });
  const shown = () => {
    const on = last.filter((k) => !k.black && k.x > -1e-6 && k.x + k.w < 1 + 1e-6);
    return [on[0]?.midi, on.at(-1)?.midi, last.length];
  };
  return { m, shown };
}

describe('KeyMotion', () => {
  it('ends exactly on the new range, smaller, larger, lower or higher', () => {
    fakeFrames();
    const { m, shown } = track();
    m.show(48, 71);
    expect(shown()).toEqual([48, 71, 24]);
    // [low, high, keys]: shrink, move down, grow down, move up, grow both ways
    for (const [lo, hi] of [[36, 89], [48, 71], [36, 59], [24, 71], [60, 83], [21, 108]]) {
      m.show(lo, hi);
      vi.advanceTimersByTime(MOTION_MS + 50);
      expect(shown()).toEqual([lo, hi, hi - lo + 1]);
    }
  });

  it('a new range while moving: ends on the last one asked for', () => {
    fakeFrames();
    const { m, shown } = track();
    m.show(48, 71);
    m.show(60, 95);
    vi.advanceTimersByTime(MOTION_MS / 2);
    m.show(36, 59);
    vi.advanceTimersByTime(MOTION_MS + 50);
    expect(shown()).toEqual([36, 59, 24]);
  });
});
