/**
 * Sustain pedal for the screen keys: decides when a released key's note
 * really ends. While the damper is up, released keys keep ringing; when it
 * comes down, every ringing note ends.
 *  - 'sustain': pressing the pedal lifts the damper (a piano's right pedal).
 *  - 'mute': flipped, the damper is up unless the pedal is pressed, so notes
 *    ring after release by default and pressing the pedal cuts them.
 */
export type PedalMode = 'sustain' | 'mute';

export class SustainPedal {
  private pressed = false;
  private ringing = new Set<number>();

  constructor(private mode: PedalMode, private readonly end: (midi: number) => void) {}

  /** True while released keys keep ringing. */
  get sustaining(): boolean {
    return this.mode === 'sustain' ? this.pressed : !this.pressed;
  }

  setMode(mode: PedalMode): void {
    this.mode = mode;
    this.damp();
  }

  press(down: boolean): void {
    this.pressed = down;
    this.damp();
  }

  /** A key goes down: a note of it still ringing ends first (the key is struck again). */
  keyDown(midi: number): void {
    if (this.ringing.delete(midi)) this.end(midi);
  }

  /** A key is released: its note ends now, or rings on while sustaining. */
  keyUp(midi: number): void {
    if (this.sustaining) this.ringing.add(midi);
    else this.end(midi);
  }

  private damp(): void {
    if (this.sustaining) return;
    const ended = [...this.ringing];
    this.ringing.clear();
    for (const m of ended) this.end(m);
  }
}
