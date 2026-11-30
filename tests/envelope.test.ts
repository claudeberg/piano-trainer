import { describe, it, expect } from 'vitest';
import { envelopeAt, type Envelope } from '../src/audio/synth';

// The browser check (Web Audio rendering of the same schedule) agreed to 1.4e-6 of peak;
// these pin the shape so a release always starts from the level the note is at.
describe('envelopeAt', () => {
  const e: Envelope = { t0: 1, attackS: 0.1, peak: 0.2, sustain: 0.5, decayTauS: 0.3 };

  it('is silent before the note and rises linearly through the attack', () => {
    expect(envelopeAt(e, 0.5)).toBe(0);
    expect(envelopeAt(e, 1.05)).toBeCloseTo(0.1, 12);
  });

  it('is continuous at the end of the attack and decays towards the sustain level', () => {
    expect(envelopeAt(e, 1.1 - 1e-9)).toBeCloseTo(0.2, 6);
    expect(envelopeAt(e, 1.1)).toBeCloseTo(0.2, 12);
    expect(envelopeAt(e, 1.1 + 0.3)).toBeCloseTo(0.1 + 0.1 * Math.exp(-1), 12);
    expect(envelopeAt(e, 100)).toBeCloseTo(0.1, 12);
  });

  it('dies away when the sustain level is 0', () => {
    expect(envelopeAt({ ...e, sustain: 0 }, 1.1 + 3)).toBeCloseTo(0.2 * Math.exp(-10), 12);
  });
});
