import { midiToName, pitchClassName } from '../music/notes';
import type { Hand } from '../music/score';
import { keyLayout, BLACK_H } from './layout';

/** correct: right (and on time, when timed). early/late: right but off the timing window. */
export type Flash = 'correct' | 'wrong' | 'early' | 'late';
const FLASH_MS = 350;
/** Early/late marks stay longer so they can be read. */
const MARK_MS = 700;

/**
 * Touch keyboard from DOM elements. Multi-touch via Pointer Events: each
 * finger (pointerId) is tracked by the keyboard, not by one key, so a finger
 * sliding across keys plays each key it reaches and releases the one it left
 * (glissando), and chords work. A key held by two fingers sounds until both lift.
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

  constructor(
    private readonly onPress: (midi: number) => void,
    private readonly onRelease: (midi: number) => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'keyboard';
    this.el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      // Capture on the keyboard so the finger keeps reporting while it slides between keys.
      this.el.setPointerCapture(e.pointerId);
      this.fingers.set(e.pointerId, null);
      this.moveFinger(e.pointerId, this.keyAt(e.clientX, e.clientY));
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!this.fingers.has(e.pointerId)) return; // mouse hovering without a button
      this.moveFinger(e.pointerId, this.keyAt(e.clientX, e.clientY));
    });
    const up = (e: PointerEvent) => {
      if (!this.fingers.has(e.pointerId)) return;
      this.moveFinger(e.pointerId, null);
      this.fingers.delete(e.pointerId);
    };
    this.el.addEventListener('pointerup', up);
    this.el.addEventListener('pointercancel', up);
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
    k.classList.remove('correct', 'wrong', 'early', 'late');
    void k.offsetWidth; // restart the transition
    k.classList.add(kind);
    const ms = kind === 'early' || kind === 'late' ? MARK_MS : FLASH_MS;
    this.timers.set(midi, window.setTimeout(() => k.classList.remove(kind), ms));
  }
}
