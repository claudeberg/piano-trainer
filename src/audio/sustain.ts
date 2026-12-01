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
 */
export type PedalMode = 'sustain' | 'mute';

export class SustainPedal {
  /** How far the pedal is pressed, 0 (up) .. 1 (down). */
  private depth = 0;
  private ringing = new Set<number>();

  constructor(
    private mode: PedalMode,
    /** The note ends (a release). */
    private readonly end: (midi: number) => void,
    /** The released note rings on, damped by 0 (freely) .. <1 (see Synth.damp). */
    private readonly damp: (midi: number, amount: number) => void = () => {},
  ) {}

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
  }

  /** A key is released: its note ends now, or rings on, damped by the pedal. */
  keyUp(midi: number): void {
    if (!this.sustaining) { this.end(midi); return; }
    this.ringing.add(midi);
    this.damp(midi, this.damping);
  }

  private apply(): void {
    const ringing = [...this.ringing];
    if (!this.sustaining) {
      this.ringing.clear();
      for (const m of ringing) this.end(m);
      return;
    }
    for (const m of ringing) this.damp(m, this.damping);
  }
}
