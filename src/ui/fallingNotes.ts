import { pitchClassName } from '../music/notes';
import type { NoteEvent } from '../music/score';
import { keyLayout, type KeyRect } from './layout';

/**
 * Falling-notes view: each note is a bar above its key, its length its
 * duration. Bars fall towards the keyboard; the notes of the current step
 * rest on the keyboard edge until they are played (wait mode).
 */
const COLOURS = {
  R: { fill: '#4f8cff', now: '#7aa8ff' },
  L: { fill: '#f2a03d', now: '#ffbe66' },
  played: '#2fbf71',
};
/** Bars visible above the keyboard. */
const VISIBLE_BARS = 2;
/** Fraction of the remaining distance moved per second (smooth scroll). */
const FOLLOW_PER_S = 12;
const MIN_BAR_PX = 8;

export class FallingNotes {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private keys: KeyRect[] = [];
  private events: NoteEvent[] = [];
  private barStarts: number[] = [];
  private beatsPerBar = 4;
  private beat = 0;        // displayed position
  private target = 0;      // position of the current step
  private current = new Set<NoteEvent>();
  private played = new Set<number>();
  private raf = 0;
  private lastT = 0;

  constructor() {
    this.el = document.createElement('canvas');
    this.el.className = 'falling';
    this.ctx = this.el.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(this.el);
  }

  setSong(events: readonly NoteEvent[], barStarts: readonly number[], beatsPerBar: number, low: number, high: number): void {
    this.events = [...events];
    this.barStarts = [...barStarts];
    this.beatsPerBar = beatsPerBar;
    this.keys = keyLayout(low, high);
    this.beat = this.target = events.length ? Math.min(...events.map((e) => e.start)) : 0;
    this.kick();
  }

  /** Current step (events and its start beat) and which of its notes were played. */
  setPosition(stepEvents: readonly NoteEvent[], startBeat: number, played: ReadonlySet<number>): void {
    this.current = new Set(stepEvents);
    this.played = new Set(played);
    this.target = startBeat;
    this.kick();
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.el.width = Math.round(this.el.clientWidth * dpr);
    this.el.height = Math.round(this.el.clientHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.kick();
  }

  private kick(): void {
    if (!this.raf) { this.lastT = performance.now(); this.raf = requestAnimationFrame((t) => this.frame(t)); }
  }

  private frame(now: number): void {
    const dt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    const d = this.target - this.beat;
    this.beat = Math.abs(d) < 1e-3 ? this.target : this.beat + d * Math.min(1, dt * FOLLOW_PER_S);
    this.draw();
    this.raf = this.beat !== this.target ? requestAnimationFrame((t) => this.frame(t)) : 0;
  }

  private draw(): void {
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
      const done = e.start < this.target - 1e-6 || (isNow && this.played.has(e.midi));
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

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}
