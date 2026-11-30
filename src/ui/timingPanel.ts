import { SPEED_MIN, SPEED_MAX, type TimingOptions, type EarlyPress, type LatePress } from '../timing';

/**
 * Panel above the keyboard with the timing choices: what an early press and
 * a late note do, the timing window, timing marks and speed.
 * Changes apply live through onChange; the caller saves them.
 */
export interface TimingChoices { timing: TimingOptions; marks: boolean }

type Row<T> = { label: string; choices: [T, string][]; get: (c: TimingChoices) => T; set: (c: TimingChoices, v: T) => void };

const ROWS: Row<unknown>[] = [
  {
    label: 'Early press',
    choices: [['nothing', 'Nothing'], ['catchup', 'Catch up'], ['miss', 'Miss']] as [EarlyPress, string][],
    get: (c) => c.timing.early, set: (c, v) => { c.timing.early = v as EarlyPress; },
  },
  {
    label: 'Late note',
    choices: [['wait', 'Wait forever'], ['wait1', 'Wait 1 beat'], ['miss', 'Miss']] as [LatePress, string][],
    get: (c) => c.timing.late, set: (c, v) => { c.timing.late = v as LatePress; },
  },
  {
    label: 'Key timing',
    choices: [[0.1, 'Tight ±0.1 s'], [0.2, 'Normal ±0.2 s'], [0.4, 'Loose ±0.4 s']],
    get: (c) => c.timing.windowS, set: (c, v) => { c.timing.windowS = v as number; },
  },
  {
    label: 'Timing marks',
    choices: [[false, 'No'], [true, 'Yes']],
    get: (c) => c.marks, set: (c, v) => { c.marks = v as boolean; },
  },
] as Row<unknown>[];

export class TimingPanel {
  readonly el: HTMLElement;
  private choices: TimingChoices = { timing: { early: 'nothing', late: 'wait', windowS: 0.2, speed: 1 }, marks: false };
  private readonly buttons: { row: Row<unknown>; value: unknown; el: HTMLButtonElement }[] = [];
  private readonly speed: HTMLInputElement;
  private readonly speedOut: HTMLOutputElement;

  constructor(private readonly onChange: (c: TimingChoices) => void, onDone: () => void) {
    this.el = document.createElement('section');
    this.el.className = 'timingpanel';
    this.el.hidden = true;

    const grid = document.createElement('div');
    grid.className = 'tp-grid';
    for (const row of ROWS) {
      const label = document.createElement('span');
      label.className = 'tp-label';
      label.textContent = row.label;
      const seg = document.createElement('div');
      seg.className = 'seg';
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', row.label);
      for (const [value, text] of row.choices) {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.textContent = text;
        b.addEventListener('click', () => { row.set(this.choices, value); this.changed(); });
        seg.append(b);
        this.buttons.push({ row, value, el: b });
      }
      grid.append(label, seg);
    }

    const speedLabel = document.createElement('span');
    speedLabel.className = 'tp-label';
    speedLabel.textContent = 'Speed';
    const speedWrap = document.createElement('div');
    speedWrap.className = 'tp-speed';
    this.speed = document.createElement('input');
    this.speed.type = 'range';
    this.speed.min = String(SPEED_MIN * 100);
    this.speed.max = String(SPEED_MAX * 100);
    this.speed.step = '5';
    this.speed.setAttribute('aria-label', 'Speed');
    this.speedOut = document.createElement('output');
    this.speed.addEventListener('input', () => { this.choices.timing.speed = Number(this.speed.value) / 100; this.changed(); });
    speedWrap.append(this.speed, this.speedOut);
    grid.append(speedLabel, speedWrap);

    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'primary tp-done';
    done.textContent = 'Done';
    done.addEventListener('click', onDone);
    this.el.append(grid, done);
  }

  show(c: TimingChoices): void {
    this.choices = { timing: { ...c.timing }, marks: c.marks };
    this.el.hidden = false;
    this.draw();
  }

  hide(): void { this.el.hidden = true; }

  private changed(): void {
    this.draw();
    this.onChange({ timing: { ...this.choices.timing }, marks: this.choices.marks });
  }

  private draw(): void {
    for (const b of this.buttons) b.el.setAttribute('aria-checked', String(b.row.get(this.choices) === b.value));
    const pct = Math.round(this.choices.timing.speed * 100);
    this.speed.value = String(pct);
    this.speedOut.textContent = `${pct}%`;
  }
}
