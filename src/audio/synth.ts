import { midiToFreq } from '../music/notes';

// Minimal piano-ish voice for the on-screen keyboard: a sine fundamental plus
// a quieter triangle an octave up, with a percussive exponential decay.
const ATTACK_S = 0.005;
const DECAY_TAU_S = 0.45;   // time constant of the natural decay while held
const RELEASE_TAU_S = 0.08; // time constant after the key is lifted
const MAX_LEN_S = 3;        // voice is stopped after this regardless
const PEAK_AT_100 = 0.2;    // per-voice peak gain at velocity 100; a 4-note chord stays under 1.0
const VELOCITY_REF = 100;   // the default velocity (touch keys)

interface Voice { gain: GainNode; oscs: OscillatorNode[]; }

export class Synth {
  private voices = new Map<number, Voice>();
  private out: GainNode;
  /** AudioContext time after which no voice is audible. */
  private quietAt = 0;

  constructor(private readonly ctx: AudioContext) {
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(ctx.destination);
  }

  /** True while any voice may still be audible (used to mute the mic against our own sound). */
  isSounding(): boolean {
    return this.ctx.currentTime < this.quietAt;
  }

  /**
   * Velocity to amplitude: gain ∝ (velocity/127)², i.e. 40·log10(v/127) dB, the
   * curve of the MIDI DLS Level 1 spec (assumed; any monotonic curve would do here).
   */
  noteOn(midi: number, velocity = VELOCITY_REF): void {
    this.noteOff(midi);
    const peak = PEAK_AT_100 * (velocity / VELOCITY_REF) ** 2;
    const t = this.ctx.currentTime;
    const f = midiToFreq(midi);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(peak, t + ATTACK_S);
    gain.gain.setTargetAtTime(0, t + ATTACK_S, DECAY_TAU_S);
    gain.connect(this.out);

    const o1 = this.ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.value = f;
    const o2 = this.ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = 2 * f;
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.3;
    o1.connect(gain);
    o2.connect(g2).connect(gain);
    for (const o of [o1, o2]) { o.start(t); o.stop(t + MAX_LEN_S); }

    this.voices.set(midi, { gain, oscs: [o1, o2] });
    // ~5 time constants = -43 dB, treated as inaudible.
    this.quietAt = Math.max(this.quietAt, t + Math.min(MAX_LEN_S, 5 * DECAY_TAU_S));
  }

  noteOff(midi: number): void {
    const v = this.voices.get(midi);
    if (!v) return;
    this.voices.delete(midi);
    const t = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setValueAtTime(v.gain.gain.value, t);
    v.gain.gain.setTargetAtTime(0, t, RELEASE_TAU_S);
    const end = t + 5 * RELEASE_TAU_S;
    for (const o of v.oscs) { try { o.stop(end); } catch { /* already stopped */ } }
  }
}
