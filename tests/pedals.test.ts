import { describe, it, expect } from 'vitest';
import { dampTau, dampAt, wahHz, DAMP_FREE_X, WAH_LOW_HZ, WAH_HIGH_HZ } from '../src/audio/synth';

describe('half-pedal damping', () => {
  it('rings freely undamped; dies away as fast as a release fully damped; geometric between', () => {
    expect(dampTau(0.1, 0)).toBe(Infinity);
    expect(dampTau(0.1, 1)).toBeCloseTo(0.1);
    expect(dampTau(0.1, 0.5)).toBeCloseTo(0.1 * Math.sqrt(DAMP_FREE_X));
    expect(dampTau(0.1, 0.25)).toBeGreaterThan(dampTau(0.1, 0.75)); // more damping: faster
  });
  it('the damper level falls exponentially, and holds when not damped', () => {
    expect(dampAt({ d0: 1, t0: 2, tau: 0.5, to: 0 }, 2.5)).toBeCloseTo(Math.exp(-1));
    expect(dampAt({ d0: 0.4, t0: 2, tau: Infinity, to: 0 }, 9)).toBe(0.4);
    expect(dampAt({ d0: 1, t0: 2, tau: 0.5, to: 0 }, 1)).toBe(1); // before it started
  });
  it('a lowered sustain glides to its level (and back up)', () => {
    expect(dampAt({ d0: 1, t0: 0, tau: 0.2, to: 0.5 }, 0.2)).toBeCloseTo(0.5 + 0.5 * Math.exp(-1));
    expect(dampAt({ d0: 0.5, t0: 0, tau: 0.2, to: 1 }, 10)).toBeCloseTo(1);
  });
});

describe('wah sweep', () => {
  it('heel to toe, logarithmic, clamped', () => {
    expect(wahHz(0)).toBeCloseTo(WAH_LOW_HZ);
    expect(wahHz(1)).toBeCloseTo(WAH_HIGH_HZ);
    expect(wahHz(0.5)).toBeCloseTo(Math.sqrt(WAH_LOW_HZ * WAH_HIGH_HZ));
    expect(wahHz(2)).toBeCloseTo(WAH_HIGH_HZ);
  });
});
