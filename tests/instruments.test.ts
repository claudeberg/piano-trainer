import { describe, it, expect } from 'vitest';
import { SOUNDS } from '../src/audio/synth';
import { validSoundDef, parseInstruments, cloneSound, LIMITS } from '../src/audio/instruments';

describe('instruments', () => {
  it('every built-in sound is a valid instrument (so a copy of one always is)', () => {
    for (const [id, d] of Object.entries(SOUNDS)) expect(validSoundDef(d), id).toBe(true);
  });

  it('the forever-holding built-ins fade, except the organ', () => {
    expect(SOUNDS.strings.fadeS).toBeGreaterThan(0);
    expect(SOUNDS.otamatone.fadeS).toBeGreaterThan(0);
    expect(SOUNDS.stylophone.fadeS).toBeGreaterThan(0);
    expect((SOUNDS.organ as { fadeS?: number }).fadeS).toBeUndefined();
  });

  it('rejects out-of-range, silent and malformed sounds', () => {
    const ok = cloneSound(SOUNDS.organ);
    expect(validSoundDef(ok)).toBe(true);
    expect(validSoundDef({ ...ok, name: '' })).toBe(false);
    expect(validSoundDef({ ...ok, harmonics: [0, 0] })).toBe(false);
    expect(validSoundDef({ ...ok, harmonics: Array(17).fill(0.5) })).toBe(false);
    expect(validSoundDef({ ...ok, attackS: LIMITS.attackS[1] * 2 })).toBe(false);
    expect(validSoundDef({ ...ok, sustain: NaN })).toBe(false);
    expect(validSoundDef({ ...ok, fadeS: 0 })).toBe(false);
    expect(validSoundDef({ ...ok, wah: { from: 1, to: 2 } })).toBe(false);
    expect(validSoundDef({ ...ok, vibrato: { rateHz: 6, cents: 500, delayS: 0 } })).toBe(false);
    expect(validSoundDef(null)).toBe(false);
  });

  it('keeps valid stored instruments and drops the rest', () => {
    const good = { id: 'inst-a', def: cloneSound(SOUNDS.strings) };
    const list = parseInstruments([good, { id: 'inst-b', def: { name: 'x' } }, { id: 'organ', def: cloneSound(SOUNDS.organ) }, 7]);
    expect(list).toEqual([good]);
    expect(parseInstruments('nope')).toEqual([]);
  });

  it('a copy does not share arrays with the original', () => {
    const c = cloneSound(SOUNDS.organ);
    c.harmonics[0] = 0.1;
    expect(SOUNDS.organ.harmonics[0]).toBe(1);
  });
});
