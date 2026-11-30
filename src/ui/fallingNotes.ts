import { pitchClassName } from '../music/notes';
import type { NoteEvent } from '../music/score';
import { keyLayout, type KeyRect } from './layout';

/**
 * Falling-notes view: each note is a bar above its key, its length its
 * duration. Bars fall continuously at the song's tempo and stop when the
 * current step reaches the keyboard edge, until it is played (wait mode).
 * Playing ahead of the notes makes them catch up smoothly, never jump.
 */
const COLOURS = {
  R: { fill: '#4f8cff', now: '#7aa8ff' },
  L: { fill: '#f2a03d', now: '#ffbe66' },
  played: '#2fbf71',
};
/** Bars visible above the keyboard. */
const VISIBLE_BARS = 2;
/**
 * When a step is played, the display rolls at tempo over the distance to the
 * next step (the played step's length, rests included: a 2-beat note takes
 * 2 beats). Only distance beyond that, left over because the player played
 * before the notes arrived, is caught up: CATCH_UP_PER_S x the excess is
 * added to the speed (beats/s per beat), so the excess decays with a
 * ~1/CATCH_UP_PER_S s time constant. Speed is continuous: no jumps.
 */
const CATCH_UP_PER_S = 4;
/** Bars of empty lead-in before the first note, so the song rolls in. */
const LEAD_IN_BARS = 1;
const MIN_BAR_PX = 8;

export class FallingNotes {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private keys: KeyRect[] = [];
  private events: NoteEvent[] = [];
  private barStarts: number[] = [];
  private beatsPerBar = 4;
  private beatsPerS = 80 / 60;
  private beat = 0;        // displayed position, in beats
  private target = 0;      // start of the current step: the display never passes it
  /**
   * Speed up when the player is ahead (see CATCH_UP_PER_S). Off (default):
   * notes always fall at tempo, so playing early shows as notes still above the keys.
   */
  catchUp = false;
  /** Beats the display may trail the step while rolling at plain tempo: the step's length, or the lead-in. */
  private allowedLag = 0;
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

  /** New song (or hands): starts again from the lead-in. */
  setSong(events: readonly NoteEvent[], barStarts: readonly number[], beatsPerBar: number, bpm: number): void {
    this.events = [...events];
    this.barStarts = [...barStarts];
    this.beatsPerBar = beatsPerBar;
    this.beatsPerS = bpm / 60;
    this.target = events.length ? Math.min(...events.map((e) => e.start)) : 0;
    this.leadIn();
    this.kick();
  }

  /** Keys shown below (does not move the notes). */
  setRange(low: number, high: number): void {
    this.keys = keyLayout(low, high);
    this.kick();
  }

  /** Current step (events and its start beat) and which of its notes were played. */
  setPosition(stepEvents: readonly NoteEvent[], startBeat: number, played: ReadonlySet<number>): void {
    // Song finished: roll on until the last note has left the top.
    if (!Number.isFinite(startBeat)) {
      startBeat = Math.max(0, ...this.events.map((e) => e.start + e.dur)) + VISIBLE_BARS * this.beatsPerBar;
    }
    this.current = new Set(stepEvents);
    this.played = new Set(played);
    // Back to an earlier step (restart): roll in again from a lead-in.
    // Same step (re-render, part of a chord played): nothing changes.
    const back = startBeat < this.target - 1e-6;
    const forward = startBeat > this.target + 1e-6;
    const span = startBeat - this.target;
    this.target = startBeat;
    if (back) this.leadIn();
    else if (forward) this.allowedLag = span;
    this.kick();
  }

  /** Start LEAD_IN_BARS before the current step and roll in at tempo. */
  private leadIn(): void {
    this.allowedLag = LEAD_IN_BARS * this.beatsPerBar;
    this.beat = this.target - this.allowedLag;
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
    this.beat = rollTowards(this.beat, this.target, this.beatsPerS, dt, this.catchUp ? this.allowedLag : Infinity);
    this.draw();
    this.raf = this.beat < this.target ? requestAnimationFrame((t) => this.frame(t)) : 0;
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

/**
 * Advance the display position by dt seconds towards `target` (never past
 * it): at tempo, or faster when far behind so it catches up without a jump.
 */
export function rollTowards(beat: number, target: number, beatsPerS: number, dt: number, allowedLag: number): number {
  const gap = target - beat;
  if (gap <= 0) return target;
  const speed = beatsPerS + Math.max(0, gap - allowedLag) * CATCH_UP_PER_S;
  return Math.min(target, beat + speed * dt);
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
