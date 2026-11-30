// The user's own instruments (built in the instrument builder), kept on the
// device like their songs. Each is a full SoundDef, validated on load so a
// damaged or older entry is dropped rather than played.
import type { SoundDef } from './synth';

export interface UserInstrument { id: string; def: SoundDef }

const KEY = 'piano-trainer.instruments.v1';

/** Harmonics the builder edits (the built-in sounds use at most 16). */
export const HARMONICS = 16;

/**
 * Ranges the builder offers; a stored value outside them is rejected.
 * Times are seconds; decay and release are time constants.
 */
export const LIMITS = {
  attackS: [0.001, 2],
  decayTauS: [0.003, 2],
  sustain: [0, 1],
  fadeS: [0.3, 30],
  releaseTauS: [0.001, 2],
  level: [0, 1.5],
  wahFrom: [0.5, 16], wahTo: [0.5, 16], wahTimeS: [0.01, 2], wahQ: [0.5, 20],
  vibRateHz: [0.5, 12], vibCents: [0, 100], vibDelayS: [0, 2],
} as const satisfies Record<string, readonly [number, number]>;

const inRange = (v: unknown, [lo, hi]: readonly [number, number]) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function validSoundDef(d: unknown): d is SoundDef {
  if (!d || typeof d !== 'object') return false;
  const s = d as Partial<SoundDef>;
  if (typeof s.name !== 'string' || !s.name.trim() || s.name.length > 60) return false;
  if (!Array.isArray(s.harmonics) || s.harmonics.length < 1 || s.harmonics.length > HARMONICS) return false;
  if (!s.harmonics.every((h) => inRange(h, [0, 1]))) return false;
  if (!s.harmonics.some((h) => h > 0) && !s.sampled) return false; // silent
  if (!inRange(s.attackS, LIMITS.attackS) || !inRange(s.decayTauS, LIMITS.decayTauS)) return false;
  if (!inRange(s.sustain, LIMITS.sustain) || !inRange(s.releaseTauS, LIMITS.releaseTauS) || !inRange(s.level, LIMITS.level)) return false;
  if (s.fadeS !== undefined && !inRange(s.fadeS, LIMITS.fadeS)) return false;
  if (s.sampled !== undefined && typeof s.sampled !== 'boolean') return false;
  if (s.wah !== undefined && !(inRange(s.wah?.from, LIMITS.wahFrom) && inRange(s.wah?.to, LIMITS.wahTo)
    && inRange(s.wah?.timeS, LIMITS.wahTimeS) && inRange(s.wah?.q, LIMITS.wahQ))) return false;
  if (s.vibrato !== undefined && !(inRange(s.vibrato?.rateHz, LIMITS.vibRateHz) && inRange(s.vibrato?.cents, LIMITS.vibCents)
    && inRange(s.vibrato?.delayS, LIMITS.vibDelayS))) return false;
  return true;
}

/** Valid instruments from stored JSON (anything else is dropped). */
export function parseInstruments(v: unknown): UserInstrument[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is UserInstrument => !!x && typeof x === 'object'
    && typeof (x as UserInstrument).id === 'string' && (x as UserInstrument).id.startsWith('inst-')
    && validSoundDef((x as UserInstrument).def));
}

export function loadInstruments(): UserInstrument[] {
  try {
    return parseInstruments(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return [];
  }
}

/** False if they could not be stored (quota, private mode). */
export function saveInstruments(list: readonly UserInstrument[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function newInstrumentId(): string {
  return `inst-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** A deep copy, for editing without touching the original (built-in sounds are shared). */
export function cloneSound(d: SoundDef): SoundDef {
  return JSON.parse(JSON.stringify(d)) as SoundDef;
}
