import { describe, it, expect } from 'vitest';
import { QuietRelease, BLOCK_S } from '../src/audio/neural/quietRelease';
import { GATE_THRESHOLD } from '../src/audio/neural/model';

const RATE = 16000;
/** Deterministic Gaussian-ish noise (sum of 4 uniforms, LCG), RMS `rms`. */
function noise(seconds: number, rms: number, seed = 1): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  let s = seed;
  const u = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) - 0.5;
  const k = rms / Math.sqrt(4 / 12); // 4 uniforms: variance 4/12
  for (let i = 0; i < out.length; i++) out[i] = k * (u() + u() + u() + u());
  return out;
}
/** A 262 Hz note of peak `amp`, decaying with time constant `tau` (s), over noise. */
function note(seconds: number, amp: number, tau: number, rms: number): Float32Array {
  const x = noise(seconds, rms, 7);
  for (let i = 0; i < x.length; i++) x[i] += amp * Math.exp(-i / RATE / tau) * Math.sin((2 * Math.PI * 262 * i) / RATE);
  return x;
}
/** Feed in 128-sample chunks (an AudioWorklet's size); returns [stream time fired at, chunk end time]. */
function feed(q: QuietRelease, x: Float32Array, holding: boolean, t0: number): [number, number] | null {
  for (let o = 0; o < x.length; o += 128) {
    const at = q.push(x.subarray(o, o + 128), holding);
    if (at !== null) return [at, t0 + Math.min(x.length, o + 128) / RATE];
  }
  return null;
}

describe('QuietRelease', () => {
  const ROOM = 0.001; // -60 dBFS RMS: the level meter shows nothing

  it('room noise at -60 dBFS is above the model gate: that gate alone never closes', () => {
    const q = new QuietRelease(RATE);
    feed(q, noise(3, ROOM), false, 0);
    expect(q.floor!).toBeGreaterThan(GATE_THRESHOLD);
  });

  it('releases a held note about a second after it has decayed into the room noise, dated to when it did', () => {
    const q = new QuietRelease(RATE);
    expect(feed(q, noise(3, ROOM), false, 0)).toBeNull(); // learns the room
    // Note at t = 3 s, peak 0.05 (-26 dBFS), tau 0.5 s: under 2x the floor (~0.016 p-p) after ~1.2 s.
    const fired = feed(q, note(6, 0.05, 0.5, ROOM), true, 3);
    expect(fired).not.toBeNull();
    const [at, now] = fired!;
    expect(at - 3).toBeGreaterThan(0.8);
    expect(at - 3).toBeLessThan(2);
    expect(now - at).toBeGreaterThanOrEqual(1);   // quiet for QUIET_S
    expect(now - at).toBeLessThan(1 + 2 * BLOCK_S);
  });

  it('never releases while the piano is still sounding', () => {
    const q = new QuietRelease(RATE);
    feed(q, noise(3, ROOM), false, 0);
    expect(feed(q, note(8, 0.02, 1e9, ROOM), true, 3)).toBeNull(); // steady note at -34 dBFS peak
  });

  it('releases once per quiet stretch', () => {
    const q = new QuietRelease(RATE);
    feed(q, noise(3, ROOM), false, 0);
    expect(feed(q, note(4, 0.05, 0.3, ROOM), true, 3)).not.toBeNull();
    expect(feed(q, noise(3, ROOM, 3), true, 7)).toBeNull();
  });

  it('digital silence (the microphone starting) is not taken as the room', () => {
    const q = new QuietRelease(RATE);
    feed(q, new Float32Array(RATE), false, 0);
    expect(q.floor).toBeNull();
    feed(q, noise(2, ROOM), false, 1);
    expect(q.floor!).toBeGreaterThan(0.003);
  });

  it('without a measured room it falls back to the model gate level', () => {
    const q = new QuietRelease(RATE);
    expect(q.threshold).toBe(GATE_THRESHOLD);
  });
});
