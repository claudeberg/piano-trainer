import { bindPointers } from './pointers';
import { midiToName, pitchClassName } from '../music/notes';
import type { Hand } from '../music/score';
import { keyLayout, BLACK_H } from './layout';

/** correct: right (and on time, when timed). early/late: right but off the timing window. */
export type Flash = 'correct' | 'wrong' | 'early' | 'late' | 'heard';
const FLASH_MS = 350;
/** Early/late marks stay longer so they can be read. */
const MARK_MS = 700;

/** Pitch bend range, semitones each way (General MIDI's default bend range). */
export const BEND_RANGE = 2;
/** Finger travel (CSS px) after which a touch is a slide across keys or a bend. */
const DECIDE_PX = 10;

/**
 * Touch keyboard from DOM elements. Multi-touch via Pointer Events: each
 * finger (pointerId) is tracked by the keyboard, not by one key, so chords
 * work and a key held by two fingers sounds until both lift. A finger's first
 * clear movement decides what it does for the rest of the touch:
 *  - mostly sideways: it slides across keys, playing each key it reaches and
 *    releasing the one it left (glissando);
 *  - mostly up/down: it bends the pitch of the key it pressed, up to
 *    BEND_RANGE semitones at half a key height from where it touched, and
 *    stays on that key. The key shows the bend while it lasts.
 */
export class Keyboard {
  readonly el: HTMLElement;
  private keys = new Map<number, HTMLElement>();
  private targets = new Map<number, Hand>();
  private timers = new Map<number, number>();
  /** Key each finger is on (null: on the keyboard but between/outside keys). */
  private fingers = new Map<number, number | null>();
  /** How many fingers hold each key. */
  private holds = new Map<number, number>();
  /** Where each finger touched down and what its movement was decided to be. */
  private gestures = new Map<number, { x0: number; y0: number; mode: 'undecided' | 'slide' | 'bend' }>();

  constructor(
    private readonly onPress: (midi: number) => void,
    private readonly onRelease: (midi: number) => void,
    private readonly onBend: (midi: number, semitones: number) => void = () => {},
  ) {
    this.el = document.createElement('div');
    this.el.className = 'keyboard';
    // A finger keeps reporting while it slides between keys (see bindPointers).
    bindPointers(this.el, {
      down: (e) => {
        e.preventDefault();
        this.fingers.set(e.pointerId, null);
        this.gestures.set(e.pointerId, { x0: e.clientX, y0: e.clientY, mode: 'undecided' });
        this.moveFinger(e.pointerId, this.keyAt(e.clientX, e.clientY));
      },
      move: (e) => {
        const g = this.gestures.get(e.pointerId);
        if (!g || !this.fingers.has(e.pointerId)) return; // mouse hovering without a button
        const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
        if (g.mode === 'undecided') {
          if (Math.hypot(dx, dy) < DECIDE_PX) return;
          g.mode = Math.abs(dy) > Math.abs(dx) && this.fingers.get(e.pointerId) != null ? 'bend' : 'slide';
        }
        if (g.mode === 'slide') { this.moveFinger(e.pointerId, this.keyAt(e.clientX, e.clientY)); return; }
        const midi = this.fingers.get(e.pointerId)!;
        const key = this.keys.get(midi);
        if (!key) return;
        const half = key.getBoundingClientRect().height / 2;
        const semitones = Math.max(-BEND_RANGE, Math.min(BEND_RANGE, (-dy / half) * BEND_RANGE));
        this.onBend(midi, semitones);
        this.showBend(key, g.y0, semitones);
      },
      up: (e) => {
        if (!this.fingers.has(e.pointerId)) return;
        const midi = this.fingers.get(e.pointerId);
        if (this.gestures.get(e.pointerId)?.mode === 'bend' && midi != null) this.clearBend(midi);
        this.gestures.delete(e.pointerId);
        this.moveFinger(e.pointerId, null);
        this.fingers.delete(e.pointerId);
      },
    });
  }

