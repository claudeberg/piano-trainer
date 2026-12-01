import { bindPointers } from './pointers';
import { midiToName, pitchClassName } from '../music/notes';
import type { Hand } from '../music/score';
import { keyLayout, BLACK_H, type KeyRect } from './layout';

/** correct: right (and on time, when timed). early/late: right but off the timing window. */
export type Flash = 'correct' | 'wrong' | 'early' | 'late' | 'heard';
const FLASHES: readonly Flash[] = ['correct', 'wrong', 'early', 'late', 'heard'];
/** Every class a key's highlight can have (colours in style.css, shared with the strip's miniature keys). */
export const KEY_STATES: readonly string[] = ['down', 'sounding', 'sound-L', 'sound-R', 'target', 'hand-L', 'hand-R', ...FLASHES];
const FLASH_MS = 350;
/** Early/late marks stay longer so they can be read. */
const MARK_MS = 700;

/** Pitch bend range, semitones each way (General MIDI's default bend range). */
export const BEND_RANGE = 2;
/** White-key width (CSS px) below which only the Cs are labelled: a "C4" label at 13 px is ~18 px wide. */
const LABEL_MIN_PX = 22;
/**
 * Keyboard height from the key width, not the screen: a finger touches only the
 * front of a key. 3.5 white-key widths, within 120-200 CSS px: at 120 px the
 * black keys (62 %) are 74 px long and the white keys show 46 px below them,
 * both above Apple's 44 pt minimum touch target.
 */
const HEIGHT_PER_WHITE = 3.5;
const HEIGHT_MIN_PX = 120;
const HEIGHT_MAX_PX = 200;
/** Vertical travel (CSS px) that does not bend, so a sideways slide with a wobbly finger stays in tune. */
const BEND_DEAD_PX = 10;

/**
 * Touch keyboard from DOM elements. Multi-touch via Pointer Events / Touch
 * Events: each finger is tracked by the keyboard, not by one key, so chords
 * work and a key held by two fingers sounds until both lift. A finger
 *  - changes key only when it leaves the width of the key it is on (sliding
 *    sideways plays each key it reaches and releases the one it left); moving
 *    up or down never changes key, even from a black key down into the white
 *    key below it, or off the keyboard;
 *  - bends the key it is on by its vertical distance from where it touched
 *    that key (after BEND_DEAD_PX), up to BEND_RANGE semitones at half a key
 *    height. A key slid onto starts in tune: a bend is not carried over, and
 *    the new key bends from where the finger reached it. The key shows the bend.
 */
export class Keyboard {
  readonly el: HTMLElement;
  private keys = new Map<number, HTMLElement>();
  /** True while a finger (or the mouse) holds a key: changing the range now would release it. */
  get pressed(): boolean { return this.fingers.size > 0; }
  /**
   * Called when any key's highlight changes, with every highlighted key's state classes
   * (KEY_STATES): held, sounding, to play (by hand), a right/wrong/early/late/heard flash.
   * Keys outside the range shown are included (the strip over the keys shows them all).
   */
  onStates: (states: ReadonlyMap<number, readonly string[]>) => void = () => {};
  private flashes = new Map<number, Flash>();
  private statesChanged(): void {
    const out = new Map<number, string[]>();
    const add = (m: number, ...c: string[]) => out.set(m, [...(out.get(m) ?? []), ...c]);
    for (const m of this.holds.keys()) add(m, 'down');
    for (const [m, hand] of this.sounding) add(m, 'sounding', ...(hand ? [`sound-${hand}`] : []));
    for (const [m, hand] of this.targets) add(m, 'target', `hand-${hand}`);
    for (const [m, f] of this.flashes) add(m, f);
    this.onStates(out);
  }

  /** White keys in the current range (their width decides how many keys are labelled). */
  private whites = 1;
  private targets = new Map<number, Hand>();
  private timers = new Map<number, number>();
  /** Keys heard sounding on the piano (lit like a pressed key from note start to end). */
  private sounding = new Map<number, Hand | null>();
  /** Key each finger is on (null: on the keyboard but between/outside keys). */
  private fingers = new Map<number, number | null>();
  /** How many fingers hold each key. */
  private holds = new Map<number, number>();
  /** Where each finger reached its key (bend reference) and its current bend in semitones. */
  private gestures = new Map<number, { y0: number; bend: number }>();

