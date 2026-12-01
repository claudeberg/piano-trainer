import { midiToFreq } from '../music/notes';
import { pianoSamples, loadPianoSamples, nearestSample } from './pianoSamples';

// Piano-ish voice for the on-screen keyboard: one oscillator with 16 harmonics
// and a percussive exponential decay.
//
// The harmonics matter for listening, not only for sound: the old voice (a sine
// plus a quiet triangle an octave up) was almost pure fundamental. Low pure
// sines cannot be told from their neighbours at the detector's resolution
// (semitones at C3 are ~8 Hz apart, FFT bins 10.8 Hz), and small speakers drop
// the fundamental altogether. Measured with the app's own detector on all 7
// songs, both hands (synth rendered offline, -70 dBFS noise): old voice 29/42
// Twinkle, 36/62 Ode, 18/47 Für Elise steps; this voice every step of every
// song, 0-1 false mistakes, and 0 through a 250 Hz high-pass (small speaker).
const PEAK_AT_100 = 0.2;    // per-voice peak gain at velocity 100; a 4-note chord stays under 1.0
export const VELOCITY_REF = 100;  // the default velocity (touch keys)
/** A held note of a sustaining sound is stopped after this regardless (s). */
const MAX_HELD_S = 30;

/**
 * A sound: harmonic amplitudes (1..n, fundamental = 1) and an envelope.
 * Decaying sounds fade while held (decayTauS); sustaining ones settle at
 * `sustain` x peak until released. All values are by ear, not fitted to
 * recordings of the instruments.
 */
export interface SoundDef {
  name: string;
  harmonics: number[];
  attackS: number;
  /** Time constant of the fall towards the sustain level while held. */
  decayTauS: number;
  /** Level held after the decay, 0..1 of peak (0: the note dies away). */
  sustain: number;
  /** Time constant after the key is lifted. */
  releaseTauS: number;
  /**
   * Sustain fade: seconds for a note held at its sustain level to die away to
   * silence (-60 dB), whether the key or the pedal holds it. Absent: it holds
   * until released.
   */
  fadeS?: number;
  /** Loudness relative to the piano at the same velocity (sustaining sounds are kept quieter). */
  level: number;
  /** Play the recorded piano (pianoSamples.ts); the harmonics above are used until it has loaded. */
  sampled?: boolean;
  /**
   * A resonant low-pass that opens after the attack (a "wah"): cutoff moves
   * from `from` to `to` times the note's frequency over `timeS`, with resonance `q`.
   */
  wah?: { from: number; to: number; timeS: number; q: number };
  /** Pitch vibrato: `cents` deep at `rateHz`, fading in after `delayS`. */
  vibrato?: { rateHz: number; cents: number; delayS: number };
}

/** Recorded piano: gain at velocity 100 (the samples are recorded loud; by ear, matched to the other sounds). */
const SAMPLE_GAIN_AT_100 = 0.6;

/**
 * Synthesised piano. Strong 2nd-4th harmonic and a steady roll-off. The harmonics matter for
 * listening, not only for sound: the old voice (a sine plus a quiet triangle
 * an octave up) was almost pure fundamental. Low pure sines cannot be told
 * from their neighbours at the detector's resolution (semitones at C3 are
 * ~8 Hz apart, FFT bins 10.8 Hz), and small speakers drop the fundamental
 * altogether. Measured with the app's own detector on all 7 songs, both
 * hands (synth rendered offline, -70 dBFS noise): old voice 29/42 Twinkle,
 * 36/62 Ode, 18/47 Für Elise steps; this voice every step of every song,
 * 0-1 false mistakes, and 0 through a 250 Hz high-pass (small speaker).
 */
const SYNTH_PIANO: SoundDef = {
  name: 'Synth piano',
  harmonics: [1, 0.7, 0.5, 0.45, 0.3, 0.25, 0.2, 0.15, 0.12, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02],
  attackS: 0.005, decayTauS: 0.45, sustain: 0, releaseTauS: 0.08, level: 1,
};

/** A level falls 60 dB in this many time constants (ln 1000). */
export const T60_TAUS = Math.log(1000);

