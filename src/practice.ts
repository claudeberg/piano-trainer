// Wait-mode practice session: holds the current position in a song and
// advances only when the expected note is played.

export type PlayResult = 'correct' | 'wrong' | 'done' | 'ignored';

export interface PracticeOptions {
  /** Accept the right note in any octave (useful when the detector hears an octave off). */
  ignoreOctave: boolean;
}

export class PracticeSession {
  private index = 0;
  private mistakeCount = 0;

  constructor(
    readonly notes: readonly number[],
    public options: PracticeOptions,
  ) {
    if (notes.length === 0) throw new Error('Song has no notes');
  }

  get position(): number { return this.index; }
  get mistakes(): number { return this.mistakeCount; }
  get finished(): boolean { return this.index >= this.notes.length; }
  get target(): number | null { return this.finished ? null : this.notes[this.index]; }

  play(midi: number): PlayResult {
    const target = this.target;
    if (target === null) return 'ignored';
    const match = this.options.ignoreOctave
      ? ((midi - target) % 12 + 12) % 12 === 0
      : midi === target;
    if (!match) {
      this.mistakeCount++;
      return 'wrong';
    }
    this.index++;
    return this.finished ? 'done' : 'correct';
  }

  restart(): void {
    this.index = 0;
    this.mistakeCount = 0;
  }
}
