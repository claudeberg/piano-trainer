// Finger and mouse input for drags, slides and pinches.
//
// Touch is read from Touch Events, mouse and pen from Pointer Events. On the
// iPad, dragging that relied on touch-generated pointermove (the Keys strip,
// sliding across keys, scrolling the editor) did not move, while Touch Events
// are delivered to the element the finger went down on for the whole touch
// (also outside it) on every iOS version. Touch-generated pointer events are
// ignored so nothing is handled twice.

/** The fields of a PointerEvent the app uses, for touches and pointers alike. */
export interface PointerLike {
  /** Unique while down. Touches get ids above TOUCH_ID_BASE so they never clash with pointer ids. */
  pointerId: number;
  clientX: number;
  clientY: number;
  pointerType: 'touch' | 'mouse' | 'pen';
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  target: EventTarget | null;
  /** Cancels the browser's default handling of the underlying event. */
  preventDefault(): void;
}

export interface PointerHandlers {
  down(p: PointerLike): void;
  move(p: PointerLike): void;
  up(p: PointerLike, cancelled: boolean): void;
}

const TOUCH_ID_BASE = 1_000_000;

export function bindPointers(el: HTMLElement, h: PointerHandlers): void {
  const opts: AddEventListenerOptions = { passive: false };

  const fromTouch = (e: TouchEvent, t: Touch): PointerLike => ({
    pointerId: TOUCH_ID_BASE + t.identifier,
    clientX: t.clientX,
    clientY: t.clientY,
    pointerType: 'touch',
    shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey,
    target: t.target,
    preventDefault: () => e.preventDefault(),
  });
  const touches = (type: string, fn: (e: TouchEvent, t: Touch) => void) =>
    el.addEventListener(type, (e) => {
      const te = e as TouchEvent;
      for (const t of te.changedTouches) fn(te, t);
    }, opts);
  touches('touchstart', (e, t) => h.down(fromTouch(e, t)));
  touches('touchmove', (e, t) => h.move(fromTouch(e, t)));
  touches('touchend', (e, t) => h.up(fromTouch(e, t), false));
  touches('touchcancel', (e, t) => h.up(fromTouch(e, t), true));

  const fromPointer = (e: PointerEvent): PointerLike => ({
    pointerId: e.pointerId,
    clientX: e.clientX,
    clientY: e.clientY,
    pointerType: e.pointerType === 'pen' ? 'pen' : 'mouse',
    shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey,
    target: e.target,
    preventDefault: () => e.preventDefault(),
  });
  const pointers = (type: string, fn: (e: PointerEvent) => void) =>
    el.addEventListener(type, (e) => {
      const pe = e as PointerEvent;
      if (pe.pointerType !== 'touch') fn(pe);
    }, opts);
  pointers('pointerdown', (e) => {
    // Keep receiving moves when the mouse leaves the element mid-drag.
    try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    h.down(fromPointer(e));
  });
  pointers('pointermove', (e) => h.move(fromPointer(e)));
  pointers('pointerup', (e) => h.up(fromPointer(e), false));
  pointers('pointercancel', (e) => h.up(fromPointer(e), true));
  // The browser can end a drag without a pointerup (button released outside
  // the window, capture taken away): treat losing the capture as a cancel.
  // Handlers must ignore an up for a pointer they no longer track (a normal
  // up is followed by lostpointercapture too).
  pointers('lostpointercapture', (e) => h.up(fromPointer(e), true));
}
