import { describe, it, expect } from 'vitest';
import { writeMidi, readMidi, readMidiBeats, midiParts } from '../src/music/midiFile';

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

// A format 1 file: tempo track, then one track per part. Ticks: 96 per quarter note.
function smf(tracks: number[][]): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const out = [0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 1, 0, tracks.length, 0, 96];
  for (const t of tracks) out.push(0x4d, 0x54, 0x72, 0x6b, ...u32(t.length + 4), ...t, 0, 0xff, 0x2f, 0);
  return new Uint8Array(out);
}
const named = (s: string) => [0, 0xff, 0x03, s.length, ...[...s].map((c) => c.charCodeAt(0))];
/** Notes on a channel, one quarter note each, back to back. */
const notes = (ch: number, keys: number[]) => keys.flatMap((k) => [0, 0x90 | ch, k, 100, 96, 0x80 | ch, k, 0]);

describe('MIDI parts', () => {
  const file = smf([
    [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20], // 500 000 µs per quarter: 120 BPM
    [...named('Melody'), 0, 0xc0, 0, ...notes(0, [60, 64, 67])], // channel 1, Acoustic Grand Piano
    [0, 0xc1, 33, ...notes(1, [36, 43])], // channel 2, Electric Bass (finger), no track name
    [...notes(9, [36, 38, 42, 42])], // channel 10: drums
  ]);

  it('lists each track and channel with its instrument, note count and range', () => {
    expect(midiParts(file)).toEqual([
      { id: '1:0', name: 'Acoustic Grand Piano', track: 'Melody', program: 0, drums: false, notes: 3, low: 60, high: 67 },
      { id: '2:1', name: 'Electric Bass (finger)', track: '', program: 33, drums: false, notes: 2, low: 36, high: 43 },
      { id: '3:9', name: 'Drums', track: '', program: 0, drums: true, notes: 4, low: 36, high: 42 },
    ]);
  });

  it('reads only the parts asked for, with the tempo still applied', () => {
    expect(readMidi(file, new Set(['1:0'])).map((n) => [n.midi, n.start])).toEqual([[60, 0], [64, 0.5], [67, 1]]);
    expect(readMidiBeats(file, new Set(['2:1'])).notes.map((n) => [n.midi, n.start])).toEqual([[36, 0], [43, 1]]);
    expect(readMidi(file)).toHaveLength(9); // all of them when none are named
  });

  it('keeps the same key in two parts apart (each note ends in its own part)', () => {
    const two = smf([[0, 0x90, 60, 100, 0, 0x91, 60, 100, 48, 0x80, 60, 0, 48, 0x81, 60, 0]]);
    expect(readMidiBeats(two).notes.map((n) => n.duration)).toEqual([0.5, 1]);
  });
});
