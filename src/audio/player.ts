import type { Synth } from './synth';
import type { MidiNote } from '../music/midiFile';

/**
 * Plays notes (seconds) through the synth. Notes are started from an
 * animation-frame loop, so timing jitter is up to one frame (~17 ms at 60 Hz):
 * fine for previewing, not for sample-accurate playback.
 */
export class Player {
  private raf = 0;
  private sounding = new Map<number, number>(); // midi -> end time (s)

  /** onSound: a note started (true) or ended (false), e.g. to light its key. */
  constructor(private readonly synth: Synth, private readonly onSound: (midi: number, on: boolean) => void = () => {}) {}

  get playing(): boolean { return this.raf !== 0; }

  /**
   * Play from `from` seconds. onTick gets the position every frame; onEnd
   * runs when the last note has finished or stop() is called.
   */
  play(notes: readonly MidiNote[], from: number, onTick: (s: number) => void, onEnd: () => void): void {
    this.stop();
    const queue = notes.filter((n) => n.start >= from - 1e-9).sort((a, b) => a.start - b.start);
    const end = queue.reduce((m, n) => Math.max(m, n.start + n.duration), from);
    const t0 = performance.now();
    let i = 0;
    this.onEnd = onEnd;
    const frame = () => {
      const now = from + (performance.now() - t0) / 1000;
      for (; i < queue.length && queue[i].start <= now; i++) {
        const n = queue[i];
        this.synth.noteOn(n.midi, n.velocity);
        this.sounding.set(n.midi, n.start + n.duration);
        this.onSound(n.midi, true);
      }
      for (const [m, e] of this.sounding) if (e <= now) { this.synth.noteOff(m); this.sounding.delete(m); this.onSound(m, false); }
      onTick(now);
      if (now >= end) this.stop();
      else this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  private onEnd: (() => void) | null = null;

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const m of this.sounding.keys()) { this.synth.noteOff(m); this.onSound(m, false); }
    this.sounding.clear();
    const f = this.onEnd;
    this.onEnd = null;
    f?.();
  }
}