  constructor(
    private readonly onPress: (midi: number) => void,
    private readonly onRelease: (midi: number) => void,
    private readonly onBend: (midi: number, semitones: number) => void = () => {},
  ) {
    this.el = document.createElement('div');
    this.el.className = 'keyboard';
    this.el.addEventListener('contextmenu', (e) => e.preventDefault()); // right-click (or a long press) on a key is no menu
    new ResizeObserver(() => this.fitLabels()).observe(this.el);
    // A finger keeps reporting while it slides between keys (see bindPointers).
    bindPointers(this.el, {
      down: (e) => {
        e.preventDefault();
        // A press from a pointer still marked down means its release was lost:
        // release that first, or its key stays held and never sounds again.
        if (this.fingers.has(e.pointerId)) this.lift(e.pointerId);
        this.fingers.set(e.pointerId, null);
        this.gestures.set(e.pointerId, { y0: e.clientY, bend: 0 });
        this.moveFinger(e.pointerId, this.keyAt(e.clientX, e.clientY));
      },
      move: (e) => {
        const g = this.gestures.get(e.pointerId);
        if (!g || !this.fingers.has(e.pointerId)) return; // mouse hovering without a button
        // Key: changes only when the finger leaves the current key's width.
        const was = this.fingers.get(e.pointerId) ?? null;
        const r = was !== null ? this.keys.get(was)?.getBoundingClientRect() : undefined;
        const midi = r && e.clientX >= r.left && e.clientX <= r.right ? was : this.keyAt(e.clientX, e.clientY);
        if (midi !== was) {
          // Unbend the key left behind: another finger may still hold it.
          if (was !== null && g.bend) { this.hideBend(was); this.onBend(was, 0); }
          this.moveFinger(e.pointerId, midi);
          // The key slid onto starts in tune: its bend is measured from here.
          g.bend = 0;
          g.y0 = e.clientY;
        }
        if (midi === null) return;
        // Bend: vertical distance from the touch-down point, past a dead zone.
        const key = this.keys.get(midi)!;
        const half = key.getBoundingClientRect().height / 2;
        const dy = e.clientY - g.y0;
        const past = Math.sign(dy) * Math.max(0, Math.abs(dy) - BEND_DEAD_PX);
        const semitones = Math.max(-BEND_RANGE, Math.min(BEND_RANGE, (-past / half) * BEND_RANGE));
        if (semitones === g.bend) return;
        g.bend = semitones;
        this.onBend(midi, semitones);
        if (semitones === 0) this.hideBend(midi);
        else this.showBend(key, g.y0 + Math.sign(dy) * BEND_DEAD_PX, semitones);
      },
      up: (e) => this.lift(e.pointerId),
    });
    // Switching window or app mid-press can swallow the release: let go of everything.
    window.addEventListener('blur', () => this.liftAll());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.liftAll(); });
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

  private hideBend(midi: number): void {
    const key = this.keys.get(midi);
    key?.querySelector('.bend')?.remove();
    const label = key?.querySelector<HTMLElement>('.label');
    if (label) delete label.dataset.bend;
  }

  /** A finger (or the mouse) lets go: release its key and end its bend. */
  private lift(id: number): void {
    if (!this.fingers.has(id)) return;
    const midi = this.fingers.get(id);
    if (midi != null && this.gestures.get(id)?.bend) { this.hideBend(midi); this.onBend(midi, 0); }
    this.gestures.delete(id);
    this.moveFinger(id, null);
    this.fingers.delete(id);
  }

  private liftAll(): void {
    for (const id of [...this.fingers.keys()]) this.lift(id);
  }

  /**
   * MIDI note of the key under a screen point. Above or below the keyboard the
   * point is taken at the keyboard's edge, so a finger that has slid off it
   * vertically still plays the key column it is over.
   */
  private keyAt(x: number, y: number): number | null {
    const box = this.el.getBoundingClientRect();
    y = Math.max(box.top + 1, Math.min(box.bottom - 1, y));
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
      else { this.holds.delete(was); this.keys.get(was)?.classList.remove('down'); this.onRelease(was); this.statesChanged(); }
    }
    if (midi !== null) {
      const n = (this.holds.get(midi) ?? 0) + 1;
      this.holds.set(midi, n);
      if (n === 1) { this.keys.get(midi)?.classList.add('down'); this.onPress(midi); this.statesChanged(); }
    }
  }

  setRange(low: number, high: number): void {
    const keys = keyLayout(low, high);
    this.setLayout(keys, keys.filter((k) => !k.black).length);
  }

  /**
   * Lay out these keys (x, w: fractions of the keyboard's width; keys outside
   * 0..1 are off-screen, during a move between ranges), `whites` white keys
   * wide. Keys already there are kept, so a key held stays held; keys no longer
   * laid out are released.
   */
  setLayout(layout: readonly KeyRect[], whites: number): void {
    const want = new Set(layout.map((k) => k.midi));
    for (const [id, m] of [...this.fingers]) if (m !== null && !want.has(m)) this.moveFinger(id, null);
    for (const [m, el] of [...this.keys]) if (!want.has(m)) { el.remove(); this.keys.delete(m); }
    this.whites = whites;
    let order = true; // keys in pitch order in the page (later ones are drawn on top)
    let prev: HTMLElement | null = null;
    for (const k of layout) {
      let el = this.keys.get(k.midi);
      if (!el) {
        el = document.createElement('div');
        el.className = k.black ? 'key black' : 'key white';
        if (k.midi === 60) el.classList.add('middle-c');
        if (k.midi % 12 === 0) el.classList.add('c');
        el.dataset.midi = String(k.midi);
        if (k.black) el.style.height = `${BLACK_H * 100}%`;
        const label = document.createElement('span');
        label.className = 'label';
        label.dataset.label = pitchClassName(k.midi) === 'C' ? midiToName(k.midi) : pitchClassName(k.midi);
        el.append(label);
        this.keys.set(k.midi, el);
        if (this.targets.has(k.midi)) el.classList.add('target', `hand-${this.targets.get(k.midi)}`);
        if (this.sounding.has(k.midi)) { const h = this.sounding.get(k.midi); el.classList.add('sounding', ...(h ? [`sound-${h}`] : [])); }
        order = false;
      }
      if (prev && prev.nextElementSibling !== el) order = false;
      prev = el;
      el.style.left = `${k.x * 100}%`;
      el.style.width = `${k.w * 100}%`;
    }
    if (!order || this.el.firstElementChild !== this.keys.get(layout[0]?.midi)) {
      this.el.append(...layout.map((k) => this.keys.get(k.midi)!)); // moves the kept ones; nothing is released
    }
    this.fitLabels();
  }

  /**
   * Fit to the key width: the keyboard's height (see HEIGHT_PER_WHITE), and
   * with narrow keys (many keys on a small screen) only the Cs keep their name
   * (C4...), 7 keys apart so they never overlap; keys lit up still show theirs.
   */
  private fitLabels(): void {
    const w = this.el.clientWidth / this.whites;
    if (!(w > 0)) return; // not laid out (hidden)
    this.el.classList.toggle('c-labels', w < LABEL_MIN_PX);
    const h = Math.round(Math.max(HEIGHT_MIN_PX, Math.min(HEIGHT_MAX_PX, w * HEIGHT_PER_WHITE)));
    this.el.style.height = `${h}px`;
    // The pedal beside the keys matches their height.
    document.documentElement.style.setProperty('--keys-h', `${h}px`);
  }

  /** Keys to press now, coloured by hand. */
  setTargets(targets: ReadonlyMap<number, Hand>): void {
    for (const [m] of this.targets) this.keys.get(m)?.classList.remove('target', 'hand-L', 'hand-R');
    this.targets = new Map(targets);
    for (const [m, hand] of this.targets) this.keys.get(m)?.classList.add('target', `hand-${hand}`);
    this.statesChanged();
  }

  /**
   * A note started sounding (on) or ended: heard from the piano, or played back. Its key is lit
   * while it sounds: in its hand's colour when it has one (the song played back), else as pressed.
   */
  setSounding(midi: number, on: boolean, hand: Hand | null = null): void {
    if (on) this.sounding.set(midi, hand); else this.sounding.delete(midi);
    const k = this.keys.get(midi);
    k?.classList.remove('sounding', 'sound-L', 'sound-R');
    if (on) k?.classList.add('sounding', ...(hand ? [`sound-${hand}`] : []));
    this.statesChanged();
  }

  /** End every heard note (listening stopped: their ends will not come). */
  clearSounding(): void {
    for (const m of [...this.sounding.keys()]) this.setSounding(m, false);
  }

  flash(midi: number, kind: Flash): void {
    const k = this.keys.get(midi);
    clearTimeout(this.timers.get(midi));
    if (k) {
      k.classList.remove(...FLASHES);
      void k.offsetWidth; // restart the transition
      k.classList.add(kind);
    }
    this.flashes.set(midi, kind); // shown on the strip too, also for a key outside the range shown
    this.statesChanged();
    const ms = kind === 'early' || kind === 'late' ? MARK_MS : FLASH_MS;
    this.timers.set(midi, window.setTimeout(() => {
      this.keys.get(midi)?.classList.remove(kind);
      this.flashes.delete(midi);
      this.statesChanged();
    }, ms));
  }
}
