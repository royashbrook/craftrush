// Drag one thing or friend about a room that scrolls sideways.
//
// Nothing here touches the save: it moves the node with two CSS variables and
// tells the screen where it was dropped. Friends get a loose, swinging pose
// while they are carried, and near an edge the room scrolls along.
import type { Pose } from './roomart.ts';

export interface DragParams {
  /** where the item's feet are now, in room pixels */
  x: number;
  y: number;
  /** the scrolling view of the room */
  scene: HTMLElement | undefined;
  /** the box to put things away in, while it is shown */
  box: () => HTMLElement | undefined;
  /** keep feet inside the room */
  fit: (x: number, y: number) => { x: number; y: number };
  start: () => void;
  over: (inBox: boolean) => void;
  tap: () => void;
  drop: (x: number, y: number) => void;
  away: () => void;
  /** always called when a drag ends, however it ended */
  end: () => void;
  pose?: (pose: Pose | null) => void;
}

/** A small finger wobbles about this far in what it means as a tap. */
const SLOP = 11;
/** How near the side the room starts to scroll, and how fast at the very side, in px a second. */
const EDGE = 48, EDGE_SPEED = 260;
/** How far past the floor a finger has to be before it means the box. */
const BOX_EDGE = 26;
let busy = false; // one finger moves one thing: a second finger must not grab another

/**
 * A finger that lifts here can change the screen, and the browser still sends its
 * click afterwards, to whatever is under that spot by then. Swallow that one click.
 *
 * Told apart by order, not by waiting: any later tap starts with a pointerdown and
 * any key with a keydown, and a click from a keyboard or a screen reader has no
 * pointer behind it. The time limit is only for a browser that sends no click.
 */
function swallowClickOf(up: PointerEvent) {
  const types = ['click', 'pointerdown', 'keydown'];
  const next = (e: Event) => {
    for (const t of types) removeEventListener(t, next, true);
    const click = e as PointerEvent;
    if (e.type !== 'click' || !click.detail || click.pointerType === '' || e.timeStamp - up.timeStamp > 700) return;
    e.preventDefault(); e.stopPropagation();
  };
  for (const t of types) addEventListener(t, next, true);
}

