import { T60_TAUS, type SoundDef } from '../audio/synth';
import { HARMONICS, LIMITS, cloneSound } from '../audio/instruments';
import { bindPointers } from './pointers';

/**
 * Instrument builder: a panel above the keyboard (play while tweaking) that
 * edits every setting of a sound: harmonic mix (drawbars), envelope, sustain
 * fade, loudness, wah and vibrato. Each change goes to `change` at once; the
 * caller stores it (copying a built-in sound first) and plays it. A slider or
 * drawbar let go plays `preview`. The recorded piano has no harmonics or
 * envelope of its own to edit: only its fade, release and loudness.
 *
 * Times shown are times to silence (-60 dB = T60_TAUS time constants) for
 * decay and release, so all three read as "how long".
 */
export interface InstrumentPanelHandlers {
  change(def: SoundDef): void;
  preview(): void;
  copy(): void;
  remove(): void;
  done(): void;
}

type Group = 'env' | 'wah' | 'vib';
interface Slider {
  label: string;
  group: Group;
  /** Shown for the recorded piano too. */
  sampled?: boolean;
  range: readonly [number, number];
  log?: boolean;
  /** Label of the slider's top end, which means "none" (get returns undefined). */
  none?: string;
  get(d: SoundDef): number | undefined;
  set(d: SoundDef, v: number | undefined): void;
  fmt(v: number): string;
}

