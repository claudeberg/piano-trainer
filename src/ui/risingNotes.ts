import { pitchClassName } from '../music/notes';
import { KeyCanvas } from './keyCanvas';
import { roundRect } from './canvas';

/**
 * Free play: every note played draws a bar over its key that grows up from
 * the keyboard while the key is held and then rises away, its length the
 * time it was held. A note that rings on after its key is released (the
 * sustain pedal) continues as a faint tail until it stops. Times are
 * performance.now() milliseconds, so a note heard by the microphone a moment
 * ago is placed where it would be by now.
 */

/**
 * Seconds a note takes to rise the full height: the same scale as the
 * falling notes of a 4/4 song at 120 BPM (2 bars = 8 beats = 4 s).
 */
const RISE_S = 4;
const MIN_BAR_PX = 8;
/** Opacity of the part of a note that rings on after its key is released. */
const RING_ALPHA = 0.35;
/** Played on the screen keys, or heard from the piano. */
export type NoteSource = 'keys' | 'mic';
const COLOURS: Record<NoteSource, string> = { keys: '#4f8cff', mic: '#2fbf71' };

/** on: struck; keyOff: key released (null: held); off: sound stopped (null: sounding, open-ended). */
interface Rising { midi: number; src: NoteSource; on: number; keyOff: number | null; off: number | null }

export class RisingNotes extends KeyCanvas {
  private notes: Rising[] = [];
  private raf = 0;

  constructor() {
    super('rising');
  }

  noteOn(midi: number, src: NoteSource, at = performance.now()): void {
    this.noteOff(midi, src, at); // a key struck again ends its previous note
    this.notes.push({ midi, src, on: at, keyOff: null, off: null });
    this.kick();
  }

  /** The note stops sounding (its key released, if it still was). */
  noteOff(midi: number, src: NoteSource, at = performance.now()): void {
    for (const n of this.notes) if (n.midi === midi && n.src === src) this.stop(n, at);
  }

  /** Key released while the note rings on, until `until` at the latest (Infinity: until noteOff). */
  keyUp(midi: number, src: NoteSource, until: number, at = performance.now()): void {
    for (const n of this.notes) {
      if (n.midi !== midi || n.src !== src || n.keyOff !== null) continue;
      n.keyOff = Math.max(n.on, at);
      n.off = Math.max(n.keyOff, until);
    }
  }

  /** End every note still sounding from a source (its note-offs will not come). */
  releaseAll(src: NoteSource, at = performance.now()): void {
    for (const n of this.notes) if (n.src === src) this.stop(n, at);
  }

  private stop(n: Rising, at: number): void {
    if (n.off !== null && n.off <= at) return; // already over
    const t = Math.max(n.on, at);
    if (n.keyOff === null) n.keyOff = t;
    n.off = t;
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
    if (H) this.notes = this.notes.filter((n) => n.off === null || n.off > now || (now - n.off) * pxPerMs < H);
    c.clearRect(0, 0, W, H);
    if (!W || !H) return;
    const keyOf = new Map(this.keys.map((k) => [k.midi, k]));
    c.font = '600 12px -apple-system, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    for (const n of this.notes) {
      const k = keyOf.get(n.midi);
      if (!k) continue;
      const y = (t: number | null) => H - (t === null ? 0 : Math.max(0, now - t) * pxPerMs);
      const bottom = y(n.off);
      const top = Math.min(bottom - MIN_BAR_PX, y(n.on));
      // Held part solid, ringing part faint below it (it was played later: nearer the keys).
      const split = Math.min(bottom, Math.max(top + MIN_BAR_PX, y(n.keyOff)));
      const x = k.x * W + 1, w = k.w * W - 2;
      c.fillStyle = COLOURS[n.src];
      if (split < bottom) {
        c.globalAlpha = RING_ALPHA;
        roundRect(c, x, split - 4, w, bottom - split + 4, 4); // tucked under the held part's rounded corner
        c.fill();
        c.globalAlpha = 1;
      }
      roundRect(c, x, top, w, split - top, 4);
      c.fill();
      if (split - top >= 18 && w >= 14) {
        c.fillStyle = '#0b0d12';
        c.fillText(pitchClassName(n.midi), x + w / 2, split - 3);
      }
    }
  }
}
