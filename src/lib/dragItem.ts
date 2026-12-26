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
  /** the last thing that is over the box, or null while it is not shown */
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

const EDGE = 48, SLOP = 6;
let busy = false; // one finger moves one thing: a second finger must not grab another

export function dragItem(node: HTMLElement, params: DragParams) {
  let p = params;
  let pointer = -1, raf = 0;
  let startX = 0, startY = 0, grabX = 0, grabY = 0, lastX = 0, nowX = 0, nowY = 0;
  let moved = false, over = false, speed = 0;
  let at = { x: 0, y: 0 };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const limbs = { aL: [0, 0], aR: [0, 0], lL: [0, 0], lR: [0, 0] };

  const inside = (el: HTMLElement | undefined) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return nowX >= r.left && nowX <= r.right && nowY >= r.top && nowY <= r.bottom;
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

  function tick() {
    raf = 0;
    const held = pointer >= 0;
    if (held && moved && p.scene) {
      const r = p.scene.getBoundingClientRect();
      const push = nowX > r.right - EDGE ? 1 : nowX < r.left + EDGE ? -1 : 0;
      if (push && !over) { p.scene.scrollLeft += push * 7; follow(); }
    }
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
      if (!raf) raf = requestAnimationFrame(tick);
    }
    speed += (nowX - lastX - speed) * 0.6;
    lastX = nowX;
    follow();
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
    if (!moved) p.tap();
    else if (over) p.away();
    else p.drop(x, y);
  }
  const up = (e: PointerEvent) => finish(e, false);
  const cancel = (e: PointerEvent) => finish(e, true);

  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', cancel);
  return {
    update(next: DragParams) { p = next; },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      if (pointer >= 0) { busy = false; if (moved) p.end(); }
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', cancel);
    },
  };
}