  /**
   * Bar from where the finger touched to the (clamped) bend, kept inside the
   * key, and the bend in semitones in place of the key's name (the name label
   * is the one part of a key that is never covered).
   */
  private showBend(key: HTMLElement, y0: number, semitones: number): void {
    let bar = key.querySelector<HTMLElement>('.bend');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'bend';
      key.append(bar);
    }
    const r = key.getBoundingClientRect();
    const label = key.querySelector<HTMLElement>('.label');
    // Down to just above the name label at most, so the amount stays readable.
    const floor = label ? label.getBoundingClientRect().top - r.top + 4 : r.height;
    const end = y0 - (semitones / BEND_RANGE) * (r.height / 2);
    const a = Math.max(0, Math.min(y0, end) - r.top), b = Math.min(floor, Math.max(y0, end) - r.top);
    bar.style.top = `${a}px`;
    bar.style.height = `${Math.max(3, b - a)}px`;
    if (label) label.dataset.bend = `${semitones >= 0 ? '▲' : '▼'}${Math.abs(semitones).toFixed(1)}`;
  }

  private clearBend(midi: number): void {
    const key = this.keys.get(midi);
    key?.querySelector('.bend')?.remove();
    const label = key?.querySelector<HTMLElement>('.label');
    if (label) delete label.dataset.bend;
    this.onBend(midi, 0);
  }

  /** MIDI note of the key under a screen point, if any. */
  private keyAt(x: number, y: number): number | null {
    const k = document.elementFromPoint(x, y)?.closest<HTMLElement>('.key');
    return k && this.el.contains(k) ? Number(k.dataset.midi) : null;
  }

  /** Move a finger onto a key (or off all keys): release what it left, press what it reached. */
  private moveFinger(id: number, midi: number | null): void {
    const was = this.fingers.get(id) ?? null;
    if (was === midi) return;
    this.fingers.set(id, midi);
    if (was !== null) {
      const n = (this.holds.get(was) ?? 1) - 1;
      if (n > 0) this.holds.set(was, n);
      else { this.holds.delete(was); this.keys.get(was)?.classList.remove('down'); this.onRelease(was); }
    }
    if (midi !== null) {
      const n = (this.holds.get(midi) ?? 0) + 1;
      this.holds.set(midi, n);
      if (n === 1) { this.keys.get(midi)?.classList.add('down'); this.onPress(midi); }
    }
  }

  setRange(low: number, high: number): void {
    // Release anything held: those keys may not exist in the new range.
    for (const id of [...this.fingers.keys()]) this.moveFinger(id, null);
    this.el.replaceChildren();
    this.keys.clear();
    for (const k of keyLayout(low, high)) {
      const el = document.createElement('div');
      el.className = k.black ? 'key black' : 'key white';
      if (k.midi === 60) el.classList.add('middle-c');
      el.dataset.midi = String(k.midi);
      el.style.left = `${k.x * 100}%`;
      el.style.width = `${k.w * 100}%`;
      if (k.black) el.style.height = `${BLACK_H * 100}%`;
      const label = document.createElement('span');
      label.className = 'label';
      label.dataset.label = pitchClassName(k.midi) === 'C' ? midiToName(k.midi) : pitchClassName(k.midi);
      el.append(label);
      this.el.append(el);
      this.keys.set(k.midi, el);
    }
    this.setTargets(this.targets);
  }

  /** Keys to press now, coloured by hand. */
  setTargets(targets: ReadonlyMap<number, Hand>): void {
    for (const [m] of this.targets) this.keys.get(m)?.classList.remove('target', 'hand-L', 'hand-R');
    this.targets = new Map(targets);
    for (const [m, hand] of this.targets) this.keys.get(m)?.classList.add('target', `hand-${hand}`);
  }

  flash(midi: number, kind: Flash): void {
    const k = this.keys.get(midi);
    if (!k) return;
    clearTimeout(this.timers.get(midi));
    k.classList.remove('correct', 'wrong', 'early', 'late', 'heard');
    void k.offsetWidth; // restart the transition
    k.classList.add(kind);
    const ms = kind === 'early' || kind === 'late' ? MARK_MS : FLASH_MS;
    this.timers.set(midi, window.setTimeout(() => k.classList.remove(kind), ms));
  }
}