const secs = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(1)} s`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const t60 = ([lo, hi]: readonly [number, number]) => [lo * T60_TAUS, hi * T60_TAUS] as const;
/** Default wah and vibrato when switched on (the otamatone's). */
const WAH_ON = { from: 1.2, to: 6, timeS: 0.15, q: 6 };
const VIB_ON = { rateHz: 6, cents: 30, delayS: 0.25 };

const SLIDERS: Slider[] = [
  { label: 'Attack', group: 'env', range: LIMITS.attackS, log: true, get: (d) => d.attackS, set: (d, v) => { d.attackS = v!; }, fmt: secs },
  { label: 'Decay', group: 'env', range: t60(LIMITS.decayTauS), log: true, get: (d) => d.decayTauS * T60_TAUS, set: (d, v) => { d.decayTauS = v! / T60_TAUS; }, fmt: secs },
  { label: 'Sustain level', group: 'env', range: LIMITS.sustain, get: (d) => d.sustain, set: (d, v) => { d.sustain = v!; }, fmt: pct },
  { label: 'Sustain fade', group: 'env', sampled: true, range: LIMITS.fadeS, log: true, none: 'Never', get: (d) => d.fadeS, set: (d, v) => { if (v === undefined) delete d.fadeS; else d.fadeS = v; }, fmt: secs },
  { label: 'Release', group: 'env', sampled: true, range: t60(LIMITS.releaseTauS), log: true, get: (d) => d.releaseTauS * T60_TAUS, set: (d, v) => { d.releaseTauS = v! / T60_TAUS; }, fmt: secs },
  { label: 'Loudness', group: 'env', sampled: true, range: LIMITS.level, get: (d) => d.level, set: (d, v) => { d.level = v!; }, fmt: pct },
  { label: 'Wah from', group: 'wah', range: LIMITS.wahFrom, log: true, get: (d) => d.wah?.from, set: (d, v) => { d.wah!.from = v!; }, fmt: (v) => `×${v.toFixed(1)}` },
  { label: 'Wah to', group: 'wah', range: LIMITS.wahTo, log: true, get: (d) => d.wah?.to, set: (d, v) => { d.wah!.to = v!; }, fmt: (v) => `×${v.toFixed(1)}` },
  { label: 'Wah time', group: 'wah', range: LIMITS.wahTimeS, log: true, get: (d) => d.wah?.timeS, set: (d, v) => { d.wah!.timeS = v!; }, fmt: secs },
  { label: 'Resonance', group: 'wah', range: LIMITS.wahQ, log: true, get: (d) => d.wah?.q, set: (d, v) => { d.wah!.q = v!; }, fmt: (v) => v.toFixed(1) },
  { label: 'Vibrato rate', group: 'vib', range: LIMITS.vibRateHz, get: (d) => d.vibrato?.rateHz, set: (d, v) => { d.vibrato!.rateHz = v!; }, fmt: (v) => `${v.toFixed(1)} Hz` },
  { label: 'Vibrato depth', group: 'vib', range: LIMITS.vibCents, get: (d) => d.vibrato?.cents, set: (d, v) => { d.vibrato!.cents = v!; }, fmt: (v) => `${Math.round(v)} ¢` },
  { label: 'Vibrato delay', group: 'vib', range: LIMITS.vibDelayS, get: (d) => d.vibrato?.delayS, set: (d, v) => { d.vibrato!.delayS = v!; }, fmt: secs },
];

/** Slider positions: 0..STEPS; with a "none" end, STEPS itself is none and values use 0..STEPS-1. */
const STEPS = 1000;

function toPos(s: Slider, v: number | undefined): number {
  const top = s.none ? STEPS - 1 : STEPS;
  if (v === undefined) return s.none ? STEPS : 0;
  const [lo, hi] = s.range;
  const f = s.log ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo);
  return Math.round(Math.max(0, Math.min(1, f)) * top);
}

function fromPos(s: Slider, x: number): number | undefined {
  if (s.none && x >= STEPS) return undefined;
  const top = s.none ? STEPS - 1 : STEPS;
  const [lo, hi] = s.range, f = x / top;
  // Rounded to 4 significant digits so stored values stay tidy (and inside the limits).
  const v = s.log ? lo * (hi / lo) ** f : lo + (hi - lo) * f;
  return Math.min(hi, Math.max(lo, Number(v.toPrecision(4))));
}

export class InstrumentPanel {
  readonly el: HTMLElement;
  private def!: SoundDef;
  private own = false;
  private readonly name: HTMLInputElement;
  private readonly note: HTMLElement;
  private readonly delBtn: HTMLButtonElement;
  private readonly bars: HTMLElement[] = [];
  private readonly harm: HTMLElement;
  private readonly rows: { s: Slider; row: HTMLElement[]; input: HTMLInputElement; out: HTMLOutputElement }[] = [];
  private readonly toggles: { group: 'wah' | 'vib'; row: HTMLElement[]; box: HTMLInputElement }[] = [];

  constructor(private readonly h: InstrumentPanelHandlers) {
    this.el = document.createElement('section');
    this.el.className = 'instpanel';
    this.el.hidden = true;

    const head = document.createElement('div');
    head.className = 'ib-head';
    this.name = document.createElement('input');
    this.name.type = 'text';
    this.name.maxLength = 60;
    this.name.setAttribute('aria-label', 'Instrument name');
    this.name.addEventListener('input', () => {
      if (!this.name.value.trim()) return; // a name is required: keep the last one
      this.def.name = this.name.value.trim();
      this.changed();
    });
    this.note = document.createElement('span');
    this.note.className = 'ib-note';
    const button = (text: string, title: string, fn: () => void, cls = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.title = title;
      if (cls) b.className = cls;
      b.addEventListener('click', fn);
      return b;
    };
    this.delBtn = button('Delete', 'Delete this instrument', () => h.remove(), 'danger');
    head.append(this.name, this.note,
      button('Copy', 'Make a new instrument from this one', () => h.copy()),
      this.delBtn,
      button('Done', 'Close the instrument builder', () => h.done(), 'primary'));

    // Harmonic drawbars: drag up/down on a bar, or across bars to draw the mix.
    this.harm = document.createElement('div');
    this.harm.className = 'ib-harm';
    const harmLabel = document.createElement('span');
    harmLabel.className = 'tp-label';
    harmLabel.textContent = 'Harmonics';
    const barsEl = document.createElement('div');
    barsEl.className = 'ib-bars';
    barsEl.setAttribute('aria-label', 'Harmonics: drag the bars');
    for (let i = 0; i < HARMONICS; i++) {
      const b = document.createElement('div');
      b.className = 'ib-bar';
      b.dataset.n = String(i + 1);
      b.append(document.createElement('div'));
      barsEl.append(b);
      this.bars.push(b);
    }
    let dragging: number | null = null;
    const setAt = (x: number, y: number) => {
      const r = barsEl.getBoundingClientRect();
      const i = Math.floor(((x - r.left) / r.width) * HARMONICS);
      if (i < 0 || i >= HARMONICS) return;
      const v = Math.round(Math.max(0, Math.min(1, (r.bottom - y) / r.height)) * 100) / 100;
      const hs = [...this.def.harmonics];
      while (hs.length < HARMONICS) hs.push(0);
      hs[i] = v;
      if (!hs.some((x) => x > 0)) return; // all silent: not a sound
      while (hs.length > 1 && hs[hs.length - 1] === 0) hs.pop();
      this.def.harmonics = hs;
      this.drawBars();
      this.changed();
    };
    bindPointers(barsEl, {
      down: (e) => { e.preventDefault(); if (dragging === null) { dragging = e.pointerId; setAt(e.clientX, e.clientY); } },
      move: (e) => { if (dragging === e.pointerId) setAt(e.clientX, e.clientY); },
      up: (e) => { if (dragging !== e.pointerId) return; dragging = null; h.preview(); },
    });
    this.harm.append(harmLabel, barsEl);

    // One grid per group (envelope, wah, vibrato); wah and vibrato headed by their switch.
    const groups = document.createElement('div');
    groups.className = 'ib-groups';
    let grid = document.createElement('div');
    grid.className = 'ib-grid';
    groups.append(grid);
    let group: Group = 'env';
    for (const s of SLIDERS) {
      if (s.group !== group) {
        group = s.group;
        grid = document.createElement('div');
        grid.className = 'ib-grid';
        groups.append(grid);
        const g = group as 'wah' | 'vib';
        const label = document.createElement('label');
        label.className = 'tp-label ib-toggle';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.addEventListener('change', () => {
          if (g === 'wah') { if (box.checked) this.def.wah = { ...WAH_ON }; else delete this.def.wah; }
          else if (box.checked) this.def.vibrato = { ...VIB_ON }; else delete this.def.vibrato;
          this.draw();
          this.changed();
          h.preview();
        });
        label.append(box, g === 'wah' ? ' Wah' : ' Vibrato');
        grid.append(label);
        this.toggles.push({ group: g, row: [label], box });
      }
      const label = document.createElement('span');
      label.className = 'tp-label';
      label.textContent = s.label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = String(STEPS);
      input.setAttribute('aria-label', s.label);
      const out = document.createElement('output');
      input.addEventListener('input', () => {
        s.set(this.def, fromPos(s, Number(input.value)));
        this.drawRow(s, input, out);
        this.changed();
      });
      input.addEventListener('change', () => h.preview());
      grid.append(label, input, out);
      this.rows.push({ s, row: [label, input, out], input, out });
    }

    const body = document.createElement('div');
    body.className = 'ib-body';
    body.append(this.harm, groups);
    this.el.append(head, body);
  }

  /** Edit `def` (a copy is edited); `own`: one of the user's instruments, not a built-in. */
  show(def: SoundDef, own: boolean): void {
    this.def = cloneSound(def);
    this.el.hidden = false;
    this.name.value = def.name;
    this.setOwn(own);
    this.draw();
  }

  /** After a built-in was copied for editing: now the user's, under this name. */
  setOwn(own: boolean, name?: string): void {
    if (name !== undefined) { this.def.name = name; this.name.value = name; }
    this.own = own;
    this.delBtn.hidden = !own;
    this.drawNote();
  }

  private drawNote(): void {
    this.note.textContent = [
      this.own ? '' : 'Built-in: changing it makes your own copy.',
      this.def.sampled ? 'Recorded piano: only fade, release and loudness.' : '',
    ].filter(Boolean).join(' ');
  }

  hide(): void { this.el.hidden = true; }

  private changed(): void {
    this.h.change(cloneSound(this.def));
  }

  private draw(): void {
    const sampled = !!this.def.sampled;
    this.harm.hidden = sampled;
    this.drawNote();
    this.drawBars();
    for (const t of this.toggles) {
      const on = t.group === 'wah' ? !!this.def.wah : !!this.def.vibrato;
      t.box.checked = on;
      for (const e of t.row) e.hidden = sampled;
    }
    for (const r of this.rows) {
      const groupOff = (r.s.group === 'wah' && !this.def.wah) || (r.s.group === 'vib' && !this.def.vibrato);
      for (const e of r.row) e.hidden = (sampled && !r.s.sampled) || groupOff;
      if (!groupOff) this.drawRow(r.s, r.input, r.out);
    }
  }

  private drawRow(s: Slider, input: HTMLInputElement, out: HTMLOutputElement): void {
    const v = s.get(this.def);
    input.value = String(toPos(s, v));
    out.textContent = v === undefined ? s.none ?? '' : s.fmt(v);
  }

  private drawBars(): void {
    this.bars.forEach((b, i) => {
      (b.firstChild as HTMLElement).style.height = `${(this.def.harmonics[i] ?? 0) * 100}%`;
    });
  }
}
