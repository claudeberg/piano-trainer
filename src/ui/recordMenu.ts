import type { RecordSource } from '../settings';

/** Hold time (ms) that turns a press into a long press: iOS's own long-press delay is about this. */
const LONG_PRESS_MS = 450;
/** Finger travel (CSS px) that cancels a long press (it is a scroll or a slip, not a hold). */
const LONG_PRESS_SLOP_PX = 10;
/** Gap (CSS px) between the button and the menu under it. */
const MENU_GAP_PX = 6;

/**
 * Calls onLong when the element is held (touch, pen or mouse) or right-clicked.
 * The click that ends a hold is swallowed, so a hold never also taps.
 */
export function onLongPress(el: HTMLElement, onLong: () => void): void {
  let timer = 0;
  let start: { x: number; y: number } | null = null;
  let swallowClick = false;
  const cancel = () => { clearTimeout(timer); start = null; };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    swallowClick = false;
    start = { x: e.clientX, y: e.clientY };
    timer = window.setTimeout(() => { start = null; swallowClick = true; onLong(); }, LONG_PRESS_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > LONG_PRESS_SLOP_PX) cancel();
  });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(t, cancel);
  // Capture: runs before the button's own click handler, which then never sees it.
  el.addEventListener('click', (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, { capture: true });
  // Right-click (mouse), and Android's long-press menu: open ours instead.
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); cancel(); swallowClick = false; onLong(); });
}

/**
 * Where Record records from (screen keys or the piano through the microphone):
 * a small menu that opens under a Record button on a long press or right-click.
 * A plain tap on the button still just records. The choice is locked during a take.
 */
export class RecordSourceMenu {
  private readonly items: HTMLButtonElement[];
  private readonly buttons: HTMLButtonElement[] = [];

  constructor(
    private readonly el: HTMLElement,
    private readonly host: { get(): RecordSource; set(s: RecordSource): void; locked(): boolean },
  ) {
    this.items = [...el.querySelectorAll<HTMLButtonElement>('[data-rec]')];
    for (const b of this.items) b.addEventListener('click', () => {
      this.host.set(b.dataset.rec as RecordSource);
      this.show();
      this.close();
    });
    // Outside the menu: a press anywhere closes it (and still does what it does).
    document.addEventListener('pointerdown', (e) => {
      if (!el.hidden && !el.contains(e.target as Node)) this.close();
    }, { capture: true });
    // Esc closes only the menu, not the sheet or selection behind it.
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || el.hidden) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.close();
    }, { capture: true });
    window.addEventListener('resize', () => this.close());
  }

  /** A Record button: long press or right-click opens the menu under it. */
  attach(button: HTMLButtonElement): void {
    this.buttons.push(button);
    button.setAttribute('aria-haspopup', 'menu');
    onLongPress(button, () => this.open(button));
    this.show();
  }

  get isOpen(): boolean { return !this.el.hidden; }

  open(button: HTMLButtonElement): void {
    this.show();
    const locked = this.host.locked();
    for (const b of this.items) b.disabled = locked;
    this.el.querySelector<HTMLElement>('.popmenu-note')!.hidden = !locked;
    this.el.hidden = false;
    // Under the button, right edges aligned, kept on screen.
    const r = button.getBoundingClientRect();
    const w = this.el.offsetWidth;
    this.el.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
    this.el.style.top = `${r.bottom + MENU_GAP_PX}px`;
    button.setAttribute('aria-expanded', 'true');
    (this.items.find((b) => b.getAttribute('aria-checked') === 'true') ?? this.items[0]).focus({ preventScroll: true });
  }

  close(): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    for (const b of this.buttons) b.setAttribute('aria-expanded', 'false');
  }

  /** The current source on the menu items and on every Record button (a badge for the piano). */
  show(): void {
    const src = this.host.get();
    for (const b of this.items) b.setAttribute('aria-checked', String(b.dataset.rec === src));
    const what = src === 'mic' ? 'the piano (microphone)' : 'the screen keys';
    for (const b of this.buttons) {
      b.dataset.src = src;
      b.title = `Record ${what}${b.dataset.key ? ` (${b.dataset.key})` : ''}. Hold to choose what to record.`;
    }
  }
}
