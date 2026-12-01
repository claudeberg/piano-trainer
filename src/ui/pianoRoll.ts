import { bindPointers, type PointerLike } from './pointers';
import { pitchClassName } from '../music/notes';
import { snap, type SongEditor } from '../music/songEditor';
import type { EditNote } from '../music/userSongs';
import { keyLayout, type KeyRect } from './layout';
import { roundRect } from './canvas';
import { MOTION_MS, easeOut } from './motion';

/**
 * Piano roll drawn upright: pitch across, lined up with the on-screen
 * keyboard below it (same geometry as the falling notes), time upwards.
 *
 * Touch (one finger):
 *   tap note          select it (in multi-select: add/remove it)
 *   drag note         move the selection in time and pitch (snapped)
 *   drag note top     change the length of the selection
 *   tap empty         clear the selection, put the step cursor there
 *   double-tap empty  add a note there
 *   drag empty        scroll: up/down through time, sideways through the keys
 *   hold empty, drag  select notes in a rectangle
 * Mouse/trackpad: the same: dragging empty space scrolls, and holding first
 * selects a rectangle; the wheel scrolls too.
 * Shift-drag selects a rectangle (a new selection); cmd/ctrl-drag or Multi adds one.
 * Shift, cmd/ctrl or Multi: a click toggles a note. A tap on a selected note
 * (not dragged) deselects it.
 * Two fingers: pinch up/down zooms time (the keys keep the keyboard's size).
 * Mouse wheel / trackpad scrolls both ways (shift+wheel sideways), ctrl+wheel zooms time.
 */
const COLOURS = { R: '#4f8cff', L: '#f2a03d', cursor: '#2fbf71', playhead: '#e5484d' };
/** Finger travel (CSS px) below which a touch is a tap. */
const SLOP = 8;
/** Hold time (ms) before a drag on empty space selects instead of scrolling. */
const HOLD_MS = 400;
/** Max gap (ms) and distance (CSS px) between taps of a double tap. */
const DOUBLE_MS = 350;
const DOUBLE_PX = 24;
/** Height (CSS px) of the resize zone at a note's top; short notes use their top 40 %. */
const HANDLE_PX = 14;
const MIN_NOTE_PX = 5;
/** Zoom limits in pixels per beat. */
const MIN_PPB = 12;
const MAX_PPB = 400;

/** What releasing a click on an already selected note (not dragged) does; see down(). */
type Again = 'none' | 'toggle' | 'only';
type Gesture =
  | { kind: 'pending'; x0: number; y0: number; timer: number; add: boolean; addBox: boolean; box: boolean }
  | { kind: 'scroll'; y0: number; scroll0: number; lastX: number }
  | { kind: 'marquee'; x0: number; y0: number; x: number; y: number; add: boolean }
  | { kind: 'move' | 'resize'; x0: number; y0: number; anchor: EditNote; midi0: number | null; moved: boolean; again: Again; lastMidi: number }
  | { kind: 'pinch'; dy0: number; ppb0: number; beat: number };

/** Sideways movement is passed out: the keys shown belong to the panel and the keyboard. */
export interface KeyNav {
  /** Scroll the keys by this many CSS px (positive: finger moved right, show lower keys). */
  pan(dx: number): void;
  /** Notes were selected with a rectangle (they are heard, as a tapped note is). */
  selected(): void;
}
/** Finger spread (CSS px) along an axis below which a pinch does not zoom that axis. */
const PINCH_AXIS_MIN = 40;

export class PianoRoll {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private keys: KeyRect[] = [];
  private ppb = 60;
  /** Beat shown at the bottom edge. */
  private scroll = 0;
  private grid = 1;
  private multi = false;
  private playhead: number | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: Gesture | null = null;
  private lastTap = { t: 0, x: 0, y: 0 };
  private raf = 0;

