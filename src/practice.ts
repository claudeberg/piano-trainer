import type { Step } from './music/score';

// Wait-mode practice: holds the current step and advances only when every
// note of that step has been played (in any order).

export type PlayResult =
  | 'partial'  // a right note; more notes in this step remain
  | 'step'     // the step is complete; moved to the next one
  | 'done'     // the last step is complete
  | 'repeat'   // a note of this step that was already played
  | 'wrong'
  | 'ignored'; // song already finished

export interface PracticeOptions {
  /** Accept the right note name in any octave. */
  ignoreOctave: boolean;
}

export class PracticeSession {
  private index = 0;
  private mistakeCount = 0;
  private played = new Set<number>(); // MIDI notes of the current step already satisfied

  constructor(readonly steps: readonly Step[], public options: PracticeOptions) {
    if (steps.length === 0) throw new Error('Song has no notes');
  }

  get position(): number { return this.index; }
  get mistakes(): number { return this.mistakeCount; }
  get finished(): boolean { return this.index >= this.steps.length; }
  get current(): Step | null { return this.finished ? null : this.steps[this.index]; }

  /** Notes of the current step still to be played. */
  get remaining(): number[] {
    const s = this.current;
    return s ? s.events.map((e) => e.midi).filter((m) => !this.played.has(m)) : [];
  }

  isPlayed(midi: number): boolean { return this.played.has(midi); }

  play(midi: number): PlayResult {
    const step = this.current;
    if (!step) return 'ignored';
    // Prefer an unplayed match: with "any octave", C3 and C4 in one step
    // must both be satisfiable by pressing C twice.
    const candidates = step.events.filter((e) => this.matches(midi, e.midi));
    const match = candidates.find((e) => !this.played.has(e.midi)) ?? candidates[0];
    if (!match) {
      this.mistakeCount++;
      return 'wrong';
    }
    if (this.played.has(match.midi)) return 'repeat';
    this.played.add(match.midi);
    if (this.remaining.length > 0) return 'partial';
    this.index++;
    this.played.clear();
    return this.finished ? 'done' : 'step';
  }

  restart(): void {
    this.index = 0;
    this.mistakeCount = 0;
    this.played.clear();
  }

  private matches(played: number, expected: number): boolean {
    return this.options.ignoreOctave
      ? ((played - expected) % 12 + 12) % 12 === 0
      : played === expected;
  }
}
