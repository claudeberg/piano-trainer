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
 * finger gets its own pointerId and capture, so chords work.
 */
export class Keyboard {
  readonly el: HTMLElement;
  private keys = new Map<number, HTMLElement>();
  private targets = new Map<number, Hand>();
  private timers = new Map<number, number>();

  constructor(
    private readonly onPress: (midi: number) => void,
    private readonly onRelease: (midi: number) => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'keyboard';
  }

  setRange(low: number, high: number): void {
    this.el.replaceChildren();
    this.keys.clear();
    for (const k of keyLayout(low, high)) {
      const el = document.createElement('div');
      el.className = k.black ? 'key black' : 'key white';
      if (k.midi === 60) el.classList.add('middle-c');
      el.style.left = `${k.x * 100}%`;
      el.style.width = `${k.w * 100}%`;
      if (k.black) el.style.height = `${BLACK_H * 100}%`;
      const label = document.createElement('span');
      label.className = 'label';
      label.dataset.label = pitchClassName(k.midi) === 'C' ? midiToName(k.midi) : pitchClassName(k.midi);
      el.append(label);
      this.bindPointer(el, k.midi);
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

  private bindPointer(k: HTMLElement, midi: number): void {
    const down = new Set<number>();
    k.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      k.setPointerCapture(e.pointerId);
      if (down.size === 0) { k.classList.add('down'); this.onPress(midi); }
      down.add(e.pointerId);
    });
    const up = (e: PointerEvent) => {
      if (!down.delete(e.pointerId)) return;
      if (down.size === 0) { k.classList.remove('down'); this.onRelease(midi); }
    };
    k.addEventListener('pointerup', up);
    k.addEventListener('pointercancel', up);
  }
}
