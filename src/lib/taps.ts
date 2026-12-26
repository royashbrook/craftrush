// Taps that change the screen, for children who tap fast and twice.
//
// When a tap swaps what is under the finger, two things can press whatever has
// just arrived there: the browser's own click for that same tap, and a second
// quick tap on the same spot. Neither should. A tap anywhere else counts at once.

/** A press whose click must not land. `later`: another press has started since. */
interface Eaten { id: number; type: string; later: boolean }

const DOUBLE_MS = 350, DOUBLE_PX = 40;
let last = { x: 0, y: 0 };
let byFinger = false;   // or a mouse or pen, as against a key or a screen reader
let changed = { x: 0, y: 0, at: -Infinity };
let eaten: Eaten[] = [];

/** The click of this press belongs to it, wherever the screen has put that spot by then. */
export function eatClickOf(e: PointerEvent) {
  last = { x: e.clientX, y: e.clientY };
  eaten.push({ id: e.pointerId, type: e.pointerType, later: false });
}

/** Call when a tap has just put something else under the finger. */
export function screenChanged() {
  changed = { ...last, at: byFinger ? performance.now() : -Infinity };
}

const onKey = () => { byFinger = false; };

function onDown(e: PointerEvent) {
  byFinger = true;
  // a mouse always has the same id, and so its next press ends the wait for the last one's click
  eaten = eaten.filter((p) => p.id !== e.pointerId || p.type !== e.pointerType);
  for (const p of eaten) p.later = true;
  const again = e.timeStamp - changed.at < DOUBLE_MS && Math.hypot(e.clientX - changed.x, e.clientY - changed.y) < DOUBLE_PX;
  // an ignored tap starts the wait again, or the third and fourth of a drumming finger would get through
  if (again) { e.stopPropagation(); eatClickOf(e); changed.at = e.timeStamp; } else last = { x: e.clientX, y: e.clientY };
}

function onClick(e: MouseEvent) {
  const { pointerId, pointerType } = e as PointerEvent;
  byFinger = !!e.detail && pointerType !== '';
  if (!byFinger) return;
  // Chromium's click carries its finger's own id. WebKit sends a tap's click as a mouse, so there
  // it is only known by coming before any other press.
  const mine = eaten.findIndex((p) => p.type === pointerType && (pointerType !== 'mouse' || !p.later) ? p.id === pointerId : !p.later);
  if (mine < 0) { eaten = eaten.filter((p) => !p.later); return; }
  eaten.splice(mine, 1);
  e.preventDefault(); e.stopPropagation();
}

/** Watch from the start, before anything on the page hears of a press. */
export function watchTaps() {
  addEventListener('pointerdown', onDown, true);
  addEventListener('click', onClick, true);
  addEventListener('keydown', onKey, true);
  return () => {
    removeEventListener('pointerdown', onDown, true);
    removeEventListener('click', onClick, true);
    removeEventListener('keydown', onKey, true);
  };
}
