import { pitchClassName } from '../music/notes';
import { KeyCanvas } from './keyCanvas';
import { roundRect } from './canvas';

/**
 * Free play: every note played draws a bar over its key that grows up from
 * the keyboard while the key is held and then rises away, its length the
 * time it was held. Times are performance.now() milliseconds, so a note
 * heard by the microphone a moment ago is placed where it would be by now.
 */

/**
 * Seconds a note takes to rise the full height: the same scale as the
 * falling notes of a 4/4 song at 120 BPM (2 bars = 8 beats = 4 s).
 */
const RISE_S = 4;
const MIN_BAR_PX = 8;
/** Played on the screen keys, or heard from the piano. */
export type NoteSource = 'keys' | 'mic';
const COLOURS: Record<NoteSource, string> = { keys: '#4f8cff', mic: '#2fbf71' };

interface Rising { midi: number; src: NoteSource; on: number; off: number | null }

export class RisingNotes extends KeyCanvas {
  private notes: Rising[] = [];
  private raf = 0;

  constructor() {
    super('rising');
  }

  noteOn(midi: number, src: NoteSource, at = performance.now()): void {
    this.noteOff(midi, src, at); // a key struck again ends its previous note
    this.notes.push({ midi, src, on: at, off: null });
    this.kick();
  }

  noteOff(midi: number, src: NoteSource, at = performance.now()): void {
    for (const n of this.notes) if (n.midi === midi && n.src === src && n.off === null) n.off = Math.max(n.on, at);
  }

  /** End every note still held from a source (its note-offs will not come). */
  releaseAll(src: NoteSource, at = performance.now()): void {
    for (const n of this.notes) if (n.src === src && n.off === null) n.off = Math.max(n.on, at);
  }

  clear(): void {
    this.notes = [];
    this.redraw();
  }

  /** Redraw every frame while something is on screen. */
  private kick(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.redraw();
      if (this.notes.length) this.kick();
    });
  }

  protected redraw(): void {
    const W = this.el.clientWidth, H = this.el.clientHeight, c = this.ctx;
    const now = performance.now();
    const pxPerMs = H / (RISE_S * 1000);
    // Gone once the bottom has risen past the top (needs a height to know).
    if (H) this.notes = this.notes.filter((n) => n.off === null || (now - n.off) * pxPerMs < H);
    c.clearRect(0, 0, W, H);
    if (!W || !H) return;
    const keyOf = new Map(this.keys.map((k) => [k.midi, k]));
    c.font = '600 12px -apple-system, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    for (const n of this.notes) {
      const k = keyOf.get(n.midi);
      if (!k) continue;
      const bottom = H - (n.off === null ? 0 : (now - n.off) * pxPerMs);
      const top = Math.min(bottom - MIN_BAR_PX, H - (now - n.on) * pxPerMs);
      const x = k.x * W + 1, w = k.w * W - 2;
      c.fillStyle = COLOURS[n.src];
      roundRect(c, x, top, w, bottom - top, 4);
      c.fill();
      if (bottom - top >= 18 && w >= 14) {
        c.fillStyle = '#0b0d12';
        c.fillText(pitchClassName(n.midi), x + w / 2, bottom - 3);
      }
    }
  }
}
