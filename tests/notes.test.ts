import { describe, it, expect } from 'vitest';
import { nameToMidi, midiToName, midiToFreq, freqToMidiFloat, isBlackKey } from '../src/music/notes';
import { SONGS } from '../src/music/songs';

describe('notes', () => {
  it('maps names to MIDI', () => {
    expect(nameToMidi('C4')).toBe(60);
    expect(nameToMidi('A4')).toBe(69);
    expect(nameToMidi('F#3')).toBe(54);
    expect(nameToMidi('Bb2')).toBe(46);
    expect(nameToMidi('A0')).toBe(21);
    expect(nameToMidi('C8')).toBe(108);
    expect(() => nameToMidi('H4')).toThrow();
  });
  it('round-trips names', () => {
    for (let m = 21; m <= 108; m++) expect(nameToMidi(midiToName(m))).toBe(m);
  });
  it('converts frequency', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(midiToFreq(60)).toBeCloseTo(261.6256, 3);
    expect(freqToMidiFloat(440)).toBeCloseTo(69, 9);
  });
  it('knows black keys', () => {
    expect([60, 61, 62, 63, 64, 65, 66].map(isBlackKey)).toEqual([false, true, false, true, false, false, true]);
  });
});

describe('songs', () => {
  it('all parse and stay within the detector range (B1..C7)', () => {
    expect(SONGS.length).toBeGreaterThan(0);
    const ids = new Set<string>();
    for (const s of SONGS) {
      expect(ids.has(s.id)).toBe(false);
      ids.add(s.id);
      expect(s.notes.length).toBeGreaterThan(4);
      for (const n of s.notes) {
        expect(n).toBeGreaterThanOrEqual(35);
        expect(n).toBeLessThanOrEqual(96);
      }
    }
  });
});
