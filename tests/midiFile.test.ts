import { describe, it, expect } from 'vitest';
import { writeMidi, readMidi } from '../src/music/midiFile';

describe('MIDI file', () => {
  it('round-trips notes, including overlapping and repeated keys', () => {
    const notes = [
      { midi: 60, start: 0.5, duration: 0.4, velocity: 100 },
      { midi: 48, start: 0.5, duration: 1.0, velocity: 60 },
      { midi: 60, start: 0.9, duration: 0.25, velocity: 80 },
    ];
    const back = readMidi(writeMidi(notes)).map((n) => ({ ...n, start: +n.start.toFixed(3), duration: +n.duration.toFixed(3) }));
    expect(back).toEqual([...notes].sort((a, b) => a.start - b.start || a.midi - b.midi));
  });
  it('reads running status across a meta event', () => {
    // Format 0, PPQ 480: note on C4 (status 0x90), meta text, running-status note on E4, offs.
    const track = [0x00, 0x90, 60, 100, 0x00, 0xff, 0x01, 0x01, 0x41, 0x00, 64, 90,
      0x83, 0x60, 0x80, 60, 0, 0x00, 0x80, 64, 0, 0x00, 0xff, 0x2f, 0x00];
    const file = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0,
      0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]);
    expect(readMidi(file).map((n) => [n.midi, +n.duration.toFixed(3)])).toEqual([[60, 0.5], [64, 0.5]]);
  });
  it('reads a format-1 file with a tempo track and a note track', () => {
    const t1 = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, 0x00, 0xff, 0x2f, 0x00]; // 500000 us/qn
    const t2 = [0x00, 0x90, 60, 100, 0x83, 0x60, 0x80, 60, 0, 0x00, 0xff, 0x2f, 0x00];
    const file = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, 0x01, 0xe0,
      0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, t1.length, ...t1, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, t2.length, ...t2]);
    expect(readMidi(file).map((n) => [n.midi, +n.duration.toFixed(3)])).toEqual([[60, 0.5]]);
  });
  it('starts with a valid header', () => {
    const b = writeMidi([]);
    expect(String.fromCharCode(...b.slice(0, 4))).toBe('MThd');
    expect(String.fromCharCode(...b.slice(14, 18))).toBe('MTrk');
  });
});
