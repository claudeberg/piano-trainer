import { GATE_THRESHOLD } from './model';

/**
 * Release fallback for the neural listener, relative to the room.
 *
 * The model's own silence gate releases every held key after 3.2 s below a
 * fixed peak-to-peak level, GATE_THRESHOLD (0.005, lowered so a quiet piano is
 * not lost). Room noise through an iPad microphone is above that level
 * (noise at -60 dBFS RMS = 0.001 has a peak-to-peak of ~0.008 over 320 ms), so
 * that gate never closes and a note the model holds after the piano has gone
 * quiet stays held. This releases such notes once the input has been within
 * QUIET_MARGIN of the room's own noise for QUIET_S.
 *
 * The room's noise floor is the quietest 320 ms block seen while no note was
 * held, over the last FLOOR_BLOCKS such blocks (blocks of digital silence,
 * e.g. while the microphone starts, are skipped). Until one is measured only
 * GATE_THRESHOLD applies.
 */

/** Block length: the model gate's window (5120 samples at 16 kHz). */
export const BLOCK_S = 0.32;
/** Noise-floor memory: ~10 s of note-free input. */
export const FLOOR_BLOCKS = 30;
/** Quiet = peak-to-peak below 2x (6 dB above) the room floor. Assumed, not measured on an iPad. */
export const QUIET_MARGIN = 2;
/** Quiet this long releases held notes (4 blocks = 1.28 s). Assumed: a note this close to the floor is inaudible. */
export const QUIET_S = 1;
/** Below this peak-to-peak a block is digital silence, not room noise. */
const DIGITAL_SILENCE = 1e-5;

export class QuietRelease {
  private readonly blockLen: number;
  private filled = 0;
  private mn = Infinity;
  private mx = -Infinity;
  /** Samples fed so far (the stream clock, at the input rate). */
  private samples = 0;
  private readonly floors: number[] = [];
  /** Stream time (s) when the current quiet stretch began; null when not quiet. */
  private quietSince: number | null = null;
  private quietBlocks = 0;
  private released = false;

  constructor(private readonly rate: number) {
    this.blockLen = Math.round(BLOCK_S * rate);
  }

  /** The room's noise floor (peak-to-peak), if measured. */
  get floor(): number | null {
    return this.floors.length ? Math.min(...this.floors) : null;
  }

  /** Peak-to-peak level below which the input counts as quiet. */
  get threshold(): number {
    const f = this.floor;
    return f === null ? GATE_THRESHOLD : Math.max(GATE_THRESHOLD, QUIET_MARGIN * f);
  }

  /**
   * Feed input. `holding`: the model holds at least one note. Returns the
   * stream time (s) at which the input went quiet when held notes should be
   * released now, else null. Once released, it fires again only after sound.
   */
  push(x: Float32Array, holding: boolean): number | null {
    let fire: number | null = null;
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      if (v < this.mn) this.mn = v;
      if (v > this.mx) this.mx = v;
      if (++this.filled < this.blockLen) continue;
      const start = (this.samples + i + 1 - this.blockLen) / this.rate;
      fire = this.block(this.mx - this.mn, start, holding) ?? fire;
      this.filled = 0;
      this.mn = Infinity;
      this.mx = -Infinity;
    }
    this.samples += x.length;
    return fire;
  }

  private block(pp: number, start: number, holding: boolean): number | null {
    if (pp < DIGITAL_SILENCE) return null;
    const quiet = pp < this.threshold;
    if (!holding) {
      this.floors.push(pp);
      if (this.floors.length > FLOOR_BLOCKS) this.floors.shift();
    }
    if (!quiet) {
      this.quietSince = null;
      this.quietBlocks = 0;
      this.released = false;
      return null;
    }
    this.quietSince ??= start;
    this.quietBlocks++;
    if (!holding || this.released || this.quietBlocks * BLOCK_S < QUIET_S) return null;
    this.released = true;
    return this.quietSince;
  }
}