export const SOUNDS = {
  /**
   * Recorded grand piano; the synthesised one plays until the recordings have
   * loaded. Release: damper time constant after the key is lifted (by ear).
   */
  piano: { ...SYNTH_PIANO, name: 'Piano', sampled: true, releaseTauS: 0.1 },
  synthpiano: SYNTH_PIANO,
  /** Mellow, bell-like: mostly fundamental with a bright 3rd and a little 2nd; rings longer. */
  epiano: {
    name: 'Electric piano',
    harmonics: [1, 0.25, 0.35, 0.08, 0.05, 0.03, 0.02],
    attackS: 0.004, decayTauS: 0.9, sustain: 0, releaseTauS: 0.12, level: 1,
  },
  /** Drawbar-style: octave, twelfth and fifteenth strong; holds at full level while the key is down. */
  organ: {
    name: 'Organ',
    harmonics: [1, 0.9, 0.6, 0.7, 0, 0.4, 0, 0.45, 0, 0, 0, 0.2],
    attackS: 0.01, decayTauS: 0.1, sustain: 1, releaseTauS: 0.04, level: 0.55,
  },
  /** Sawtooth-like (1/n) with a slow swell and release. */
  strings: {
    name: 'Strings',
    harmonics: Array.from({ length: 16 }, (_, i) => 1 / (i + 1)),
    attackS: 0.12, decayTauS: 0.6, sustain: 0.75, releaseTauS: 0.35, level: 0.6,
    fadeS: 12, // a bowed note held by the pedal does not ring forever
  },
  /** Bright and plucked: high harmonics nearly as strong as the low ones, quick decay. */
  harpsichord: {
    name: 'Harpsichord',
    harmonics: [1, 0.8, 0.9, 0.7, 0.75, 0.6, 0.55, 0.5, 0.45, 0.4, 0.35, 0.3, 0.25, 0.2, 0.18, 0.15],
    attackS: 0.002, decayTauS: 0.35, sustain: 0, releaseTauS: 0.05, level: 1,
  },
  /**
   * Handpan: three tuned partials per note, fundamental, octave and compound
   * fifth at 1:2:3 (handpan makers' three-partial model); a soft finger-strike
   * attack that swells in, a long ring, and no damper, so a lifted finger lets
   * it ring on. Partial levels and times by ear.
   */
  handpan: {
    name: 'Handpan',
    harmonics: [1, 0.55, 0.3],
    // T60 = 6.9 x tau: ~7 s ringing, ~5 s after the finger lifts (was 1.6 / 1.2 s:
    // ~11 s / ~8 s, reported as too long).
    attackS: 0.015, decayTauS: 1.0, sustain: 0, releaseTauS: 0.7, level: 1,
  },
  /**
   * Otamatone: a square-like drive with a narrow duty cycle (a reverse-
   * engineered drive signal: square-like, duty changing with pitch) heard
   * through a squeezable "mouth" that goes from "woo" to "wah" as it opens,
   * and the stem shaken for vibrato (Wikipedia; the maker's manual). Here every
   * note opens the mouth once and gets a delayed vibrato. Pulse duty 0.3:
   * harmonic n at |sin(0.3 n pi)| / n.
   */
  otamatone: {
    name: 'Otamatone',
    harmonics: Array.from({ length: 16 }, (_, i) => Math.abs(Math.sin(0.3 * (i + 1) * Math.PI)) / (i + 1)),
    attackS: 0.01, decayTauS: 0.1, sustain: 1, releaseTauS: 0.03, level: 0.4,
    wah: { from: 1.2, to: 6, timeS: 0.15, q: 6 },
    vibrato: { rateHz: 6, cents: 30, delayS: 0.25 },
    fadeS: 8,
  },
  /**
   * Stylophone: one raw, buzzy oscillator (the original's relaxation
   * oscillator; later models a square wave), on while the stylus touches,
   * off at once when lifted. Harmonics of an equal sawtooth/square mix
   * (odd 1/n, even 0.5/n). No vibrato: the original's 8 Hz vibrato was a switch.
   */
  stylophone: {
    name: 'Stylophone',
    harmonics: Array.from({ length: 16 }, (_, i) => ((i + 1) % 2 ? 1 : 0.5) / (i + 1)),
    attackS: 0.002, decayTauS: 0.05, sustain: 1, releaseTauS: 0.01, level: 0.45,
    fadeS: 8,
  },
} satisfies Record<string, SoundDef>;

