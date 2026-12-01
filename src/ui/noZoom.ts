// Blocks page zoom, the text-selection loupe and the long-press menu, so
// pinches, quick double taps and held keys while playing do nothing but play.
//
// iOS Safari has ignored user-scalable=no and maximum-scale since iOS 10, so
// the viewport meta tag alone only works on Android.
//
// Double tap: `touch-action: manipulation` / `none` in style.css is not
// enough, because WebKit does not apply touch-action to double-tap zoom on
// absolutely positioned elements (https://bugs.webkit.org/show_bug.cgi?id=218015),
// and every piano key is absolutely positioned. Repeated notes (C4 C4) are
// exactly a double tap on one key. Cancelling touchstart stops all of the
// browser's default handling of that touch, zoom included. The keyboard
// listens to pointer events, which still fire when touchstart is cancelled.
// Form controls are exempt so buttons, the song picker and the checkbox
// keep working; they are not absolutely positioned, so touch-action covers them.
//
// Scrolling areas (the sheets, toolbars that scroll sideways on a phone) are
// exempt too: cancelling touchstart also cancels the scroll it would start.
// There a double tap is stopped by cancelling only its second touch: a quick
// second touch near the first (a scroll is one touch, so it is not affected).
//
// Pinch:
// - gesture*: WebKit-only pinch events (iOS, and macOS Safari trackpad).
// - touchmove with 2+ touches: fallback in case a gesture event slips through.
// - ctrl+wheel: how Chromium and Firefox report a trackpad pinch.
//
// Listeners must be non-passive, otherwise preventDefault() is ignored.
const CONTROLS = 'button, select, input, label, a';
const SCROLLERS = '.sheet, .bar, .edtools';
/** A second touch this soon (ms) and this close (CSS px) to the first is a double tap. */
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_PX = 30;

export function disableZoom(target: EventTarget = document): void {
  const block = (e: Event) => e.preventDefault();
  const opts: AddEventListenerOptions = { passive: false };
  let last = { t: -Infinity, x: 0, y: 0 };
  target.addEventListener('touchstart', (e) => {
    const el = e.target as Element | null;
    if (el?.closest?.(CONTROLS)) return;
    if (!el?.closest?.(SCROLLERS)) { e.preventDefault(); return; }
    const t = (e as TouchEvent).touches[0];
    const now = performance.now();
    if (now - last.t < DOUBLE_TAP_MS && Math.hypot(t.clientX - last.x, t.clientY - last.y) < DOUBLE_TAP_PX) e.preventDefault();
    last = { t: now, x: t.clientX, y: t.clientY };
  }, opts);
  // Selection loupe and long-press menu: tap + long press starts a selection
  // that CSS cannot stop (https://bugs.webkit.org/show_bug.cgi?id=296492).
  target.addEventListener('selectstart', block, opts);
  target.addEventListener('contextmenu', block, opts);
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    target.addEventListener(type, block, opts);
  }
  target.addEventListener('touchmove', (e) => {
    if ((e as TouchEvent).touches.length > 1) e.preventDefault();
  }, opts);
  target.addEventListener('wheel', (e) => {
    if ((e as WheelEvent).ctrlKey) e.preventDefault();
  }, opts);
}
