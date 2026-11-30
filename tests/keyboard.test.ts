import { describe, it, expect } from 'vitest';
import { rangeFor, keyLayout, LOW_STOPS, HIGH_STOPS, pianoEdges, nearestStop, moveEnd, panRange, isValidRange } from '../src/ui/layout';

describe('keyLayout', () => {
  it('tiles white keys edge to edge and centres black keys on the white boundaries', () => {
    const keys = keyLayout(60, 71); // one octave C4..B4: 7 white, 5 black
    const whites = keys.filter((k) => !k.black);
    expect(whites.length).toBe(7);
    whites.forEach((k, i) => { expect(k.x).toBeCloseTo(i / 7, 9); expect(k.w).toBeCloseTo(1 / 7, 9); });
    const cs = keys.find((k) => k.midi === 61)!;
    expect(cs.x + cs.w / 2).toBeCloseTo(1 / 7, 9); // C#4 centred between C4 and D4
  });
});

describe('rangeFor', () => {
  it('pads to whole octaves, minimum two', () => {
    expect(rangeFor([60, 64, 67])).toEqual([60, 83]);   // C4..B5
    expect(rangeFor([55, 67])).toEqual([48, 71]);       // G3..G4 -> C3..B4
    expect(rangeFor([60, 76])).toEqual([60, 83]);       // C4..E5 -> C4..B5
    expect(rangeFor([48, 84])).toEqual([48, 95]);       // three+ octaves kept
  });
});

describe('range endstops', () => {
  it('stops are C/A0 at the bottom and B/C8 at the top', () => {
    expect(LOW_STOPS).toEqual([21, 24, 36, 48, 60, 72, 84, 96]);
    expect(HIGH_STOPS).toEqual([35, 47, 59, 71, 83, 95, 107, 108]);
  });

  it('snaps a position to the nearest key edge', () => {
    const [c4] = pianoEdges(60, 60);
    const [, b5] = pianoEdges(83, 83);
    expect(nearestStop(c4 + 0.01, 'low')).toBe(60);
    expect(nearestStop(b5 - 0.01, 'high')).toBe(83);
    expect(nearestStop(0, 'low')).toBe(21);
    expect(nearestStop(1, 'high')).toBe(108);
  });

  it('pushes the other end to keep one octave', () => {
    expect(moveEnd([48, 71], 'low', 72)).toEqual([72, 83]);
    expect(moveEnd([48, 71], 'high', 35)).toEqual([24, 35]);
    expect(moveEnd([21, 108], 'low', 96)).toEqual([96, 108]);
    expect(moveEnd([60, 83], 'low', 36)).toEqual([36, 83]);
  });

  it('validates stored ranges', () => {
    expect(isValidRange(48, 83)).toBe(true);
    expect(isValidRange(21, 108)).toBe(true);
    expect(isValidRange(60, 65)).toBe(false);
    expect(isValidRange(72, 71)).toBe(false);
    expect(isValidRange('48', 83)).toBe(false);
  });
});

describe('panRange', () => {
  it('moves both ends by whole octaves, keeping the size', () => {
    expect(panRange([48, 83], 1)).toEqual([60, 95]);   // C3..B5 -> C4..B6
    expect(panRange([48, 83], -2)).toEqual([24, 59]);  // -> C1..B3
  });
  it('stops as a pair at the ends of the piano', () => {
    expect(panRange([48, 83], -9)).toEqual([21, 47]);  // C3..B5 -> A0..B2 (3 octaves, the lowest from A0)
    expect(panRange([48, 83], 9)).toEqual([84, 108]);  // -> C6..C8 (3 octaves, the highest to C8)
    expect(panRange([21, 59], 1)).toEqual([24, 71]);   // away from A0 by one stop
  });
  it('widens a fitted range to the stops around it first', () => {
    expect(panRange([62, 77], 0)).toEqual([60, 83]);
    expect(panRange([62, 77], 1)).toEqual([72, 95]);
  });
  it('always gives a valid range', () => {
    for (let lo = 21; lo <= 96; lo++) for (const hi of [lo + 11, lo + 30]) for (const k of [-8, -1, 1, 8]) {
      if (hi > 108) continue;
      expect(isValidRange(...panRange([lo, hi], k))).toBe(true);
    }
  });
});
