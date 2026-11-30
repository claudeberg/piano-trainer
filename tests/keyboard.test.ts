import { describe, it, expect } from 'vitest';
import { rangeFor, keyLayout } from '../src/ui/layout';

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