  constructor(
    private readonly editor: SongEditor,
    /** Note length for notes added by double tap. */
    private readonly length: () => number,
    private readonly preview: (midi: number) => void,
    private readonly nav: KeyNav,
  ) {
    this.el = document.createElement('canvas');
    this.el.className = 'roll';
    // Focusable, and focused on touch: iOS Safari sends hardware-keyboard events
    // only while something has focus (WebKit bug 149054), so shortcuts need this.
    this.el.tabIndex = 0;
    this.ctx = this.el.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(this.el);
    bindPointers(this.el, { down: (e) => this.down(e), move: (e) => this.move(e), up: (e, c) => this.up(e, c) });
    this.el.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    // Right-click is not a menu here: the browser's own menu over the notes only gets in the way.
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setRange(low: number, high: number): void { this.setLayout(keyLayout(low, high)); }
  /** Keys laid out for the keyboard below (see Keyboard.setLayout). */
  setLayout(keys: readonly KeyRect[]): void { this.keys = [...keys]; this.invalidate(); }
  setGrid(grid: number): void { this.grid = grid; this.invalidate(); }
  setMulti(on: boolean): void { this.multi = on; }
  setPlayhead(beat: number | null): void {
    this.playhead = beat;
    if (beat !== null) this.ensureVisible(beat);
    this.invalidate();
  }

  /**
   * Scroll so the beat is inside the middle 80 % of the view: it scrolls there
   * smoothly (animate false: at once, e.g. when the song opens).
   */
  ensureVisible(beat: number, animate = true): void {
    const H = this.el.clientHeight;
    if (!H) return;
    const base = this.scrollAnim?.to ?? this.scroll; // where it is going, if it is moving
    const y = H - (beat - base) * this.ppb;
    let to = base;
    if (y < H * 0.1) to = beat - (H * 0.6) / this.ppb;
    else if (y > H * 0.9) to = beat - (H * 0.1) / this.ppb;
    to = Math.max(-0.5, to);
    if (to === base) return;
    if (!animate) { this.scrollAnim = null; this.scroll = to; this.invalidate(); return; }
    this.scrollAnim = { from: this.scroll, to, t0: performance.now() };
    const step = (now: number) => {
      const a = this.scrollAnim;
      if (!a) return; // a finger or the wheel took over
      const t = (now - a.t0) / MOTION_MS;
      this.scroll = a.from + (a.to - a.from) * easeOut(t);
      if (t >= 1) this.scrollAnim = null;
      else requestAnimationFrame(step);
      this.invalidate();
    };
    requestAnimationFrame(step);
  }
  /** A scroll on its way (see ensureVisible); null when still or moved by hand. */
  private scrollAnim: { from: number; to: number; t0: number } | null = null;

  invalidate(): void {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }

  // ---- geometry ----
  private yOf(beat: number): number { return this.el.clientHeight - (beat - this.scroll) * this.ppb; }
  private beatAt(y: number): number { return this.scroll + (this.el.clientHeight - y) / this.ppb; }

  /** Key under x: black keys win where they overlap their white neighbours. */
  private keyAt(x: number): KeyRect | null {
    const f = x / this.el.clientWidth;
    return this.keys.find((k) => k.black && f >= k.x && f < k.x + k.w)
      ?? this.keys.find((k) => !k.black && f >= k.x && f < k.x + k.w) ?? null;
  }

  private rectOf(n: EditNote): { x: number; w: number; top: number; bottom: number } | null {
    const k = this.keys.find((r) => r.midi === n.midi);
    if (!k) return null;
    const W = this.el.clientWidth;
    const bottom = this.yOf(n.start);
    const top = Math.min(bottom - MIN_NOTE_PX, this.yOf(n.start + n.dur) + 1);
    return { x: k.x * W + 1, w: k.w * W - 2, top, bottom };
  }

  /** Topmost note under the point (black-key notes are drawn over white-key notes). */
  private noteAt(x: number, y: number): { note: EditNote; zone: 'move' | 'resize' } | null {
    const byBlackFirst = [...this.editor.notes].sort((a, b) => Number(this.isBlack(b.midi)) - Number(this.isBlack(a.midi)));
    for (const n of byBlackFirst) {
      const r = this.rectOf(n);
      if (!r || x < r.x || x > r.x + r.w || y < r.top || y > r.bottom) continue;
      const h = r.bottom - r.top;
      const handle = h >= HANDLE_PX * 2.5 ? HANDLE_PX : h * 0.4;
      return { note: n, zone: y <= r.top + handle ? 'resize' : 'move' };
    }
    return null;
  }

  private isBlack(midi: number): boolean { return this.keys.find((k) => k.midi === midi)?.black ?? false; }

  private local(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---- input ----
  private down(e: PointerLike): void {
    e.preventDefault();
    this.scrollAnim = null; // the finger moves it now
    this.el.focus({ preventScroll: true });
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);

    if (this.pointers.size === 2) {
      // A second finger turns a scroll (or a touch not yet decided) into a pinch.
      const g = this.gesture;
      if (g && g.kind !== 'pending' && g.kind !== 'scroll') return;
      if (g?.kind === 'pending') clearTimeout(g.timer);
      const [a, b] = [...this.pointers.values()];
      this.gesture = { kind: 'pinch', dy0: Math.abs(a.y - b.y), ppb0: this.ppb, beat: this.beatAt((a.y + b.y) / 2) };
      return;
    }
    if (this.pointers.size > 2) return;

    // A click with Shift, cmd/ctrl or Multi toggles a note; a rectangle is added to the selection
    // with cmd/ctrl or Multi, and Shift-drag selects a new one.
    const add = this.multi || e.shiftKey || e.metaKey || e.ctrlKey;
    const addBox = this.multi || e.metaKey || e.ctrlKey;
    const hit = this.noteAt(p.x, p.y);
    if (hit) {
      const id = hit.note.id;
      const wasSelected = this.editor.selected.has(id);
      if (!wasSelected) {
        if (add) this.editor.toggle(id);
        else this.editor.selectOnly(id);
      }
      this.editor.dragStart();
      // Heard as selected: the note, or the whole selection it belongs to.
      if (this.editor.selected.size > 1) this.nav.selected(); else this.preview(hit.note.midi);
      // Clicked again without moving (on release): with Shift / cmd / ctrl / Multi it is toggled
      // off; otherwise, in a selection of several, only it stays selected; and with a mouse, the
      // only selected note is deselected (a finger keeps it, to drag it again).
      const again: Again = !wasSelected ? 'none' : add ? 'toggle' : this.editor.selected.size > 1 ? 'only' : e.pointerType === 'mouse' ? 'toggle' : 'none';
      this.gesture = {
        kind: hit.zone, x0: p.x, y0: p.y, anchor: { ...hit.note }, midi0: this.keyAt(p.x)?.midi ?? null,
        moved: false, again, lastMidi: hit.note.midi,
      };
      return;
    }
    const timer = window.setTimeout(() => {
      if (this.gesture?.kind === 'pending') this.gesture = { kind: 'marquee', x0: p.x, y0: p.y, x: p.x, y: p.y, add: addBox };
      this.invalidate();
    }, HOLD_MS);
    this.gesture = { kind: 'pending', x0: p.x, y0: p.y, timer, add, addBox, box: addBox || e.shiftKey };
  }

  private move(e: PointerLike): void {
    if (!this.pointers.has(e.pointerId)) {
      // A mouse hovering: the pointer shows what a drag from here does.
      if (e.pointerType === 'mouse') {
        const p = this.local(e), hit = this.noteAt(p.x, p.y);
        this.el.style.cursor = hit ? (hit.zone === 'resize' ? 'ns-resize' : 'grab') : '';
      }
      return;
    }
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    const g = this.gesture;
    if (!g) return;
    switch (g.kind) {
      case 'pinch': {
        if (this.pointers.size < 2) return;
        const [a, b] = [...this.pointers.values()];
        // Up/down spread zooms time. The keys keep their size (the same keyboard as practice).
        if (g.dy0 >= PINCH_AXIS_MIN) {
          this.ppb = Math.max(MIN_PPB, Math.min(MAX_PPB, (g.ppb0 * Math.abs(a.y - b.y)) / g.dy0));
          this.scroll = Math.max(-0.5, g.beat - (this.el.clientHeight - (a.y + b.y) / 2) / this.ppb);
        }
        this.invalidate();
        return;
      }
      case 'pending':
        if (Math.hypot(p.x - g.x0, p.y - g.y0) < SLOP) return;
        clearTimeout(g.timer);
        // Dragging empty space scrolls (finger or mouse); with Shift / cmd / ctrl or Multi it selects.
        this.gesture = g.box
          ? { kind: 'marquee', x0: g.x0, y0: g.y0, x: p.x, y: p.y, add: g.addBox }
          : { kind: 'scroll', y0: g.y0, scroll0: this.scroll, lastX: g.x0 };
        this.move(e);
        return;
      case 'scroll':
        this.scroll = Math.max(-0.5, g.scroll0 + (p.y - g.y0) / this.ppb);
        this.nav.pan(p.x - g.lastX);
        g.lastX = p.x;
        this.invalidate();
        return;
      case 'marquee':
        g.x = p.x; g.y = p.y;
        this.invalidate();
        return;
      case 'move': case 'resize': {
        if (!g.moved && Math.hypot(p.x - g.x0, p.y - g.y0) < SLOP) return;
        g.moved = true;
        const raw = -(p.y - g.y0) / this.ppb;
        if (g.kind === 'move') {
          const dt = snap(g.anchor.start + raw, this.grid) - g.anchor.start;
          const now = this.keyAt(p.x)?.midi;
          const dp = now !== undefined && g.midi0 !== null ? now - g.midi0 : 0;
          this.editor.dragMove(dt, dp);
          const midi = this.editor.notes.find((n) => n.id === g.anchor.id)?.midi ?? g.lastMidi;
          if (midi !== g.lastMidi) {
            g.lastMidi = midi;
            if (this.editor.selected.size > 1) this.nav.selected(); else this.preview(midi); // the whole selection moved
          }
        } else {
          const end0 = g.anchor.start + g.anchor.dur;
          this.editor.dragResize(snap(end0 + raw, this.grid) - end0);
        }
        return;
      }
    }
  }

  private up(e: PointerLike, cancelled: boolean): void {
    if (!this.pointers.delete(e.pointerId)) return;
    const g = this.gesture;
    if (g?.kind === 'pinch') {
      if (this.pointers.size === 0) this.gesture = null;
      return; // the finger left on the glass does nothing until lifted
    }
    if (this.pointers.size > 0 || !g) return;
    this.gesture = null;
    const p = this.local(e);
    switch (g.kind) {
      case 'pending': {
        clearTimeout(g.timer);
        if (cancelled) return;
        const now = performance.now();
        const double = now - this.lastTap.t < DOUBLE_MS && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < DOUBLE_PX;
        this.lastTap = double ? { t: 0, x: 0, y: 0 } : { t: now, x: p.x, y: p.y };
        const cell = this.cellStart(this.beatAt(p.y));
        const key = this.keyAt(p.x);
        if (double && key) {
          this.editor.addNote(key.midi, cell, this.length());
          this.preview(key.midi);
        } else {
          if (!g.add) this.editor.selectNone();
          this.editor.setCursor(cell);
        }
        return;
      }
      case 'marquee': {
        if (!cancelled) {
          // The notes the box touches as they are drawn. (By key range, a box edge over the part
          // of a white key's column a black key covers left that white key's notes out.)
          const [x0, x1] = [g.x0, g.x].sort((a, b) => a - b), [y0, y1] = [g.y0, g.y].sort((a, b) => a - b);
          const hit = this.editor.notes.filter((n) => {
            const r = this.rectOf(n);
            return !!r && r.x <= x1 && r.x + r.w >= x0 && r.top <= y1 && r.bottom >= y0;
          });
          this.editor.selectIds(hit.map((n) => n.id), g.add);
          if (hit.length) this.nav.selected();
        }
        this.invalidate();
        return;
      }
      case 'move': case 'resize':
        this.editor.dragEnd();
        if (g.moved || cancelled) return;
        if (g.again === 'toggle') this.editor.toggle(g.anchor.id);
        else if (g.again === 'only') this.editor.selectOnly(g.anchor.id);
        return;
      default:
        return;
    }
  }

  /** Start of the grid cell containing the beat (no snap: the beat itself). */
  private cellStart(beat: number): number {
    return Math.max(0, this.grid > 0 ? snap(Math.floor(beat / this.grid + 1e-9) * this.grid, this.grid) : beat);
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    this.scrollAnim = null;
    if (e.ctrlKey) {
      const y = this.local(e).y, beat = this.beatAt(y);
      this.ppb = Math.max(MIN_PPB, Math.min(MAX_PPB, this.ppb * Math.exp(-e.deltaY / 200)));
      this.scroll = Math.max(-0.5, beat - (this.el.clientHeight - y) / this.ppb);
    } else if (e.shiftKey && !e.deltaX) {
      this.nav.pan(-e.deltaY); // mouse wheel with shift: sideways
    } else {
      this.scroll = Math.max(-0.5, this.scroll - e.deltaY / this.ppb);
      if (e.deltaX) this.nav.pan(-e.deltaX); // trackpad swipe sideways
    }
    this.invalidate();
  }

  // ---- drawing ----
  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.el.width = Math.round(this.el.clientWidth * dpr);
    this.el.height = Math.round(this.el.clientHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Resizing clears the canvas: draw now, not next frame, or it shows black meanwhile.
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    this.draw();
  }

  private draw(): void {
    const W = this.el.clientWidth, H = this.el.clientHeight, c = this.ctx;
    c.clearRect(0, 0, W, H);
    if (!W || !H) return;
    const song = this.editor.song;

    // Lanes: black keys darker, a line at each C.
    for (const k of this.keys) {
      if (k.black) { c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(k.x * W, 0, k.w * W, H); }
      if (k.midi % 12 === 0) { c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(Math.round(k.x * W), 0, 1, H); }
    }

    // Time lines: grid, beats, bars (with bar numbers).
    const b0 = Math.max(0, Math.floor(this.beatAt(H))), b1 = Math.ceil(this.beatAt(0));
    const hline = (beat: number, style: string) => {
      const y = Math.round(this.yOf(beat)) + 0.5;
      c.fillStyle = style; c.fillRect(0, y - 0.5, W, 1);
    };
    if (this.grid > 0 && this.grid < 1 && this.grid * this.ppb >= 10) {
      for (let t = b0; t <= b1; t = snap(t + this.grid, this.grid)) hline(t, 'rgba(255,255,255,0.035)');
    }
    c.font = '11px -apple-system, system-ui, sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'bottom';
    for (let t = b0; t <= b1; t++) {
      const bar = t % song.beatsPerBar === 0;
      if (!bar && this.ppb < 8) continue;
      hline(t, bar ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)');
      if (bar) { c.fillStyle = '#9097a8'; c.fillText(String(t / song.beatsPerBar + 1), 3, this.yOf(t) - 2); }
    }

    // Notes: white-key notes first so black-key notes sit on top, as on the keyboard.
    c.textAlign = 'center';
    const sorted = [...song.notes].sort((a, b) => Number(this.isBlack(a.midi)) - Number(this.isBlack(b.midi)));
    for (const n of sorted) {
      const r = this.rectOf(n);
      if (!r || r.top > H || r.bottom < 0) continue;
      const sel = this.editor.selected.has(n.id);
      const h = r.bottom - r.top;
      c.globalAlpha = 0.35 + 0.65 * (n.vel / 127); // louder = more opaque
      c.fillStyle = COLOURS[n.hand];
      roundRect(c, r.x, r.top, r.w, h, 4);
      c.fill();
      c.globalAlpha = 1;
      if (sel) {
        c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
        if (h >= 16 && r.w >= 12) { c.fillStyle = '#fff'; c.fillRect(r.x + r.w / 2 - 6, r.top + 3, 12, 2); } // length grip
      }
      if (h >= 18 && r.w >= 14) {
        c.fillStyle = '#0b0d12';
        c.fillText(pitchClassName(n.midi), r.x + r.w / 2, r.bottom - 3);
      }
    }

    // Step cursor and playhead.
    const line = (beat: number, colour: string) => {
      const y = Math.round(this.yOf(beat));
      if (y < -2 || y > H + 2) return;
      c.fillStyle = colour;
      c.fillRect(0, y - 1, W, 2);
      c.beginPath(); c.moveTo(0, y - 6); c.lineTo(8, y); c.lineTo(0, y + 6); c.fill();
    };
    line(this.editor.cursor, COLOURS.cursor);
    {
      const y = Math.round(this.yOf(this.editor.cursor));
      if (y > 14 && y < H + 2) {
        c.fillStyle = COLOURS.cursor;
        c.textAlign = 'left';
        c.textBaseline = 'bottom';
        c.fillText('next note goes here', 22, y - 3); // clear of the bar number at x = 3
      }
    }
    if (this.playhead !== null) line(this.playhead, COLOURS.playhead);

    const g = this.gesture;
    if (g?.kind === 'marquee') {
      c.fillStyle = 'rgba(79,140,255,0.15)';
      c.strokeStyle = '#4f8cff';
      c.lineWidth = 1;
      const x = Math.min(g.x0, g.x), y = Math.min(g.y0, g.y), w = Math.abs(g.x - g.x0), hh = Math.abs(g.y - g.y0);
      c.fillRect(x, y, w, hh); c.strokeRect(x + 0.5, y + 0.5, w, hh);
    }
  }
}