export type SoundId = keyof typeof SOUNDS;
export const DEFAULT_SOUND: SoundId = 'piano';

/** A built-in sound by id, if it is one. */
export function builtInSound(id: string): SoundDef | undefined {
  return Object.prototype.hasOwnProperty.call(SOUNDS, id) ? SOUNDS[id as SoundId] : undefined;
}

interface Voice {
  gain: GainNode;
  osc: AudioScheduledSourceNode;
  sustaining: boolean;
  release: number;
  /** Recorded piano: playback rate of the unbent note (pitch bend scales it). */
  rate?: number;
  /** The note's own bend (semitones), from sliding on its key; the wheel adds to it. */
  bend: number;
  /** Context time after which the note is inaudible if not released (Infinity: sounds until released). */
  until: number;
  /** Synthesised note: its envelope, so a release starts from the level it is at (see envelopeAt). */
  env?: Envelope;
  /** Half-pedal damping after the envelope (gain 1 while not damped), and how it is falling (see dampAt). */
  damper: GainNode;
  damp: Damp;
}

/** A damper's level: d0 at context time t0, heading for `to` with time constant tau (Infinity: held at d0). */
export interface Damp { d0: number; t0: number; tau: number; to: number }
/** The damper's level at time t (computed: AudioParam.value is unreliable under automation, see envelopeAt). */
export function dampAt(d: Damp, t: number): number {
  return Number.isFinite(d.tau) ? d.to + (d.d0 - d.to) * Math.exp(-Math.max(0, t - d.t0) / d.tau) : d.d0;
}
/**
 * Half-pedal: a released note damped by `amount` dies away with a time constant
 * from DAMP_FREE_X x its release (barely damped) down to its release (fully
 * damped), geometrically. 0: rings freely. By ear, not measured on a piano.
 */
export const DAMP_FREE_X = 40;
export function dampTau(release: number, amount: number): number {
  return amount <= 0 ? Infinity : release * DAMP_FREE_X ** (1 - Math.min(1, amount));
}
/** Vibrato pedal: rate (Hz) and pitch swing at full press (cents each way). By ear. */
export const VIBRATO_HZ = 5.5;
export const VIBRATO_MAX_CENTS = 50;
/** Wah pedal: a resonant peak swept from heel (top) to toe (bottom), like a guitar wah (sweep range assumed, by ear). */
export const WAH_LOW_HZ = 350;
export const WAH_HIGH_HZ = 2200;
const WAH_Q = 4;
const WAH_GAIN_DB = 15;
/** Pedal changes glide with this time constant (s), so a moving finger does not click. */
const PEDAL_TAU_S = 0.02;
/** Peak frequency of the wah at pedal position 0..1 (logarithmic sweep). */
export function wahHz(pos: number): number {
  return WAH_LOW_HZ * (WAH_HIGH_HZ / WAH_LOW_HZ) ** Math.max(0, Math.min(1, pos));
}

/** A synthesised note's gain schedule: linear attack to `peak`, then exponential decay towards `peak * sustain`. */
export interface Envelope { t0: number; attackS: number; peak: number; sustain: number; decayTauS: number }

/**
 * Gain of an envelope at context time t, worked out from its schedule. A
 * release starts from this, not from AudioParam.value: that is only the value
 * at the last rendered block, and a browser that does not keep it up to date
 * with automation would make the release start from a wrong level (a jump: a pop).
 */
export function envelopeAt(e: Envelope, t: number): number {
  const dt = t - e.t0;
  if (dt <= 0) return 0;
  if (dt < e.attackS) return e.peak * (dt / e.attackS);
  const floor = e.peak * e.sustain;
  return floor + (e.peak - floor) * Math.exp(-(dt - e.attackS) / e.decayTauS);
}
/** Time constant of pitch-bend changes: follows the finger without zipper noise (s). */
const BEND_TAU_S = 0.01;

export class Synth {
  private voices = new Map<number, Voice>();
  /** Released notes still fading out: the wheel bends them too (it bends everything sounding, as on a synth). */
  private fading = new Set<Voice>();
  private out: GainNode;
  /** AudioContext time after which no voice is audible. */
  private quietAt = 0;
  private sound: SoundDef = SOUNDS[DEFAULT_SOUND];
  private wave!: PeriodicWave;
  /** Pitch-wheel bend (semitones) applied to every note on top of its own. */
  private wheel = 0;
  /** Wah pedal: a peaking filter on the output (0 dB, i.e. transparent, while the pedal is up). */
  private readonly wah: BiquadFilterNode;
  /** Vibrato pedal: an LFO into every note's detune, scaled by the pedal (0 while up). */
  private readonly vib: GainNode;

