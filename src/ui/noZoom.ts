// Blocks page zoom so pinches and quick double taps while playing don't zoom.
//
// iOS Safari has ignored user-scalable=no and maximum-scale since iOS 10, so
// the viewport meta tag alone only works on Android. Double-tap zoom is
// already disabled by `touch-action: manipulation` in style.css.
// - gesture*: WebKit-only pinch events (iOS, and macOS Safari trackpad).
// - touchmove with 2+ touches: fallback in case a gesture event slips through.
// - ctrl+wheel: how Chromium and Firefox report a trackpad pinch.
// Listeners must be non-passive, otherwise preventDefault() is ignored.
export function disableZoom(target: EventTarget = document): void {
  const block = (e: Event) => e.preventDefault();
  const opts: AddEventListenerOptions = { passive: false };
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