export function dragItem(node: HTMLElement, params: DragParams) {
  let p = params;
  let pointer = -1, raf = 0;
  let startX = 0, startY = 0, grabX = 0, grabY = 0, lastX = 0, nowX = 0, nowY = 0;
  let moved = false, over = false, speed = 0, lastTick = 0, owed = 0;
  let at = { x: 0, y: 0 };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const limbs = { aL: [0, 0], aR: [0, 0], lL: [0, 0], lR: [0, 0] };

  /** Clearly on the box: a finger that slips just over the edge of the room is still in the room.
      One that slides on past the box, over the bottom bar, still means the box. */
  const inside = (el: HTMLElement | undefined) => {
    if (!el || !p.scene) return false;
    const r = el.getBoundingClientRect(), room = p.scene.getBoundingClientRect();
    return room.bottom <= r.top + 4 ? nowY >= r.top + BOX_EDGE : nowX >= r.left + BOX_EDGE && nowY >= r.top;
  };

  function follow() {
    const scene = p.scene!;
    const r = scene.getBoundingClientRect();
    at = p.fit(nowX - r.left + scene.scrollLeft - grabX, nowY - r.top - grabY);
    node.style.setProperty('--dx', `${at.x - p.x}px`);
    node.style.setProperty('--dy', `${at.y - p.y}px`);
    const hot = inside(p.box());
    if (hot !== over) { over = hot; p.over(hot); }
  }

  /** Loose springs, so arms and legs trail the drag and overshoot before they settle. */
  function swing() {
    speed *= 0.88;
    const pull = Math.max(-1.7, Math.min(1.7, -speed * 0.045));
    const goal = { aL: pull * 1.45, aR: pull * 1.15, lL: pull * 0.8, lR: pull };
    let still = Math.abs(speed) < 0.3;
    for (const k of ['aL', 'aR', 'lL', 'lR'] as const) {
      const l = limbs[k];
      l[1] = (l[1] + (goal[k] - l[0]) * (k[0] === 'a' ? 0.16 : 0.12)) * 0.93;
      l[0] += l[1];
      if (Math.abs(l[0]) > 0.004 || Math.abs(l[1]) > 0.004) still = false;
    }
    p.pose!({ aL: limbs.aL[0], aR: limbs.aR[0], lL: limbs.lL[0], lR: limbs.lR[0] });
    return still;
  }

  /** Near a side the room comes along, faster the nearer it is. By time, so every screen is alike. */
  function pushRoom(now: number) {
    const ms = Math.min(50, now - lastTick);
    lastTick = now;
    if (over || !p.scene) return;
    const r = p.scene.getBoundingClientRect();
    const near = Math.max(-1, Math.min(1, Math.max(0, nowX - r.right + EDGE) / EDGE - Math.max(0, r.left + EDGE - nowX) / EDGE));
    owed = near ? owed + near * EDGE_SPEED * ms / 1000 : 0;
    const whole = Math.trunc(owed);
    if (!whole) return;
    owed -= whole;
    p.scene.scrollLeft += whole;
    follow();
  }

  function tick(now: number) {
    raf = 0;
    const held = pointer >= 0;
    if (held && moved) pushRoom(now);
    const still = p.pose && !calm ? swing() : true;
    if (held || !still) raf = requestAnimationFrame(tick);
    else p.pose?.(null);
  }

  function down(e: PointerEvent) {
    if (busy || !p.scene || e.button > 0) return;
    e.stopPropagation(); // dragging a thing must not also drag the room
    busy = true; pointer = e.pointerId; moved = over = false; speed = 0;
    startX = lastX = nowX = e.clientX; startY = nowY = e.clientY;
    const r = p.scene.getBoundingClientRect();
    grabX = nowX - r.left + p.scene.scrollLeft - p.x;
    grabY = nowY - r.top - p.y;
    node.setPointerCapture(pointer);
  }

  function move(e: PointerEvent) {
    if (e.pointerId !== pointer) return;
    nowX = e.clientX; nowY = e.clientY;
    if (!moved) {
      if (Math.hypot(nowX - startX, nowY - startY) < SLOP) return;
      moved = true;
      node.classList.add('dragging');
      p.start();
      lastTick = performance.now(); owed = 0;
      if (!raf) raf = requestAnimationFrame(tick);
    }
    speed += (nowX - lastX - speed) * 0.6;
    lastX = nowX;
    follow();
  }

  /** A tap on a thing rocks it, to show that it is loose and can be moved. */
  function wiggle() {
    node.firstElementChild?.animate({ rotate: ['0deg', '-7deg', '6deg', '-3deg', '0deg'] }, { duration: 380, easing: 'ease-out' });
  }

  function finish(e: PointerEvent, cancelled: boolean) {
    if (e.pointerId !== pointer) return;
    pointer = -1; busy = false;
    node.classList.remove('dragging');
    node.style.removeProperty('--dx');
    node.style.removeProperty('--dy');
    const { x, y } = at;
    if (moved) p.end();
    if (cancelled) return;
    swallowClickOf(e);
    if (!moved) { p.tap(); if (!p.pose && !calm) wiggle(); }
    else if (over) p.away();
    else p.drop(x, y);
  }
  const up = (e: PointerEvent) => finish(e, false);
  const cancel = (e: PointerEvent) => finish(e, true);

  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', cancel);
  // comes after every up and cancel, when it does nothing. Alone, it is a finger the browser lost
  node.addEventListener('lostpointercapture', cancel);
  return {
    update(next: DragParams) { p = next; },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      if (pointer >= 0) { busy = false; if (moved) p.end(); }
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', cancel);
      node.removeEventListener('lostpointercapture', cancel);
    },
  };
}
