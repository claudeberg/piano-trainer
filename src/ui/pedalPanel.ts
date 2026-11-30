import type { PedalMode } from '../audio/sustain';
import { BEND_RANGE } from './keyboard';
import { bindPointers } from './pointers';

/**
 * Thin panel left of the notes and keys: a pitch-bend wheel and the pedal.
 *  - Wheel: drag up or down from where you touch, up to ±BEND_RANGE at half
 *    the wheel's height; springs back to centre on release, like a pitch wheel.
 *  - Pedal: held while touched; what holding it does is the pedal mode,
 *    chosen below it (hold to sustain, or hold to mute, see audio/sustain.ts).
 */
export interface PedalPanelHandlers {
  wheel(semitones: number): void;
  pedal(down: boolean): void;
  mode(mode: PedalMode): void;
}

const MODE_LABEL: Record<PedalMode, string> = { sustain: 'Sustain', mute: 'Mute' };

export class PedalPanel {
  readonly el: HTMLElement;
  private readonly thumb: HTMLElement;
  private readonly pedalEl: HTMLElement;
  private readonly modeBtns: HTMLButtonElement[];
  private wheelTouch: { id: number; y0: number } | null = null;
  private pedalTouches = new Set<number>();

  constructor(private readonly h: PedalPanelHandlers, mode: PedalMode) {
    this.el = document.createElement('aside');
    this.el.className = 'pedals';

    const wheel = document.createElement('div');
    wheel.className = 'wheel';
    wheel.title = 'Pitch bend: drag up or down';
    this.thumb = document.createElement('div');
    this.thumb.className = 'wheel-thumb';
    wheel.append(this.thumb);

    this.pedalEl = document.createElement('div');
    this.pedalEl.className = 'pedal';
    this.pedalEl.setAttribute('role', 'button');
    this.pedalEl.setAttribute('aria-pressed', 'false');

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
    this.el.append(wheel, this.pedalEl, seg);
    this.setMode(mode);

    bindPointers(wheel, {
      down: (e) => {
        e.preventDefault();
        if (this.wheelTouch) return; // one finger on the wheel
        this.wheelTouch = { id: e.pointerId, y0: e.clientY };
        this.thumb.classList.remove('spring');
      },
      move: (e) => {
        const t = this.wheelTouch;
        if (t?.id !== e.pointerId) return;
        const half = wheel.getBoundingClientRect().height / 2;
        const st = Math.max(-BEND_RANGE, Math.min(BEND_RANGE, (-(e.clientY - t.y0) / half) * BEND_RANGE));
        this.showWheel(st, half);
        h.wheel(st);
      },
      up: (e) => {
        if (this.wheelTouch?.id !== e.pointerId) return;
        this.wheelTouch = null;
        this.thumb.classList.add('spring');
        this.showWheel(0, 0);
        h.wheel(0);
      },
    });

    bindPointers(this.pedalEl, {
      down: (e) => {
        e.preventDefault();
        this.pedalTouches.add(e.pointerId);
        this.showPedal(true);
      },
      move: () => { /* held wherever the finger slides */ },
      up: (e) => {
        if (!this.pedalTouches.delete(e.pointerId) || this.pedalTouches.size) return;
        this.showPedal(false);
      },
    });
    // Switching window or app mid-press can swallow the release: let go of the pedal.
    window.addEventListener('blur', () => this.letGo());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.letGo(); });
  }

  setMode(mode: PedalMode): void {
    this.pedalEl.textContent = MODE_LABEL[mode];
    for (const b of this.modeBtns) b.setAttribute('aria-checked', String(b.dataset.mode === mode));
  }

  private letGo(): void {
    if (!this.pedalTouches.size) return;
    this.pedalTouches.clear();
    this.showPedal(false);
  }

  private showPedal(down: boolean): void {
    if (this.pedalEl.getAttribute('aria-pressed') === String(down)) return;
    this.pedalEl.setAttribute('aria-pressed', String(down));
    this.h.pedal(down);
  }

  /** Thumb offset: full travel (to the wheel's edge) at ±BEND_RANGE. */
  private showWheel(semitones: number, half: number): void {
    const travel = Math.max(0, half - this.thumb.offsetHeight / 2);
    this.thumb.style.transform = `translateY(${(-semitones / BEND_RANGE) * travel}px)`;
  }
}
