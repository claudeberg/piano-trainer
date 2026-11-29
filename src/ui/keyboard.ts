import { isBlackKey, midiToName, pitchClassName } from '../music/notes';

export type Flash = 'correct' | 'wrong';

const FLASH_MS = 350;
// Black key width as a fraction of a white key, and its height as a fraction
// of the keyboard height. Close to real proportions (13.7 mm vs 23.5 mm).
const BLACK_W = 0.6;
const BLACK_H = 0.62;

/**
 * Touch keyboard rendered from DOM elements. Multi-touch via Pointer Events:
 * each finger gets its own pointerId and capture, so chords and rolls work.
 */
export class Keyboard {
  readonly el: HTMLElement;
  private keys = new Map<number, HTMLElement>();
  private target: number | null = null;
  private timers = new Map<number, number>();

  constructor(
    private readonly onPress: (midi: number) => void,
    private readonly onRelease: (midi: number) => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'keyboard';
  }

  /** Rebuild for an inclusive MIDI range; both ends should be white keys. */
  setRange(low: number, high: number): void {
    this.el.replaceChildren();
    this.keys.clear();
    const whites: number[] = [];
    for (let m = low; m <= high; m++) if (!isBlackKey(m)) whites.push(m);
    const ww = 100 / whites.length; // white key width, % of keyboard

    let wi = 0;
    for (let m = low; m <= high; m++) {
      const black = isBlackKey(m);
      const k = document.createElement('div');
      k.className = black ? 'key black' : 'key white';
      if (m === 60) k.classList.add('middle-c');
      k.dataset.midi = String(m);
      if (black) {
        // Centred on the boundary between the two adjacent white keys.
        k.style.left = `${wi * ww - (BLACK_W * ww) / 2}%`;
        k.style.width = `${BLACK_W * ww}%`;
        k.style.height = `${BLACK_H * 100}%`;
      } else {
        k.style.left = `${wi * ww}%`;
        k.style.width = `${ww}%`;
        wi++;
      }
      const label = document.createElement('span');
      label.className = 'label';
      label.dataset.label = pitchClassName(m) === 'C' ? midiToName(m) : pitchClassName(m);
      k.append(label);
      this.bindPointer(k, m);
      this.el.append(k);
      this.keys.set(m, k);
    }
    this.setTarget(this.target);
  }

  setTarget(midi: number | null): void {
    if (this.target !== null) this.keys.get(this.target)?.classList.remove('target');
    this.target = midi;
    if (midi !== null) this.keys.get(midi)?.classList.add('target');
  }

  flash(midi: number, kind: Flash): void {
    const k = this.keys.get(midi);
    if (!k) return;
    clearTimeout(this.timers.get(midi));
    k.classList.remove('correct', 'wrong');
    void k.offsetWidth; // restart the CSS transition
    k.classList.add(kind);
    this.timers.set(midi, window.setTimeout(() => k.classList.remove(kind), FLASH_MS));
  }

  private bindPointer(k: HTMLElement, midi: number): void {
    const down = new Set<number>();
    k.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      k.setPointerCapture(e.pointerId);
      if (down.size === 0) {
        k.classList.add('down');
        this.onPress(midi);
      }
      down.add(e.pointerId);
    });
    const up = (e: PointerEvent) => {
      if (!down.delete(e.pointerId)) return;
      if (down.size === 0) {
        k.classList.remove('down');
        this.onRelease(midi);
      }
    };
    k.addEventListener('pointerup', up);
    k.addEventListener('pointercancel', up);
  }
}

/** Keyboard range for a set of notes: whole octaves C..B, at least two octaves. */
export function rangeFor(notes: readonly number[]): [number, number] {
  const min = Math.min(...notes);
  const max = Math.max(...notes);
  let low = Math.floor(min / 12) * 12;      // C at or below min
  let high = Math.floor(max / 12) * 12 + 11; // B at or above max
  if (high - low + 1 < 24) high = low + 23;
  return [low, high];
}
