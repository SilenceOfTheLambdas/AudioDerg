import type { PointerEvent as ReactPointerEvent } from "react";

/** Movement before a press counts as a drag. */
const SLOP = 4;
/** How close to an edge of the scroller the pointer starts scrolling it. */
const EDGE = 32;
/** Fastest edge scroll, in pixels a frame. */
const SPEED = 18;

type Handlers = {
  /** Distance from where the press began, in the scroller's content. */
  move: (dx: number, dy: number, pointer: { x: number; y: number; shiftKey: boolean }) => void;
  /** The pointer was released; `moved` is false for a plain click. */
  drop: (moved: boolean) => void;
  /** Escape, or the pointer was taken away: put everything back. */
  cancel?: () => void;
  /** Scrolled when the pointer nears its edges. */
  scroller?: HTMLElement | null;
  /** Width at the left of the scroller that covers its content. */
  inset?: number;
};

/** Follow the pointer from a press until it is released or cancelled. */
export function startDrag(event: ReactPointerEvent, handlers: Handlers) {
  if (event.button !== 0) return;
  const { pointerId, clientX, clientY } = event;
  const { move, drop, cancel, scroller, inset = 0 } = handlers;
  const from = { left: scroller?.scrollLeft ?? 0, top: scroller?.scrollTop ?? 0 };
  let at = { x: clientX, y: clientY, shiftKey: event.shiftKey };
  let moved = false;
  let frame = 0;
  try {
    event.currentTarget.setPointerCapture(pointerId);
  } catch {
    // Not a live pointer; the window still hears it.
  }

  const report = () => {
    const dx = at.x - clientX + (scroller?.scrollLeft ?? 0) - from.left;
    const dy = at.y - clientY + (scroller?.scrollTop ?? 0) - from.top;
    moved ||= Math.hypot(dx, dy) >= SLOP;
    if (moved) move(dx, dy, at);
  };

  /** Faster the further past the edge; nothing away from it. */
  const push = (near: number, far: number, pointer: number) => {
    const over = Math.max(0, pointer - (far - EDGE)) - Math.max(0, near + EDGE - pointer);
    return Math.max(-SPEED, Math.min(SPEED, over / 2));
  };
  const scroll = () => {
    frame = requestAnimationFrame(scroll);
    if (!scroller || !moved) return;
    const box = scroller.getBoundingClientRect();
    const { scrollLeft, scrollTop } = scroller;
    scroller.scrollLeft += push(box.left + inset, box.right, at.x);
    scroller.scrollTop += push(box.top, box.bottom, at.y);
    if (scroller.scrollLeft !== scrollLeft || scroller.scrollTop !== scrollTop) report();
  };

  const finish = (released: boolean) => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keyup", onKey, true);
    if (released) drop(moved);
    else cancel?.();
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    // The release went somewhere else.
    if (e.buttons === 0) return finish(false);
    at = { x: e.clientX, y: e.clientY, shiftKey: e.shiftKey };
    report();
  };
  const onUp = (e: PointerEvent) => e.pointerId === pointerId && finish(true);
  const onCancel = (e: PointerEvent) => e.pointerId === pointerId && finish(false);
  const onBlur = () => finish(false);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && e.type === "keydown") {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    } else if (e.key === "Shift") {
      at = { ...at, shiftKey: e.type === "keydown" };
      report();
    }
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("blur", onBlur);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);
  if (scroller) frame = requestAnimationFrame(scroll);
}
