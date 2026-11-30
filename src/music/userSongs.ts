// Songs the user made (editor, recordings, imported MIDI files). Positions are
// in beats (quarter notes), so tempo changes speed without moving notes.
// Stored in localStorage; storage can be unavailable, so access is guarded.
import type { Hand } from './score';
import type { Song } from './songs';
import { readMidiBeats, writeMidi, type MidiNote } from './midiFile';

export interface EditNote {
  /** Stable id within a song, so selection survives undo and edits. */
  id: number;
  midi: number;
  /** Beats from the start of the song. */
  start: number;
  /** Beats. */
  dur: number;
  /** MIDI velocity 1..127. */
  vel: number;
  hand: Hand;
}

export interface UserSong {
  id: string;
  title: string;
  bpm: number;
  beatsPerBar: number;
  notes: EditNote[];
}

/** Velocity of notes entered without one (touch keys have no velocity). Common DAW default. */
export const DEFAULT_VELOCITY = 100;
/** New and recorded notes below middle C (MIDI 60) are given to the left hand. */
export const HAND_SPLIT = 60;
/**
 * Recorded onsets this close are one chord, played together in practice.
 * Assumption: pianists spread a chord over ~20-50 ms; 50 ms is the upper end.
 */
export const CHORD_S = 0.05;
/** Positions are rounded to this many beats so equal grid positions compare equal. */
const EPS = 1e-6;
export const LOWEST = 21;  // A0
export const HIGHEST = 108; // C8

export const handFor = (midi: number): Hand => (midi < HAND_SPLIT ? 'L' : 'R');
export const clean = (beats: number): number => Math.round(beats / EPS) * EPS;
export const isUserSongId = (id: string): boolean => id.startsWith('user-');

export function newSongId(): string {
  return `user-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function songEnd(notes: readonly EditNote[]): number {
  return notes.reduce((m, n) => Math.max(m, n.start + n.dur), 0);
}

/** Practice/playback form: events plus bar lines up to the bar after the last note. */
export function toSong(u: UserSong): Song {
  const bars = Math.max(1, Math.ceil(songEnd(u.notes) / u.beatsPerBar - EPS));
  return {
    id: u.id,
    title: u.title,
    events: u.notes.map((n) => ({ midi: n.midi, start: n.start, dur: n.dur, hand: n.hand })),
    barStarts: Array.from({ length: bars + 1 }, (_, i) => i * u.beatsPerBar),
    beatsPerBar: u.beatsPerBar,
    bpm: u.bpm,
  };
}

/** Notes in seconds at the song's tempo (playback, MIDI export). */
export function toTimed(u: UserSong): MidiNote[] {
  const s = 60 / u.bpm;
  return u.notes.map((n) => ({ midi: n.midi, start: n.start * s, duration: n.dur * s, velocity: n.vel }));
}

/**
 * Notes from a recording (seconds) as song notes at the given tempo. Leading
 * silence is dropped and onsets within CHORD_S of a chord's first note join
 * that chord, so practice asks for them together.
 */
export function fromRecording(notes: readonly MidiNote[], bpm: number): EditNote[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.midi - b.midi);
  const beat = bpm / 60;
  const t0 = sorted[0]?.start ?? 0;
  let chord = -Infinity;
  return sorted.map((n, i) => {
    if (n.start - chord > CHORD_S) chord = n.start;
    return {
      id: i + 1,
      midi: n.midi,
      start: clean((chord - t0) * beat),
      dur: clean(Math.max(n.duration, 0.05) * beat),
      vel: Math.max(1, Math.min(127, Math.round(n.velocity))),
      hand: handFor(n.midi),
    };
  });
}

export function exportMidi(u: UserSong): Uint8Array<ArrayBuffer> {
  return writeMidi(toTimed(u), u.bpm);
}

/** Song from a MIDI file: beats come from the file's ticks, tempo from its first tempo event. */
export function importMidi(data: Uint8Array, title: string): UserSong {
  const { bpm, notes } = readMidiBeats(data);
  return {
    id: newSongId(),
    title,
    bpm: Math.round(bpm),
    beatsPerBar: 4, // time signature events are not read; 4/4 assumed
    notes: notes
      .filter((n) => n.midi >= LOWEST && n.midi <= HIGHEST)
      .map((n, i) => ({ id: i + 1, midi: n.midi, start: clean(n.start), dur: clean(n.duration), vel: n.velocity, hand: handFor(n.midi) })),
  };
}

/** Editable copy of a built-in song, at its learning tempo. */
export function copyOf(s: Song): UserSong {
  return {
    id: newSongId(),
    title: `${s.title} (copy)`,
    bpm: s.bpm,
    beatsPerBar: s.beatsPerBar,
    notes: s.events.map((e, i) => ({ id: i + 1, midi: e.midi, start: e.start, dur: e.dur, vel: DEFAULT_VELOCITY, hand: e.hand })),
  };
}

const KEY = 'piano-trainer.songs.v1';

function valid(u: unknown): u is UserSong {
  const s = u as UserSong;
  return !!s && typeof s.id === 'string' && isUserSongId(s.id) && typeof s.title === 'string'
    && s.bpm > 0 && s.beatsPerBar > 0 && Array.isArray(s.notes);
}

export function loadUserSongs(): UserSong[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter(valid) : [];
  } catch {
    return [];
  }
}

/** False if the songs could not be stored (quota, private mode). */
export function saveUserSongs(songs: readonly UserSong[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(songs));
    return true;
  } catch {
    return false;
  }
}
