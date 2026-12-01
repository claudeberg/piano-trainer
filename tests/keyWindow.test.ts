import { describe, it, expect } from 'vitest';
import { whitesOf, windowRange, clampWindow, follow } from '../src/ui/keyWindow';

// C3..B5: 21 white keys (indices: C3=0, C4=7, C5=14, B5=20).
const W = whitesOf(48, 83);

describe('key window', () => {
  it('lists the white keys of a range', () => {
    expect(W.length).toBe(21);
    expect(whitesOf(21, 108).length).toBe(52); // a full piano
  });

  it('a window covers whole white keys', () => {
    expect(windowRange(W, { start: 7, count: 10 })).toEqual([60, 76]); // C4..E5
  });

  it('is kept inside the range', () => {
    expect(clampWindow(W, { start: -3, count: 10 })).toEqual({ start: 0, count: 10 });
    expect(clampWindow(W, { start: 18, count: 10 })).toEqual({ start: 11, count: 10 });
    expect(clampWindow(W, { start: 2, count: 40 })).toEqual({ start: 0, count: 21 });
  });

  it('does not move while the notes are on screen', () => {
    expect(follow(W, { start: 7, count: 10 }, [64, 67])).toEqual({ start: 7, count: 10 });
  });

  it('moves as little as possible, with a key to spare at the edge', () => {
    // B5 (index 20) is right of C4..E5: the window ends one key past it, at the range's end.
    expect(follow(W, { start: 7, count: 10 }, [83])).toEqual({ start: 11, count: 10 });
    // G5 (index 18): the window shifts so G5 is second from the right.
    expect(follow(W, { start: 7, count: 10 }, [79])).toEqual({ start: 10, count: 10 });
    // D3 (index 1), left: one key to spare on the left.
    expect(follow(W, { start: 7, count: 10 }, [50])).toEqual({ start: 0, count: 10 });
  });

  it('a black key counts as its white neighbours', () => {
    // F#5 (78) lies between F5 (index 17) and G5 (18): G5 must be on screen too.
    const w = follow(W, { start: 7, count: 10 }, [78]);
    expect(w.start + w.count - 1).toBeGreaterThanOrEqual(18);
  });

  it('notes as wide as the window all stay on screen (no spare key then)', () => {
    // C3 (index 0) and A3... : a 10-key span in a 10-key window that started at C4.
    const w = follow(W, { start: 7, count: 10 }, [48, 64]); // C3 (0) and E4 (9)
    expect(w).toEqual({ start: 0, count: 10 });
    const v = follow(W, { start: 0, count: 10 }, [64, 81]); // E4 (9) and A5 (19): span 11 > 10
    expect(v.count).toBe(10);
  });

  it('notes due wider than the window: as many as fit are shown, moving as little as possible', () => {
    // C3 (index 0) and B5 (20) in a 5-key window at the start: C3 is already shown; centring would show neither.
    expect(follow(W, { start: 0, count: 5 }, [48, 83])).toEqual({ start: 0, count: 5 });
    // Window in between, nearer the top note: it moves to show B5.
    expect(follow(W, { start: 14, count: 5 }, [48, 83])).toEqual({ start: 16, count: 5 });
    // Three notes, two of them close together: the window shows the two.
    const w = follow(W, { start: 0, count: 5 }, [48, 74, 77]); // C3 (0), D5 (15), F5 (17)
    expect(w.start <= 15 && w.start + 5 > 17).toBe(true);
  });

  it('equally near both: the higher note (the melody) is shown', () => {
    // C3 (0) and C5 (14), window of 5 at 5..9: C3 is 5 keys away to the left, C5 is 5 keys away to the right.
    expect(follow(W, { start: 5, count: 5 }, [48, 72])).toEqual({ start: 10, count: 5 });
  });

  it('notes outside the range are ignored', () => {
    expect(follow(W, { start: 7, count: 10 }, [30, 100])).toEqual({ start: 7, count: 10 });
  });
});
