import { describe, it, expect } from 'vitest';
import { rangeFor } from '../src/ui/keyboard';

describe('rangeFor', () => {
  it('pads to whole octaves, minimum two', () => {
    expect(rangeFor([60, 64, 67])).toEqual([60, 83]);   // C4..B5
    expect(rangeFor([55, 67])).toEqual([48, 71]);       // G3..G4 -> C3..B4
    expect(rangeFor([60, 76])).toEqual([60, 83]);       // C4..E5 -> C4..B5
    expect(rangeFor([48, 84])).toEqual([48, 95]);       // three+ octaves kept
  });
});