  constructor(private readonly ctx: AudioContext) {
    this.out = ctx.createGain();
    this.wah = ctx.createBiquadFilter();
    this.wah.type = 'peaking';
    this.wah.Q.value = WAH_Q;
    this.wah.gain.value = 0;
    this.wah.frequency.value = WAH_LOW_HZ;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = VIBRATO_HZ;
    this.vib = ctx.createGain();
    this.vib.gain.value = 0;
    lfo.connect(this.vib);
    lfo.start();
    // Fade the output in when the context starts: iOS can pop when output
    // jumps straight to full level as audio starts (time constant 15 ms: at
    // full level after ~75 ms).
    this.out.gain.setValueAtTime(0, ctx.currentTime);
    this.out.gain.setTargetAtTime(1, ctx.currentTime, 0.015);
    this.out.connect(this.wah).connect(ctx.destination);
    this.setSound(SOUNDS[DEFAULT_SOUND]);
  }

  /** Wah pedal at position 0 (top, heel) .. 1 (bottom, toe); null: pedal up (no wah). */
  setWah(pos: number | null): void {
    const t = this.ctx.currentTime;
    this.wah.gain.setTargetAtTime(pos === null ? 0 : WAH_GAIN_DB, t, PEDAL_TAU_S);
    if (pos !== null) this.wah.frequency.setTargetAtTime(wahHz(pos), t, PEDAL_TAU_S);
  }

  /** Vibrato pedal: 0 (none) .. 1 (VIBRATO_MAX_CENTS each way), on every note. */
  setVibrato(amount: number): void {
    this.vib.gain.setTargetAtTime(Math.max(0, Math.min(1, amount)) * VIBRATO_MAX_CENTS, this.ctx.currentTime, PEDAL_TAU_S);
  }

  /** A note's pitch follows the vibrato pedal while it sounds. */
  private vibrate(detune: AudioParam | undefined, src: AudioScheduledSourceNode): void {
    if (!detune) return; // a browser without detune on recorded sources: no vibrato on those (assumed rare)
    this.vib.connect(detune);
    src.addEventListener('ended', () => { try { this.vib.disconnect(detune); } catch { /* already */ } });
  }

  /** A damper node after a note's gain: 1 until a half-pedal damps it. */
  private damperAfter(gain: GainNode): GainNode {
    const d = this.ctx.createGain();
    d.gain.value = 1;
    gain.connect(d);
    return d;
  }

  /**
   * Half-pedal: the released note `midi` rings on, damped by `amount` (0: rings
   * freely; toward 1: dies away almost as fast as a release, see dampTau). A
   * full damp is a release (noteOff), decided by the pedal.
   */
  damp(midi: number, amount: number): void {
    const v = this.voices.get(midi);
    if (!v) return;
    this.damperTo(v, 0, dampTau(v.release, amount));
  }

  /**
   * Mute pedal on a held note of a sound that sustains (organ, strings...): its
   * sustain is lowered to `level` (1: as the sound has it, 0: none, so it dies
   * away like a piano note), gliding there at the sound's own decay rate, and
   * back up when the pedal lifts. Held notes of decaying sounds are left alone
   * (a piano's damper does not touch a held key).
   */
  holdLevel(midi: number, level: number): void {
    const v = this.voices.get(midi);
    if (!v?.sustaining) return;
    if (level >= 1 && v.damp.to === 1) return; // never lowered: nothing to bring back
    this.damperTo(v, Math.max(0, Math.min(1, level)), v.env?.decayTauS ?? v.release);
  }

  /** Move a voice's damper toward `to` with time constant tau (Infinity: hold where it is). */
  private damperTo(v: Voice, to: number, tau: number): void {
    if (tau === v.damp.tau && to === v.damp.to) return;
    const t = this.ctx.currentTime;
    const now = dampAt(v.damp, t);
    v.damper.gain.cancelScheduledValues(t);
    v.damper.gain.setValueAtTime(now, t);
    if (Number.isFinite(tau)) v.damper.gain.setTargetAtTime(to, t, tau);
    v.damp = { d0: now, t0: t, tau, to };
  }

