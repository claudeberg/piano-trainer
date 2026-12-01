import { keyLayout, type KeyRect } from './layout';

/**
 * A canvas above the keyboard whose columns line up with the keys: sizes
 * itself to its box at the device pixel ratio and redraws on resize and when
 * the key range changes. Subclasses draw.
 */
export abstract class KeyCanvas {
  readonly el: HTMLCanvasElement;
  protected readonly ctx: CanvasRenderingContext2D;
  protected keys: KeyRect[] = [];

  constructor(className: string) {
    this.el = document.createElement('canvas');
    this.el.className = className;
    this.ctx = this.el.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(this.el);
  }

  /** Keys shown below. */
  setRange(low: number, high: number): void { this.setLayout(keyLayout(low, high)); }

  /** Keys laid out for the keyboard below (see Keyboard.setLayout). */
  setLayout(keys: readonly KeyRect[]): void {
    this.keys = [...keys];
    this.redraw();
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.el.width = Math.round(this.el.clientWidth * dpr);
    this.el.height = Math.round(this.el.clientHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.redraw();
  }

  protected abstract redraw(): void;
}
