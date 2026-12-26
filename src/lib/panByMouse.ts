// Fingers scroll a sideways room or street by themselves. A mouse needs a hand.

/** This far is still a click, on a house for one. */
const SLOP = 6;

export function panByMouse(e: PointerEvent & { currentTarget: EventTarget | null }) {
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  const el = e.currentTarget as HTMLElement, from = e.clientX, was = el.scrollLeft;
  let panning = false;
  const move = (m: PointerEvent) => {
    if (m.pointerId !== e.pointerId) return;
    if (!panning && Math.abs(m.clientX - from) < SLOP) return;
    // held like this, letting go over a house is not a click on it
    if (!panning) { panning = true; el.setPointerCapture(e.pointerId); }
    el.scrollLeft = was - (m.clientX - from);
  };
  const stop = (up: PointerEvent) => {
    if (up.pointerId !== e.pointerId) return;
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
}
