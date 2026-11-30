import { describe, it, expect } from 'vitest';
import { rollTowards } from '../src/ui/fallingNotes';

const BPS = 80 / 60; // 80 bpm
const DT = 1 / 60;   // one 60 Hz frame

function run(beat: number, target: number, seconds: number, dt = DT, lag = target - beat): number[] {
  const out = [beat];
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) out.push((beat = rollTowards(beat, target, BPS, dt, lag)));
  return out;
}

describe('rollTowards', () => {
  it('rolls a one-beat step at exactly the tempo, then stops at the step', () => {
    const xs = run(0, 1, 1.5);
    // Constant speed until arrival: 80 bpm = 1.333 beats/s, so 1 beat takes 0.75 s.
    expect(xs[15]).toBeCloseTo(15 * DT * BPS, 9);
    expect(xs[44]).toBeCloseTo(44 * DT * BPS, 9);
    expect(xs.at(-1)).toBe(1);
    expect(xs.every((x) => x <= 1)).toBe(true);
  });

  it('never moves more than a smooth amount per frame when far behind', () => {
    const xs = run(0, 8, 3, DT, 1); // player raced 8 one-beat steps ahead
    expect(xs.at(-1)).toBe(8);
    const steps = xs.slice(1).map((x, i) => x - xs[i]);
    // Largest per-frame move at the start: (1.33 + (8 - 1.33) * 4) / 60 ≈ 0.47 beats, then shrinking.
    expect(Math.max(...steps)).toBeLessThan(0.5);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThanOrEqual(steps[i - 1] + 1e-12);
  });

  it('is the same at 120 Hz (ProMotion)', () => {
    expect(run(0, 1, 0.5, 1 / 120).at(-1)).toBeCloseTo(run(0, 1, 0.5).at(-1)!, 2);
  });

  it('stays put when already at the step', () => {
    expect(rollTowards(3, 3, BPS, DT, 1)).toBe(3);
    expect(rollTowards(4, 3, BPS, DT, 1)).toBe(3);
  });
});

describe('long notes', () => {
  it('a 4-beat note rolls away at plain tempo: 3 s at 80 bpm, constant speed', () => {
    const xs = run(0, 4, 3.5); // lag allowance = the step's length
    const steps = xs.slice(1).map((x, i) => x - xs[i]).filter((d) => d > 0);
    for (const d of steps.slice(0, -1)) expect(d).toBeCloseTo(BPS * DT, 9);
    // 3 s x 60 fps; float rounding can leave one last tiny frame.
    expect(steps.length).toBeGreaterThanOrEqual(180);
    expect(steps.length).toBeLessThanOrEqual(181);
    expect(xs.at(-1)).toBe(4);
  });

  it('only the part not yet rolled when the player went early is caught up', () => {
    // Display at 0.5 when the 2-beat step from 1 to 3 is played: 0.5 beats extra.
    let b = 0.5;
    b = rollTowards(b, 3, BPS, DT, 2);
    expect(b - 0.5).toBeCloseTo((BPS + 0.5 * 4) * DT, 9);
  });
});

describe('catch-up off', () => {
  it('stays at tempo however far behind (allowance = Infinity)', () => {
    let b = 0;
    for (let i = 0; i < 60; i++) b = rollTowards(b, 8, BPS, DT, Infinity);
    expect(b).toBeCloseTo(BPS, 9); // one second of tempo, no speed-up
  });
});

describe('lead-in', () => {
  it('rolls a 4-beat lead-in at plain tempo when allowed', () => {
    let b = -4;
    for (let i = 0; i < 60; i++) b = rollTowards(b, 0, BPS, DT, 4);
    expect(b).toBeCloseTo(-4 + BPS, 9); // exactly one second of tempo
  });
});