  /** Sound for notes started from now on (sounding notes keep theirs). */
  setSound(def: SoundDef): void {
    this.sound = def;
    if (this.sound.sampled) void loadPianoSamples(this.ctx).catch(() => { /* keeps the synthesised voice */ });
    const h = this.sound.harmonics;
    const imag = new Float32Array(h.length + 1);
    h.forEach((a, i) => (imag[i + 1] = a)); // sine terms; index 0 is DC
    this.wave = this.ctx.createPeriodicWave(new Float32Array(imag.length), imag); // normalised to peak 1
  }

  /** True while any voice may still be audible (used to mute the mic against our own sound). */
  isSounding(): boolean {
    if (this.ctx.currentTime < this.quietAt) return true;
    for (const v of this.voices.values()) if (v.sustaining) return true; // held organ/strings note
    return false;
  }

  /**
   * Velocity to amplitude: gain ∝ (velocity/127)², i.e. 40·log10(v/127) dB, the
   * curve of the MIDI DLS Level 1 spec (assumed; any monotonic curve would do here).
   */
  noteOn(midi: number, velocity = VELOCITY_REF): void {
    // Not allowed to sound: the context is not running and this press is no user gesture to start it
    // (iOS: a finger going down before the first finished tap). Kept, to be played once it can (see
    // takeUnheard). A press that is a gesture (a mouse click on a Mac) starts the context and sounds
    // by itself, so it is not kept: kept, it was played a second time.
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (this.ctx.state !== 'running' && !activation?.isActive) this.unheard.push({ midi, velocity, at: performance.now() });
    this.noteOff(midi);
    const samples = this.sound.sampled ? pianoSamples() : null;
    if (samples) { this.sampleOn(samples, midi, velocity); return; }
    const snd = this.sound;
    const peak = PEAK_AT_100 * snd.level * (velocity / VELOCITY_REF) ** 2;
    const t = this.ctx.currentTime;
    const f = midiToFreq(midi);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(peak, t + snd.attackS);
    gain.gain.setTargetAtTime(peak * snd.sustain, t + snd.attackS, snd.decayTauS);
    const damper = this.damperAfter(gain);
    const faded = this.fade(damper, t + snd.attackS);

    const osc = this.ctx.createOscillator();
    osc.setPeriodicWave(this.wave);
    osc.frequency.value = f;
    // Decaying sounds are inaudible after ~5 time constants (-43 dB); sustaining ones stop on
    // release, or when faded out.
    const len = Math.min(snd.sustain > 0 ? MAX_HELD_S : snd.attackS + 5 * snd.decayTauS, faded ? snd.attackS + snd.fadeS! : Infinity);
    const holds = snd.sustain > 0 && !faded;
    if (snd.wah) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = snd.wah.q;
      lp.frequency.setValueAtTime(f * snd.wah.from, t);
      lp.frequency.linearRampToValueAtTime(f * snd.wah.to, t + snd.wah.timeS);
      osc.connect(lp).connect(gain);
    } else {
      osc.connect(gain);
    }
    if (snd.vibrato) {
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = snd.vibrato.rateHz;
      const depth = this.ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(0, t + snd.vibrato.delayS);
      depth.gain.linearRampToValueAtTime(snd.vibrato.cents, t + snd.vibrato.delayS + 0.2);
      lfo.connect(depth).connect(osc.detune);
      lfo.start(t);
      osc.addEventListener('ended', () => lfo.stop());
    }
    osc.detune.value = this.wheel * 100;
    this.vibrate(osc.detune, osc);
    osc.start(t);
    osc.stop(t + len);

