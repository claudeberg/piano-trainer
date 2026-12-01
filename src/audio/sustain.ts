/**
 * Sustain pedal for the screen keys: decides when and how fast a released
 * key's note ends. The pedal is pressed from 0 (up) to 1 (all the way down),
 * so it can be half-pedalled like a piano's.
 *  - 'sustain': pressing lifts the damper (a piano's right pedal): released
 *    notes ring freely with the pedal down, die away faster the less it is
 *    pressed, and end as usual with it up.
 *  - 'mute': flipped: released notes ring freely with the pedal up, and the
 *    further it is pressed the faster they are cut; all the way: they end.
 * Damping 0 rings freely, 1 ends the note (a normal release); in between the
 * note dies away (see Synth.damp).
 * In mute mode the pedal also lowers the sustain of keys still held, to
 * 1 - depth of the sound's own (sounds that sustain only, see Synth.holdLevel).
 */
export type PedalMode = 'sustain' | 'mute';

export class SustainPedal {
  /** How far the pedal is pressed, 0 (up) .. 1 (down). */
  private depth = 0;
  private ringing = new Set<number>();
  /** Keys held down. */
  private held = new Set<number>();

  constructor(
    private mode: PedalMode,
    /** The note ends (a release). */
    private readonly end: (midi: number) => void,
    /** The released note rings on, damped by 0 (freely) .. <1 (see Synth.damp). */
    private readonly damp: (midi: number, amount: number) => void = () => {},
    /** A held key's sustain is at `level` of the sound's own, 0 .. 1 (see Synth.holdLevel). */
    private readonly hold: (midi: number, level: number) => void = () => {},
  ) {}

  /** Sustain of held keys, of the sound's own: lowered by the mute pedal, else 1. */
  get holdLevel(): number { return this.mode === 'mute' ? 1 - this.depth : 1; }

  /** How much released notes are damped: 0 rings freely, 1 ends them. */
  get damping(): number {
    return this.mode === 'sustain' ? 1 - this.depth : this.depth;
  }

  /** True while released keys ring on (fully, or dying away). */
  get sustaining(): boolean { return this.damping < 1; }

  setMode(mode: PedalMode): void {
    this.mode = mode;
    this.apply();
  }

  /** The pedal is pressed this far (0 up .. 1 down). */
  press(depth: number): void {
    this.depth = Math.max(0, Math.min(1, depth));
    this.apply();
  }

  /** A key goes down: a note of it still ringing ends first (the key is struck again). */
  keyDown(midi: number): void {
    if (this.ringing.delete(midi)) this.end(midi);
    this.held.add(midi);
  }

  /** The key's note has started: under the mute pedal its sustain is lowered from the start. */
  struck(midi: number): void {
    if (this.holdLevel < 1) this.hold(midi, this.holdLevel);
  }

  /** A key is released: its note ends now, or rings on, damped by the pedal. */
  keyUp(midi: number): void {
    this.held.delete(midi);
    if (!this.sustaining) { this.end(midi); return; }
    this.ringing.add(midi);
    this.damp(midi, this.damping);
  }

  private apply(): void {
    for (const m of this.held) this.hold(m, this.holdLevel);
    const ringing = [...this.ringing];
    if (!this.sustaining) {
      this.ringing.clear();
      for (const m of ringing) this.end(m);
      return;
    }
    for (const m of ringing) this.damp(m, this.damping);
  }
}
