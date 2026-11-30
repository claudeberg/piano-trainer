import { midiToFreq } from '../music/notes';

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
const ATTACK_S = 0.005;
const DECAY_TAU_S = 0.45;   // time constant of the natural decay while held
const RELEASE_TAU_S = 0.08; // time constant after the key is lifted
const MAX_LEN_S = 3;        // voice is stopped after this regardless
const PEAK_AT_100 = 0.2;    // per-voice peak gain at velocity 100; a 4-note chord stays under 1.0
const VELOCITY_REF = 100;   // the default velocity (touch keys)
/**
 * Harmonic amplitudes 1..16 (fundamental = 1): a strong 2nd-4th harmonic and a
 * steady roll-off, a rough piano-like envelope (assumed, not fitted to a
 * recording); Web Audio band-limits each note below Nyquist itself.
 */
const HARMONICS = [1, 0.7, 0.5, 0.45, 0.3, 0.25, 0.2, 0.15, 0.12, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02];

interface Voice { gain: GainNode; osc: OscillatorNode; }

export class Synth {
  private voices = new Map<number, Voice>();
  private out: GainNode;
  /** AudioContext time after which no voice is audible. */
  private quietAt = 0;
  private readonly wave: PeriodicWave;

  constructor(private readonly ctx: AudioContext) {
    this.out = ctx.createGain();
    // Fade the output in when the context starts: iOS can pop when output
    // jumps straight to full level as audio starts (time constant 15 ms: at
    // full level after ~75 ms).
    this.out.gain.setValueAtTime(0, ctx.currentTime);
    this.out.gain.setTargetAtTime(1, ctx.currentTime, 0.015);
    this.out.connect(ctx.destination);
    const imag = new Float32Array(HARMONICS.length + 1);
    HARMONICS.forEach((a, i) => (imag[i + 1] = a)); // sine terms; index 0 is DC
    this.wave = ctx.createPeriodicWave(new Float32Array(imag.length), imag); // normalised to peak 1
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

    const osc = this.ctx.createOscillator();
    osc.setPeriodicWave(this.wave);
    osc.frequency.value = f;
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + MAX_LEN_S);

    this.voices.set(midi, { gain, osc });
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
    try { v.osc.stop(end); } catch { /* already stopped */ }
  }
}
