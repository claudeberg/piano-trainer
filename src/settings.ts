// Per-device settings in localStorage. Storage can be unavailable (private
// mode, embedded frames), so every access is guarded and falls back.
import type { Hand } from './music/score';
import { isValidRange } from './ui/layout';
import { DEFAULT_SOUND } from './audio/synth';
import type { PedalMode } from './audio/sustain';
import { DEFAULT_TIMING, WINDOW_CHOICES, SPEED_MIN, SPEED_MAX, type TimingOptions } from './timing';

export type HandChoice = 'L' | 'R' | 'LR';
/** What Record records: the on-screen keys, or a real piano through the microphone. */
export type RecordSource = 'keys' | 'mic';
/**
 * What listens to the piano (practice and recording): the built-in detector,
 * or piano-listener's neural model (a 54 MB download, see audio/neural/).
 */
export type ListenerChoice = 'builtin' | 'neural';

export interface Settings {
  songId: string;
  hands: HandChoice;
  ignoreOctave: boolean;
  recSource: RecordSource;
  /** Song editor: pressing keys (screen, or the piano while listening) adds notes at the green line. */
  addNotes: boolean;
  listener: ListenerChoice;
  /** Sound of the on-screen keyboard and playback: a built-in id or one of the user's instruments (checked by the caller). */
  sound: string;
  /** Early/late rules, timing window and speed (see timing.ts). */
  timing: TimingOptions;
  /**
   * Which timing defaults the stored timing was saved under. 2: early press
   * defaults to catch-up. Settings from before (no value) have the old
   * default "nothing" stored; it is read as catch-up once.
   */
  timingRev: number;
  /** Show early / on time / late on each counted note, and totals at the end. */
  timingMarks: boolean;
  /** Keyboard range: fitted to each song, or a fixed low..high (MIDI, inclusive). */
  keys: KeyRange;
  /**
   * Finger-sized keys: when the range has more white keys than fit at a fingertip's
   * width, show a window of it with a strip to move along (ui/keyWindow.ts).
   * Off: the whole range, however narrow the keys get. Practice and the editor alike.
   */
  fingerKeys: boolean;
  /**
   * Show the panel with the bend wheel and the pedal, left of the notes and
   * keys (default on). Stored as pedalsShown: the old pedalPanel value was
   * saved as off for everyone while off was the default, so it is not read.
   */
  pedalsShown: boolean;
  /** Pedal: hold to sustain, or notes sustain and holding it mutes (see audio/sustain.ts). */
  pedalMode: PedalMode;
}

export interface KeyRange { fit: boolean; low: number; high: number }

const KEY = 'piano-trainer.settings.v2';
/** See Settings.timingRev. */
const TIMING_REV = 2;
const TEMPLATES_KEY = 'piano-trainer.templates.v1';
const DEFAULTS: Settings = {
  songId: 'free', hands: 'LR', ignoreOctave: false, recSource: 'keys', addNotes: true, listener: 'builtin', sound: DEFAULT_SOUND,
  timing: { ...DEFAULT_TIMING }, timingRev: TIMING_REV, timingMarks: false,
  keys: { fit: true, low: 48, high: 83 }, // C3..B5 when first switched off "fit"
  fingerKeys: true,
  pedalsShown: true, pedalMode: 'sustain',
};

export function handsOf(c: HandChoice): Set<Hand> {
  return new Set(c === 'LR' ? ['L', 'R'] : [c]);
}

export function loadSettings(): Settings {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    return {
      songId: typeof p.songId === 'string' ? p.songId : DEFAULTS.songId,
      hands: p.hands === 'L' || p.hands === 'R' || p.hands === 'LR' ? p.hands : DEFAULTS.hands,
      ignoreOctave: typeof p.ignoreOctave === 'boolean' ? p.ignoreOctave : DEFAULTS.ignoreOctave,
      recSource: p.recSource === 'keys' || p.recSource === 'mic' ? p.recSource : DEFAULTS.recSource,
      addNotes: typeof p.addNotes === 'boolean' ? p.addNotes : DEFAULTS.addNotes,
      listener: p.listener === 'builtin' || p.listener === 'neural' ? p.listener : DEFAULTS.listener,
      sound: typeof p.sound === 'string' ? p.sound : DEFAULTS.sound,
      timing: loadTiming(p as Partial<Settings> & { catchUp?: unknown }),
      timingRev: TIMING_REV,
      timingMarks: typeof p.timingMarks === 'boolean' ? p.timingMarks : DEFAULTS.timingMarks,
      keys: p.keys && typeof p.keys.fit === 'boolean' && isValidRange(p.keys.low, p.keys.high)
        ? { fit: p.keys.fit, low: p.keys.low, high: p.keys.high }
        : { ...DEFAULTS.keys },
      fingerKeys: typeof p.fingerKeys === 'boolean' ? p.fingerKeys : DEFAULTS.fingerKeys,
      pedalsShown: typeof p.pedalsShown === 'boolean' ? p.pedalsShown : DEFAULTS.pedalsShown,
      pedalMode: p.pedalMode === 'sustain' || p.pedalMode === 'mute' ? p.pedalMode : DEFAULTS.pedalMode,
    };
  } catch {
    return { ...DEFAULTS, keys: { ...DEFAULTS.keys }, timing: { ...DEFAULT_TIMING } };
  }
}

function loadTiming(p: Partial<Settings> & { catchUp?: unknown }): TimingOptions {
  const t: Partial<TimingOptions> = p.timing ?? {};
  return {
    // The earlier "Catch up" checkbox maps onto early press = catch-up; "nothing" saved before
    // catch-up became the default (TIMING_REV 2) was that default, not a choice.
    early: t.early === 'nothing' && p.timingRev !== TIMING_REV ? DEFAULT_TIMING.early
      : t.early === 'nothing' || t.early === 'catchup' || t.early === 'miss' ? t.early
      : p.catchUp === true ? 'catchup' : DEFAULT_TIMING.early,
    late: t.late === 'wait' || t.late === 'wait1' || t.late === 'miss' ? t.late : DEFAULT_TIMING.late,
    windowS: (WINDOW_CHOICES as readonly number[]).includes(t.windowS as number) ? t.windowS! : DEFAULT_TIMING.windowS,
    speed: typeof t.speed === 'number' && t.speed >= SPEED_MIN && t.speed <= SPEED_MAX ? t.speed : DEFAULT_TIMING.speed,
  };
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not persisted */ }
}

/** Calibrated note templates, or null for the defaults. */
export function loadTemplates(): number[][] | null {
  try {
    const v = JSON.parse(localStorage.getItem(TEMPLATES_KEY) ?? 'null');
    return Array.isArray(v) && v.length === 88 ? v : null;
  } catch {
    return null;
  }
}

export function saveTemplates(rows: number[][] | null): void {
  try {
    if (rows) localStorage.setItem(TEMPLATES_KEY, JSON.stringify(rows.map((r) => r.map((x) => +x.toPrecision(3)))));
    else localStorage.removeItem(TEMPLATES_KEY);
  } catch { /* not persisted */ }
}
