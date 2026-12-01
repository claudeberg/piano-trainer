import { describe, it, expect } from 'vitest';
import { StreamClock } from '../src/audio/streamClock';

describe('StreamClock', () => {
  it('maps stream time to the page time the audio was sent at', () => {
    const c = new StreamClock();
    c.reset(1000);
    c.advance(0.1, 1100); // 100 ms of audio sent at 1100 ms
    c.advance(0.1, 1200);
    expect(c.sent).toBeCloseTo(0.2);
    expect(c.msAt(0.2)).toBeCloseTo(1200);
    expect(c.msAt(0.05)).toBeCloseTo(1050);
  });

  it('does not depend on when a result is read (result latency adds no time)', () => {
    const c = new StreamClock();
    c.reset(0);
    c.advance(1, 1000);
    const early = c.msAt(0.6);
    // Results for the same audio arriving later (slow model run) map to the same time.
    expect(c.msAt(0.6)).toBe(early);
    expect(early).toBeCloseTo(600);
  });

  it('reset starts a new stream', () => {
    const c = new StreamClock();
    c.reset(0);
    c.advance(2, 2000);
    c.reset(5000);
    expect(c.sent).toBe(0);
    c.advance(0.5, 5500);
    expect(c.msAt(0.25)).toBeCloseTo(5250);
  });
});
