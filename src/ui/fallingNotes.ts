import { pitchClassName } from '../music/notes';
import type { NoteEvent } from '../music/score';
import { keyLayout, type KeyRect } from './layout';
import { roundRect } from './canvas';

/**
 * Falling-notes view: each note is a bar above its key, its length its
 * duration. It only draws: the song clock (Conductor) decides where the
 * keyboard edge is in the song, and the caller redraws each frame.
 */
const COLOURS = {
  R: { fill: '#4f8cff', now: '#7aa8ff' },
  L: { fill: '#f2a03d', now: '#ffbe66' },
  played: '#2fbf71',
};
/** Bars visible above the keyboard. */
const VISIBLE_BARS = 2;
const MIN_BAR_PX = 8;

export class FallingNotes {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private keys: KeyRect[] = [];
  private events: NoteEvent[] = [];
  private barStarts: number[] = [];
  private beatsPerBar = 4;
  private beat = 0;        // song position at the keyboard edge, in beats
  private stepStart = 0;   // start of the current step: notes before it are done
  private current = new Set<NoteEvent>();
  private played = new Set<number>();

  constructor() {
    this.el = document.createElement('canvas');
    this.el.className = 'falling';
    this.ctx = this.el.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(this.el);
  }

  setSong(events: readonly NoteEvent[], barStarts: readonly number[], beatsPerBar: number): void {
    this.events = [...events];
    this.barStarts = [...barStarts];
    this.beatsPerBar = beatsPerBar;
  }

  /** Keys shown below. */
  setRange(low: number, high: number): void {
    this.keys = keyLayout(low, high);
    this.draw(this.beat);
  }

  /** Current step (its events and start beat; Infinity when finished) and which of its notes were played. */
  setPosition(stepEvents: readonly NoteEvent[], startBeat: number, played: ReadonlySet<number>): void {
    this.current = new Set(stepEvents);
    this.played = new Set(played);
    this.stepStart = startBeat;
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.el.width = Math.round(this.el.clientWidth * dpr);
    this.el.height = Math.round(this.el.clientHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw(this.beat);
  }

  /** Song beats per CSS pixel of height (for dragging the notes). */
  get beatsPerPx(): number {
    return (VISIBLE_BARS * this.beatsPerBar) / Math.max(1, this.el.clientHeight);
  }

  /** Draw with the keyboard edge at song position `beat`. */
  draw(beat: number): void {
    this.beat = beat;
    const W = this.el.clientWidth, H = this.el.clientHeight, c = this.ctx;
    c.clearRect(0, 0, W, H);
    if (!W || !H) return;
    const pxPerBeat = H / (VISIBLE_BARS * this.beatsPerBar);
    const yOf = (beat: number) => H - (beat - this.beat) * pxPerBeat;

    c.strokeStyle = 'rgba(255,255,255,0.08)';
    c.lineWidth = 1;
    for (const b of this.barStarts) {
      const y = Math.round(yOf(b)) + 0.5;
      if (y < 0 || y > H) continue;
      c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke();
    }

    const keyOf = new Map(this.keys.map((k) => [k.midi, k]));
    c.font = '600 12px -apple-system, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    for (const e of this.events) {
      const k = keyOf.get(e.midi);
      if (!k) continue;
      const bottom = yOf(e.start);
      const top = Math.min(bottom - MIN_BAR_PX, yOf(e.start + e.dur) + 1);
      if (top > H || bottom < 0) continue;
      const isNow = this.current.has(e);
      const done = e.start < this.stepStart - 1e-6 || (isNow && this.played.has(e.midi));
      const x = k.x * W + 1, w = k.w * W - 2;
      c.globalAlpha = done && !isNow ? 0.25 : 1;
      c.fillStyle = isNow && this.played.has(e.midi) ? COLOURS.played : isNow ? COLOURS[e.hand].now : COLOURS[e.hand].fill;
      roundRect(c, x, top, w, bottom - top, 4);
      c.fill();
      if (isNow && !this.played.has(e.midi)) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke(); }
      if (bottom - top >= 18 && w >= 14) {
        c.fillStyle = '#0b0d12';
        c.fillText(pitchClassName(e.midi), x + w / 2, bottom - 3);
      }
    }
    c.globalAlpha = 1;
  }
}
