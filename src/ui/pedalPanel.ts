import type { PedalMode } from '../audio/sustain';
import { BEND_RANGE } from './keyboard';
import { bindPointers } from './pointers';

/**
 * Thin panel left of the notes and keys: a pitch-bend wheel, the wah and
 * vibrato pedals, and the sustain pedal.
 *  - Wheel: drag up or down from where you touch, up to ±BEND_RANGE at half
 *    the wheel's height; springs back to centre on release, like a pitch wheel.
 *  - Pedals: pressed while touched, as far as where the finger is on them:
 *    the top barely, the bottom all the way (see DepthPedal).
 *    Wah: the sweep from heel (top) to toe (bottom). Vibrato: how much.
 *    Sustain: what pressing it does is the pedal mode, chosen below it
 *    (sustain, or mute, see audio/sustain.ts), half-pedalling included.
 */
export interface PedalPanelHandlers {
  wheel(semitones: number): void;
  /** Sustain pedal pressed this far (0 up .. 1 down). */
  pedal(depth: number): void;
  mode(mode: PedalMode): void;
  /** Wah pedal position (0 heel .. 1 toe); null: up. */
  wah(pos: number | null): void;
  /** Vibrato pedal: 0 (none, up) .. 1. */
  vibrato(amount: number): void;
}

/** Fraction of a pedal's height, from its top, at which it is pressed all the way (the bottom stretch is all the way). */
const FULL_AT = 0.9;

/**
 * A pedal pressed by touch: pressed while a finger is on it, as far as where
 * the finger is (top: barely, from FULL_AT of its height down: all the way);
 * sliding the finger changes it. With several fingers, the deepest counts.
 * Shown as a fill down to the depth.
 */
class DepthPedal {
  readonly el: HTMLElement;
  private readonly label: HTMLElement;
  private readonly fingers = new Map<number, number>();

  constructor(cls: string, title: string, private readonly onDepth: (depth: number | null) => void) {
    this.el = document.createElement('div');
    this.el.className = `pedal ${cls}`;
    this.el.title = title;
    this.el.setAttribute('role', 'slider');
    this.el.setAttribute('aria-valuemin', '0');
    this.el.setAttribute('aria-valuemax', '100');
    this.el.setAttribute('aria-pressed', 'false');
    this.label = document.createElement('span');
    this.el.append(this.label);
    const at = (y: number) => {
      const r = this.el.getBoundingClientRect();
      return Math.max(0, Math.min(1, (y - r.top) / (r.height * FULL_AT)));
    };
    bindPointers(this.el, {
      down: (e) => { e.preventDefault(); this.fingers.set(e.pointerId, at(e.clientY)); this.changed(); },
      move: (e) => { if (!this.fingers.has(e.pointerId)) return; this.fingers.set(e.pointerId, at(e.clientY)); this.changed(); },
      up: (e) => { if (this.fingers.delete(e.pointerId)) this.changed(); },
    });
    // Switching window or app mid-press can swallow the release: let go.
    window.addEventListener('blur', () => this.letGo());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.letGo(); });
  }

  set text(t: string) { this.label.textContent = t; }

  private letGo(): void {
    if (!this.fingers.size) return;
    this.fingers.clear();
    this.changed();
  }

  private changed(): void {
    const d = this.fingers.size ? Math.max(...this.fingers.values()) : null;
    this.el.style.setProperty('--depth', String(d ?? 0));
    this.el.setAttribute('aria-pressed', String(d !== null));
    this.el.setAttribute('aria-valuenow', String(Math.round((d ?? 0) * 100)));
    this.onDepth(d);
  }
}

const MODE_LABEL: Record<PedalMode, string> = { sustain: 'Sustain', mute: 'Mute' };

export class PedalPanel {
  readonly el: HTMLElement;
  /** The ribbed drum seen through the wheel's slot (its ribs roll with the bend). */
  private readonly drum: HTMLElement;
  /** The notch on the drum that marks the centre (follows the bend). */
  private readonly thumb: HTMLElement;
  private readonly sustain: DepthPedal;
  private readonly modeBtns: HTMLButtonElement[];
  private wheelTouch: { id: number; y0: number } | null = null;

  constructor(h: PedalPanelHandlers, mode: PedalMode) {
    this.el = document.createElement('aside');
    this.el.className = 'pedals';

    const wheel = document.createElement('div');
    wheel.className = 'wheel';
    wheel.title = 'Pitch bend: drag up or down';
    // A pitch wheel seen from the front: a drum in a slot, ribbed, shaded round, with a centre notch.
    this.drum = document.createElement('div');
    this.drum.className = 'wheel-drum';
    this.thumb = document.createElement('div');
    this.thumb.className = 'wheel-thumb';
    this.drum.append(this.thumb);
    wheel.append(this.drum);

    const wah = new DepthPedal('effect', 'Wah: touch and slide; top is heel (dark), bottom is toe (bright)', (d) => h.wah(d));
    wah.text = 'Wah';
    const vibrato = new DepthPedal('effect', 'Vibrato: touch; the lower, the wider', (d) => h.vibrato(d ?? 0));
    vibrato.text = 'Vibrato';
    this.sustain = new DepthPedal('sustain', 'Pedal: touch; the lower, the further it is pressed', (d) => h.pedal(d ?? 0));

    const seg = document.createElement('div');
    seg.className = 'seg pedal-mode';
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Pedal');
    this.modeBtns = (['sustain', 'mute'] as const).map((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.mode = m;
      b.textContent = MODE_LABEL[m];
      b.title = m === 'sustain' ? 'Hold the pedal to sustain' : 'Notes sustain; hold the pedal to mute them';
      b.addEventListener('click', () => { this.setMode(m); h.mode(m); });
      return b;
    });
    seg.append(...this.modeBtns);
    this.el.append(wheel, wah.el, vibrato.el, this.sustain.el, seg);
    this.setMode(mode);

    bindPointers(wheel, {
      down: (e) => {
        e.preventDefault();
        if (this.wheelTouch) return; // one finger on the wheel
        this.wheelTouch = { id: e.pointerId, y0: e.clientY };
        wheel.classList.remove('spring');
      },
      move: (e) => {
        const t = this.wheelTouch;
        if (t?.id !== e.pointerId) return;
        const half = wheel.getBoundingClientRect().height / 2;
        const st = Math.max(-BEND_RANGE, Math.min(BEND_RANGE, (-(e.clientY - t.y0) / half) * BEND_RANGE));
        this.showWheel(st);
        h.wheel(st);
      },
      up: (e) => {
        if (this.wheelTouch?.id !== e.pointerId) return;
        this.wheelTouch = null;
        wheel.classList.add('spring');
        this.showWheel(0);
        h.wheel(0);
      },
    });

  }

  setMode(mode: PedalMode): void {
    this.sustain.text = MODE_LABEL[mode];
    for (const b of this.modeBtns) b.setAttribute('aria-checked', String(b.dataset.mode === mode));
  }

  /** Notch and ribs: full travel (to the drum's edge) at ±BEND_RANGE. */
  private showWheel(semitones: number): void {
    const travel = Math.max(0, this.drum.clientHeight / 2 - this.thumb.offsetHeight / 2);
    const y = (-semitones / BEND_RANGE) * travel;
    this.thumb.style.transform = `translateY(${y}px)`;
    this.drum.style.backgroundPositionY = `${y}px`; // the ribs roll with the notch
  }
}
