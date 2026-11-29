import { freqToMidiFloat } from '../music/notes';

/**
 * Turns a stream of per-frame (level, pitch) measurements into discrete
 * "note played" events.
 *
 * The hard case is a repeated note (C4 C4): pitch never changes, so a new
 * strike is recognised only by a rise in level (an onset). A different note
 * can also be recognised by a change in stable pitch alone, which covers
 * legato playing where the onset is masked by the previous note's sustain.
 *
 * All thresholds are time-based so behaviour is the same at 60 Hz and
 * 120 Hz (ProMotion) frame rates.
 */
export interface TrackerConfig {
  /** Absolute minimum RMS treated as sound. Full scale = 1.0. */
  minGate: number;
  /** Upper clamp on the gate so a long loud passage cannot deafen the tracker. */
  maxGate: number;
  /** Gate = clamp(noiseFloor * gateOverFloor, minGate, maxGate). */
  gateOverFloor: number;
  /** Noise floor = minimum level seen over this window (ms). */
  floorWindowMs: number;
  /** Onset when level exceeds this multiple of the reference level. */
  onsetRatio: number;
  /**
   * Reference = minimum level over frames aged [onsetMinAgeMs, onsetLookbackMs].
   * Requiring the rise to happen within this short span separates a hammer
   * attack (rises in < 10 ms) from slow amplitude beating (hundreds of ms).
   */
  onsetMinAgeMs: number;
  onsetLookbackMs: number;
  /** After an onset, further onsets are ignored for this long (ms). */
  refractoryMs: number;
  /** A pitch must hold on one semitone for this long (ms) to count. */
  stableMs: number;
  /** An onset with no stable pitch within this time is dropped (ms). */
  armTimeoutMs: number;
  /** Max deviation from the nearest semitone, in cents, to accept a frame. */
  maxCents: number;
  /** Stability multiplier for pitch changes that arrive without an onset. */
  noOnsetStableFactor: number;
}

/** Intervals (semitones) at which a decaying note's detected pitch may jump. */
const HARMONIC_JUMPS = new Set([12, 19, 24]);

function isHarmonicJump(a: number, b: number | null): boolean {
  return b !== null && HARMONIC_JUMPS.has(Math.abs(a - b));
}

export const DEFAULT_TRACKER_CONFIG: TrackerConfig = {
  minGate: 0.004,
  maxGate: 0.015,
  gateOverFloor: 3,
  floorWindowMs: 2000,
  onsetRatio: 1.3,
  onsetMinAgeMs: 20,
  onsetLookbackMs: 60,
  refractoryMs: 120,
  stableMs: 40,
  armTimeoutMs: 350,
  maxCents: 40,
  noOnsetStableFactor: 3,
};

export interface Frame {
  /** Timestamp in ms (monotonic). */
  t: number;
  /** RMS level of the full analysis window (used for gating). */
  level: number;
  /**
   * RMS of only the newest ~10 ms of the window (used for onsets). A short
   * window reacts to a hammer attack within one frame, while slow beating
   * between a note's strings barely moves it. Defaults to `level`.
   */
  onsetLevel?: number;
  /** Detected fundamental in Hz, or null if aperiodic. */
  freq: number | null;
}

export interface FrameInfo {
  /** Nearest MIDI note of this frame's pitch, if any passed the gate. */
  midi: number | null;
  /** Deviation from that note in cents (-50..50). */
  cents: number;
  /** Current gate level, for metering. */
  gate: number;
  /** A note event emitted on this frame, if any. */
  event: number | null;
}

export class NoteTracker {
  private cfg: TrackerConfig;
  private history: { t: number; level: number }[] = [];
  private floorHist: { t: number; level: number }[] = [];
  private onsetCond = false;
  private lastOnsetT = -Infinity;
  private armedAt: number | null = null;
  private candidate: number | null = null;
  private candidateSince = 0;
  private candidateFrames = 0;
  private lastEmitted: number | null = null;

  constructor(cfg: Partial<TrackerConfig> = {}) {
    this.cfg = { ...DEFAULT_TRACKER_CONFIG, ...cfg };
  }

  reset(): void {
    this.history = [];
    this.floorHist = [];
    this.onsetCond = false;
    this.lastOnsetT = -Infinity;
    this.armedAt = null;
    this.candidate = null;
    this.candidateFrames = 0;
    this.lastEmitted = null;
  }

  process(f: Frame): FrameInfo {
    const c = this.cfg;

    // Noise floor by minimum statistics: the quietest frame in the last
    // floorWindowMs. Monotonic deque keeps this O(1) amortised.
    const fh = this.floorHist;
    while (fh.length && fh[fh.length - 1].level >= f.level) fh.pop();
    fh.push({ t: f.t, level: f.level });
    while (f.t - fh[0].t > c.floorWindowMs) fh.shift();
    const noiseFloor = fh[0].level;
    const gate = Math.min(c.maxGate, Math.max(c.minGate, noiseFloor * c.gateOverFloor));

    // Onset: rising edge of (level > gate && level > ratio * recent minimum).
    const ol = f.onsetLevel ?? f.level;
    let recentMin = Infinity;
    for (const h of this.history) {
      const age = f.t - h.t;
      if (age >= c.onsetMinAgeMs && age <= c.onsetLookbackMs) recentMin = Math.min(recentMin, h.level);
    }
    this.history.push({ t: f.t, level: ol });
    while (this.history.length && f.t - this.history[0].t > c.onsetLookbackMs) this.history.shift();

    const cond = ol > gate && recentMin !== Infinity && ol > c.onsetRatio * recentMin;
    if (cond && !this.onsetCond && f.t - this.lastOnsetT >= c.refractoryMs) {
      this.lastOnsetT = f.t;
      this.armedAt = f.t;
      this.candidate = null;
      this.candidateFrames = 0;
    }
    this.onsetCond = cond;

    if (this.armedAt !== null && f.t - this.armedAt > c.armTimeoutMs) this.armedAt = null;

    // Pitch quantisation.
    let midi: number | null = null;
    let cents = 0;
    if (f.level > gate && f.freq !== null && f.freq > 0) {
      const m = freqToMidiFloat(f.freq);
      const rounded = Math.round(m);
      cents = (m - rounded) * 100;
      if (Math.abs(cents) <= c.maxCents) midi = rounded;
    }
    // Note: lastEmitted is deliberately NOT cleared on silence. A note
    // played after silence always produces an onset, while clearing it
    // would re-trigger a decaying note that wobbles around the gate.

    // Stability tracking.
    if (midi === null) {
      this.candidate = null;
      this.candidateFrames = 0;
    } else if (midi !== this.candidate) {
      this.candidate = midi;
      this.candidateSince = f.t;
      this.candidateFrames = 1;
    } else {
      this.candidateFrames++;
    }

    let event: number | null = null;
    const stable =
      this.candidate !== null &&
      this.candidateFrames >= 2 &&
      f.t - this.candidateSince >= c.stableMs;
    if (stable) {
      const armed = this.armedAt !== null;
      // Without an onset, a pitch change is accepted only if it holds longer
      // and is not a harmonic of the previous note: during decay, detectors
      // commonly jump an octave (or octave + fifth) on the same string.
      const changed =
        this.candidate !== this.lastEmitted &&
        f.t - this.candidateSince >= c.stableMs * c.noOnsetStableFactor &&
        !isHarmonicJump(this.candidate!, this.lastEmitted);
      if (armed || changed) {
        event = this.candidate;
        this.lastEmitted = this.candidate;
        this.armedAt = null;
      }
    }

    return { midi, cents, gate, event };
  }
}
