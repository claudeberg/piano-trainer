// Songs the user made (editor, recordings, imported MIDI files). Positions are
// in beats (quarter notes), so tempo changes speed without moving notes.
// Stored in localStorage; storage can be unavailable, so access is guarded.
import type { Hand } from './score';
import type { Song } from './songs';
import { midiParts, readMidiBeats, writeMidi, type MidiNote, type MidiPart } from './midiFile';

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

export function exportMidi(u: UserSong): Uint8Array<ArrayBuffer> {
  return writeMidi(toTimed(u), u.bpm);
}

// ---- which parts of a MIDI file to play: chosen here, nobody is asked ----
const PIANOS = 8;                    // GM programs 0-7: the piano family
const BASSES = [32, 40] as const;    // GM programs 32-39: the bass family
/** A part with fewer of its notes in chords than this is one line (a tune or a bass), not an accompaniment. Assumption, from band files: tunes ~0-0.2, chord parts ~0.7-1. */
const ONE_LINE = 0.3;
/** Middle notes of a tune (sung range, roughly G3..C6), and below this a bass line. Assumptions. */
const TUNE_LOW = 55, TUNE_HIGH = 84, BASS_BELOW = 48;

/**
 * The parts to play on the piano, with the hand each goes to (null: by pitch). Drums never.
 * A piano piece (every part a piano): all of it. Otherwise the tune for the right hand (the single
 * line in the sung range with the most notes) and the bass line for the left (the bass instrument,
 * else the lowest single line); with no tune, the piano parts, else the part with the most notes.
 */
export function partsToPlay(parts: readonly MidiPart[]): Map<string, Hand | null> {
  const pitched = parts.filter((p) => !p.drums);
  const all = (ps: readonly MidiPart[]) => new Map(ps.map((p) => [p.id, null] as [string, Hand | null]));
  if (pitched.length <= 1 || pitched.every((p) => p.program < PIANOS)) return all(pitched);
  const line = (p: MidiPart) => p.chords < ONE_LINE;
  const isBass = (p: MidiPart) => p.program >= BASSES[0] && p.program < BASSES[1];
  const most = (ps: readonly MidiPart[]) => ps.reduce<MidiPart | null>((m, p) => (!m || p.notes > m.notes ? p : m), null);
  const tune = most(pitched.filter((p) => line(p) && !isBass(p) && p.median >= TUNE_LOW && p.median <= TUNE_HIGH));
  if (!tune) {
    const pianos = pitched.filter((p) => p.program < PIANOS);
    return all(pianos.length ? pianos : [most(pitched)!]);
  }
  const lines = pitched.filter((p) => line(p) && p !== tune);
  const bass = most(lines.filter(isBass)) ?? lines.filter((p) => p.median < BASS_BELOW).sort((a, b) => a.median - b.median)[0];
  const take = new Map<string, Hand | null>([[tune.id, 'R']]);
  if (bass) take.set(bass.id, 'L');
  return take;
}

/** Song from a MIDI file: the parts partsToPlay chooses; beats from the file's ticks, tempo from its first tempo event. */
export function importMidi(data: Uint8Array, title: string): UserSong {
  const take = partsToPlay(midiParts(data));
  if (!take.size) throw new Error('it has no notes to play (only drums, or none)');
  const { bpm, notes } = readMidiBeats(data, new Set(take.keys()));
  return {
    id: newSongId(),
    title,
    bpm: Math.round(bpm),
    beatsPerBar: 4, // time signature events are not read; 4/4 assumed
    notes: notes
      .filter((n) => n.midi >= LOWEST && n.midi <= HIGHEST)
      .map((n, i) => ({ id: i + 1, midi: n.midi, start: clean(n.start), dur: clean(n.duration), vel: n.velocity, hand: take.get(n.part!) ?? handFor(n.midi) })),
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
