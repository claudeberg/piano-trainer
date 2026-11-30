import { bindPointers } from './pointers';
import { midiToName } from '../music/notes';
import { keyLayout, pianoEdges, nearestStop, moveEnd, panRange, PIANO_LOW, PIANO_HIGH } from './layout';
import type { KeyRange } from '../settings';

/**
 * Panel above the keyboard for choosing which part of the piano to show:
 * a miniature 88-key piano with two endstops that snap to octave boundaries,
 * a "Fit song" toggle (range follows each song) and Done.
 * Changes apply live through onChange; the caller saves them.
 */
export class RangePicker {
  readonly el: HTMLElement;
  private readonly track: HTMLElement;
  private readonly sel: HTMLElement;
  private readonly handles: Record<'low' | 'high', HTMLElement>;
  private readonly label: HTMLElement;
  private readonly fitBtn: HTMLButtonElement;
  private range: KeyRange = { fit: true, low: 48, high: 83 };
  /** Range shown while "Fit song" is on (the current song's). */
  private fitted: [number, number] = [48, 83];

  constructor(
    private readonly onChange: (r: KeyRange) => void,
    onDone: () => void,
  ) {
    this.el = document.createElement('section');
    this.el.className = 'rangepicker';
    this.el.hidden = true;

    this.track = document.createElement('div');
    this.track.className = 'rp-track';
    for (const k of keyLayout(PIANO_LOW, PIANO_HIGH)) {
      const key = document.createElement('div');
      key.className = k.black ? 'rp-key black' : 'rp-key';
      key.style.left = `${k.x * 100}%`;
      key.style.width = `${k.w * 100}%`;
      if (k.midi % 12 === 0) key.dataset.label = midiToName(k.midi);
      this.track.append(key);
    }
    this.sel = document.createElement('div');
    this.sel.className = 'rp-sel';
    this.handles = { low: this.makeHandle('low'), high: this.makeHandle('high') };
    this.track.append(this.sel, this.handles.low, this.handles.high);
    this.bindDrag();

    const row = document.createElement('div');
    row.className = 'rp-row';
    this.label = document.createElement('span');
    this.label.className = 'rp-label';
    this.fitBtn = document.createElement('button');
    this.fitBtn.type = 'button';
    this.fitBtn.textContent = 'Fit song';
    this.fitBtn.addEventListener('click', () => this.set({ ...this.range, fit: !this.range.fit }));
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'primary';
    done.textContent = 'Done';
    done.addEventListener('click', onDone);
    row.append(this.label, this.fitBtn, done);
    const clip = document.createElement('div');
    clip.className = 'rp-clip';
    clip.append(this.track);
    this.el.append(clip, row);
  }

  /** Show the stored range; `fitted` is what "Fit song" means for the current song. */
  show(range: KeyRange, fitted: [number, number]): void {
    this.range = { ...range };
    this.fitted = fitted;
    this.el.hidden = false;
    this.draw();
  }

  /** The current song changed while open: refresh what "Fit song" shows. */
  setFitted(fitted: [number, number]): void {
    this.fitted = fitted;
    if (!this.el.hidden) this.draw();
  }

  hide(): void { this.el.hidden = true; }

  private set(r: KeyRange): void {
    this.range = r;
    this.draw();
    this.onChange({ ...r });
  }

  private shown(): [number, number] {
    return this.range.fit ? this.fitted : [this.range.low, this.range.high];
  }

  private draw(): void {
    const [low, high] = this.shown();
    const [l, r] = pianoEdges(low, high);
    this.sel.style.left = `${l * 100}%`;
    this.sel.style.width = `${(r - l) * 100}%`;
    this.handles.low.style.left = `${l * 100}%`;
    this.handles.high.style.left = `${r * 100}%`;
    const n = high - low + 1;
    this.label.textContent = `${midiToName(low)}–${midiToName(high)} · ${n} keys${this.range.fit ? ' · fitted to song' : ''}`;
    this.fitBtn.setAttribute('aria-pressed', String(this.range.fit));
    this.el.classList.toggle('fit', this.range.fit);
  }

  private makeHandle(end: 'low' | 'high'): HTMLElement {
    const h = document.createElement('div');
    h.className = `rp-handle ${end}`;
    h.dataset.end = end;
    h.setAttribute('role', 'slider');
    h.setAttribute('aria-label', end === 'low' ? 'Lowest key' : 'Highest key');
    return h;
  }

  /**
   * Drag on the whole strip: a handle moves its own end, inside the selection
   * moves the whole range by octaves (same size), outside it moves the nearer end.
   */
  private bindDrag(): void {
    /** Panning keeps the range and finger position it started from. */
    let drag: { id: number; end: 'low' | 'high' | 'both'; els: HTMLElement[]; x0: number; from: [number, number] } | null = null;
    const octaveW = (() => { const [l, r] = pianoEdges(60, 71); return r - l; })();
    const move = (clientX: number) => {
      if (!drag) return;
      const box = this.track.getBoundingClientRect();
      const x = (clientX - box.left) / box.width;
      let low: number, high: number;
      if (drag.end === 'both') {
        const octaves = Math.round((x - drag.x0) / octaveW);
        if (octaves === 0 && this.range.fit) return; // a tap does not turn "Fit song" off
        [low, high] = panRange(drag.from, octaves);
      } else {
        [low, high] = moveEnd(this.shown(), drag.end, nearestStop(x, drag.end));
      }
      // Dragging while "Fit song" is on starts from the fitted range and turns fit off.
      if (this.range.fit || low !== this.range.low || high !== this.range.high) this.set({ fit: false, low, high });
    };
    bindPointers(this.track, {
      down: (e) => {
        if (drag) return; // one finger drags
        e.preventDefault();
        const box = this.track.getBoundingClientRect();
        const x = (e.clientX - box.left) / box.width;
        const onHandle = (e.target as HTMLElement | null)?.closest<HTMLElement>('.rp-handle');
        const [l, r] = pianoEdges(...this.shown());
        const end = (onHandle?.dataset.end as 'low' | 'high' | undefined)
          ?? (x > l && x < r ? 'both' : Math.abs(x - l) <= Math.abs(x - r) ? 'low' : 'high');
        const els = end === 'both' ? [this.handles.low, this.handles.high] : [this.handles[end]];
        drag = { id: e.pointerId, end, els, x0: x, from: this.shown() };
        for (const h of els) h.classList.add('drag');
        move(e.clientX);
      },
      move: (e) => { if (drag?.id === e.pointerId) move(e.clientX); },
      up: (e) => {
        if (drag?.id !== e.pointerId) return;
        for (const h of drag.els) h.classList.remove('drag');
        drag = null;
      },
    });
  }
}