    const env: Envelope = { t0: t, attackS: snd.attackS, peak, sustain: snd.sustain, decayTauS: snd.decayTauS };
    this.voices.set(midi, { gain, osc, sustaining: holds, release: snd.releaseTauS, bend: 0, until: holds ? Infinity : t + len, env, damper, damp: { d0: 1, t0: t, tau: Infinity, to: 1 } });
    if (!holds) this.quietAt = Math.max(this.quietAt, t + len); // holding: counted while held, then from release
  }

  private sampleOn(samples: Map<number, AudioBuffer>, midi: number, velocity: number): void {
    const t = this.ctx.currentTime;
    const s = nearestSample(midi);
    const src = this.ctx.createBufferSource();
    src.buffer = samples.get(s)!;
    const rate = 2 ** ((midi - s) / 12);
    src.playbackRate.value = rate * 2 ** (this.wheel / 12);
    const gain = this.ctx.createGain();
    gain.gain.value = SAMPLE_GAIN_AT_100 * this.sound.level * (velocity / VELOCITY_REF) ** 2;
    src.connect(gain);
    const damper = this.damperAfter(gain);
    const faded = this.fade(damper, t);
    this.vibrate(src.detune, src);
    src.start(t);
    const until = t + Math.min(src.buffer.duration / src.playbackRate.value, faded ? this.sound.fadeS! : Infinity);
    if (faded) src.stop(until);
    this.voices.set(midi, { gain, osc: src, sustaining: false, release: this.sound.releaseTauS, rate, bend: 0, until, damper, damp: { d0: 1, t0: t, tau: Infinity, to: 1 } });
    this.quietAt = Math.max(this.quietAt, until);
  }

  /**
   * Route a voice to the output, through a sustain fade from `from` if the
   * sound has one (its own gain node, so a release still ramps the voice's).
   * True if faded.
   */
  private fade(voice: GainNode, from: number): boolean {
    const fadeS = this.sound.fadeS;
    if (fadeS === undefined) { voice.connect(this.out); return false; }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(1, from);
    g.gain.setTargetAtTime(0, from, fadeS / T60_TAUS);
    voice.connect(g).connect(this.out);
    return true;
  }

  /** Bend a sounding note by `semitones` (0 = back to its pitch); the wheel adds to it. */
  bend(midi: number, semitones: number): void {
    const v = this.voices.get(midi);
    if (!v) return;
    v.bend = semitones;
    this.retune(v);
  }

  /** Pitch wheel: bends every note, sounding and new, by `semitones` on top of its own bend. */
  setWheel(semitones: number): void {
    this.wheel = semitones;
    for (const v of this.voices.values()) this.retune(v);
    for (const v of this.fading) this.retune(v);
  }

  private retune(v: Voice): void {
    const t = this.ctx.currentTime, st = v.bend + this.wheel;
    if (v.osc instanceof OscillatorNode) v.osc.detune.setTargetAtTime(st * 100, t, BEND_TAU_S);
    else if (v.osc instanceof AudioBufferSourceNode && v.rate) v.osc.playbackRate.setTargetAtTime(v.rate * 2 ** (st / 12), t, BEND_TAU_S);
  }

  /** Seconds until a sounding note dies away if not released (Infinity: it sounds until released; 0: not sounding). */
  ringsFor(midi: number): number {
    const v = this.voices.get(midi);
    if (!v) return 0;
    const t = this.ctx.currentTime;
    // Damped by a half-pedal: inaudible after ~5 of its time constants (-43 dB).
    const damped = Number.isFinite(v.damp.tau) ? v.damp.t0 + 5 * v.damp.tau : Infinity;
    return Math.max(0, Math.min(v.until, damped) - t);
  }

  /** Notes played while the context could not sound (and when, performance.now() ms). */
  private unheard: { midi: number; velocity: number; at: number }[] = [];

  /** The notes played while the context could not sound, since the last call. */
  takeUnheard(): { midi: number; velocity: number; at: number }[] {
    const u = this.unheard;
    this.unheard = [];
    return u;
  }

  noteOff(midi: number): void {
    const v = this.voices.get(midi);
    if (!v) return;
    this.voices.delete(midi);
    const t = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    // Synthesised: from the envelope's level now; recorded piano: its gain is constant.
    v.gain.gain.setValueAtTime(v.env ? envelopeAt(v.env, t) : v.gain.gain.value, t);
    v.gain.gain.setTargetAtTime(0, t, v.release);
    const end = t + 5 * v.release;
    try { v.osc.stop(end); } catch { /* already stopped */ }
    this.quietAt = Math.max(this.quietAt, end);
    if (v.until > t) { // still sounding (not already died away on its own)
      this.fading.add(v);
      v.osc.addEventListener('ended', () => this.fading.delete(v));
    }
  }
}
