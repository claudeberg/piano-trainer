// Plays: everything that happened in one practice run of a song, kept to play it back.
// The last MAX_PER_SONG plays of each song are kept on the device.

const KEY = 'piano-trainer.plays.v1';
/** Plays kept per song (newest first). */
export const MAX_PER_SONG = 5;
/** Song position is sampled this often (s of play time) between events, for playback. */
export const BEAT_SAMPLE_S = 0.1;

/** One thing the player did, at play time t (s since Start, pauses left out). */
export type PlayEvent =
  /** A key went down (screen keys) or a note was heard (microphone); result: what it counted as. */
  | { t: number; type: 'on'; midi: number; source: 'keys' | 'mic'; result?: 'right' | 'wrong'; timing?: 'early' | 'ontime' | 'late' }
  /** A key went up (screen keys; the microphone reports no ends). */
  | { t: number; type: 'off'; midi: number }
  /** Notes the timing rules gave up on (missed). */
  | { t: number; type: 'missed'; midis: number[] };

export interface Play {
  id: string;
  songId: string;
  /** When it was played (ISO date). */
  at: string;
  hands: 'L' | 'R' | 'LR';
  /** Tempo factor it was played at. */
  speed: number;
  /** Play time (s, pauses left out). */
  duration: number;
  /** Played to the end (false: stopped). */
  finished: boolean;
  steps: number;
  /** Steps reached (played or missed). */
  reached: number;
  mistakes: number;
  missed: number;
  timing: { early: number; ontime: number; late: number };
  events: PlayEvent[];
  /** Song position (beats) over play time: [t, beat] pairs, t ascending. */
  beats: [number, number][];
}

type Store = Record<string, Play[]>;

function load(): Store {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return s && typeof s === 'object' && !Array.isArray(s) ? (s as Store) : {};
  } catch {
    return {};
  }
}

/** The song's kept plays, newest first. */
export function playsOf(songId: string): Play[] {
  const list = load()[songId];
  return Array.isArray(list) ? list.filter((p) => p && Array.isArray(p.events) && Array.isArray(p.beats)) : [];
}

/** Keep a play: newest first, the oldest beyond MAX_PER_SONG dropped. False if it could not be kept. */
export function keepPlay(p: Play): boolean {
  const s = load();
  s[p.songId] = [p, ...(s[p.songId] ?? [])].slice(0, MAX_PER_SONG);
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}

/** Song position at play time t: linear between samples, held before the first and after the last. */
export function beatAt(beats: readonly [number, number][], t: number): number {
  if (!beats.length) return 0;
  if (t <= beats[0][0]) return beats[0][1];
  let lo = 0, hi = beats.length - 1;
  if (t >= beats[hi][0]) return beats[hi][1];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (beats[mid][0] <= t) lo = mid; else hi = mid; }
  const [t0, b0] = beats[lo], [t1, b1] = beats[hi];
  return t1 === t0 ? b1 : b0 + ((t - t0) / (t1 - t0)) * (b1 - b0);
}

/**
 * The notes of a play as a player would sound them: each on paired with its off (a note
 * with no off, such as one heard by the microphone, lasts NOTE_DEFAULT_S or to the end).
 */
export const NOTE_DEFAULT_S = 0.4;
export function playedNotes(p: Play): { midi: number; start: number; duration: number }[] {
  const open = new Map<number, number>();
  const out: { midi: number; start: number; duration: number }[] = [];
  const end = (m: number, t: number) => {
    const s = open.get(m);
    if (s === undefined) return;
    open.delete(m);
    out.push({ midi: m, start: s, duration: Math.max(0.05, t - s) });
  };
  for (const e of p.events) {
    if (e.type === 'on') {
      if (open.has(e.midi)) end(e.midi, e.t); // struck again: the earlier one ends
      if (e.source === 'mic') out.push({ midi: e.midi, start: e.t, duration: NOTE_DEFAULT_S });
      else open.set(e.midi, e.t);
    } else if (e.type === 'off') end(e.midi, e.t);
  }
  for (const m of [...open.keys()]) end(m, Math.max(p.duration, (open.get(m) ?? 0) + NOTE_DEFAULT_S));
  return out.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

/** One line about a play: "Mon 1 Dec 10:42 · 40 / 42 · 2 mistakes". */
export function playSummary(p: Play): string {
  const when = new Date(p.at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const bits = [when, `${p.reached} / ${p.steps}`];
  bits.push(p.mistakes ? `${p.mistakes} mistake${p.mistakes === 1 ? '' : 's'}` : 'no mistakes');
  if (p.missed) bits.push(`${p.missed} missed`);
  if (!p.finished) bits.push('stopped');
  return bits.join(' · ');
}
