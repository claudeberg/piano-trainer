/**
 * Motion: everything in the UI that appears, disappears, moves or resizes is
 * animated rather than jumping. The CSS uses the same duration and easing
 * (--motion, --ease in style.css). With the system's Reduce Motion setting on,
 * changes are instant.
 */

/** Duration of a UI move (ms). */
export const MOTION_MS = 220;
/** Ease-out: quick start, gentle stop (the CSS --ease). */
export const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/** Ease-out cubic, close to EASE, for moves driven from animation frames. */
export function easeOut(t: number): number {
  return 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
}

export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

type Axis = 'height' | 'width';
const SIZE: Record<Axis, string[]> = {
  height: ['height', 'paddingTop', 'paddingBottom', 'marginTop', 'marginBottom'],
  width: ['width', 'paddingLeft', 'paddingRight', 'marginLeft', 'marginRight'],
};

/** The element's size along the axis as it is drawn now (mid-animation: where it is). */
function sizeNow(el: HTMLElement, axis: Axis): Keyframe {
  const cs = getComputedStyle(el) as unknown as Record<string, string>;
  const k: Keyframe = { opacity: cs.opacity };
  for (const p of SIZE[axis]) k[p] = cs[p];
  k.flexBasis = cs[axis]; // flex items are sized by their basis, not width/height
  return k;
}

function zero(axis: Axis): Keyframe {
  const k: Keyframe = { opacity: 0, flexBasis: '0px' };
  for (const p of SIZE[axis]) k[p] = '0px';
  return k;
}

interface Run { anim: Animation; show: boolean; overflow: string; minProp: 'minHeight' | 'minWidth'; minSize: string }
const runs = new WeakMap<HTMLElement, Run>();

/**
 * Show or hide an element that takes room in the page: it grows from nothing
 * (or shrinks to nothing) along `axis` while fading, so what is around it
 * slides instead of jumping. Reversing mid-way continues from where it is.
 */
export function setShown(el: HTMLElement, show: boolean, axis: Axis = 'height'): void {
  const run = runs.get(el);
  if (run ? run.show === show : el.hidden === !show) return;
  const from = run ? sizeNow(el, axis) : show ? zero(axis) : null;
  if (run) finishRun(el, run, true);
  if (reducedMotion() || typeof el.animate !== 'function') { el.hidden = !show; return; }
  el.hidden = false;
  const full = sizeNow(el, axis);
  if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') { el.hidden = !show; return; } // not drawn (its view is hidden)
  const minProp = axis === 'height' ? 'minHeight' as const : 'minWidth' as const;
  const r: Run = { anim: null as unknown as Animation, show, overflow: el.style.overflow, minProp, minSize: el.style[minProp] };
  el.style.overflow = 'hidden';
  el.style[minProp] = '0px';
  r.anim = el.animate(show ? [from!, full] : [full, zero(axis)], { duration: MOTION_MS, easing: EASE });
  r.anim.onfinish = () => { if (runs.get(el) === r) finishRun(el, r, false); };
  runs.set(el, r);
}

function finishRun(el: HTMLElement, r: Run, cancelled: boolean): void {
  runs.delete(el);
  if (cancelled) r.anim.cancel();
  el.style.overflow = r.overflow;
  el.style[r.minProp] = r.minSize;
  if (!cancelled && !r.show) el.hidden = true;
}

/**
 * Run a change that alters an element's size, and animate that size from
 * before to after (e.g. a toolbar whose buttons are swapped for others, a
 * button whose label changes): what is beside it slides along.
 */
export function morphSize(el: HTMLElement, axis: Axis, change: () => void): void {
  const before = el.getBoundingClientRect()[axis];
  change();
  if (reducedMotion() || typeof el.animate !== 'function') return;
  const after = el.getBoundingClientRect()[axis];
  if (Math.abs(after - before) < 0.5) return;
  const k = (v: number): Keyframe => ({ [axis]: `${v}px`, flexBasis: `${v}px`, overflow: 'hidden' });
  el.animate([k(before), k(after)], { duration: MOTION_MS, easing: EASE });
}

/** Fade an element in (e.g. a view whose content was just replaced). */
export function fadeIn(el: HTMLElement): void {
  if (reducedMotion() || typeof el.animate !== 'function') return;
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION_MS, easing: EASE });
}
