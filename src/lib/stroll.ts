// One villager out for a walk: a few steps, a rest, a few steps back. A tap makes
// them hop and wave.
//
// The browser moves them, not a loop of ours, so a street where everyone is
// standing about draws nothing at all. Off the screen nobody walks, and with
// reduced motion nobody walks anywhere: a tap still gets a wave.
import { nextStop } from '../../js/village.ts';

export interface StrollParams {
  /** where they start, and how far they go either way, in drawn pixels */
  x: number; lo: number; hi: number;
  /** how big a drawn pixel is */
  px: number;
}

/** Drawn pixels a second: slow enough for a small finger to catch. */
const PACE = 9;
const WAVE_MS = 900;
/** Where each drawing sits in the strip. */
const FRAME = { step: '-33.3333% 0', wave: '-66.6667% 0' };

/** The node holds one element, the villager's window, and that holds the strip of drawings. */
export function stroll(node: HTMLElement, params: StrollParams) {
  let p = params, x = p.x, to = p.x;
  let walk: Animation | null = null, legs: Animation | null = null;
  let pause: ReturnType<typeof setTimeout> | undefined, waving: ReturnType<typeof setTimeout> | undefined;
  let seen = false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const body = node.firstElementChild as HTMLElement, strip = body.firstElementChild as HTMLElement;
  const place = () => node.style.setProperty('--x', String(x));

  function stop() {
    clearTimeout(pause);
    if (walk) {
      x += (to - x) * (walk.effect?.getComputedTiming().progress ?? 0);
      walk.onfinish = null; walk.cancel(); walk = null;
    }
    legs?.cancel(); legs = null;
    place();
  }
  function rest() {
    clearTimeout(pause);
    if (seen && !calm && !waving) pause = setTimeout(go, 1200 + Math.random() * 5000);
  }
  function go() {
    to = nextStop(x, p.lo, p.hi, Math.random());
    body.classList.toggle('left', to < x);
    legs = strip.animate([{ translate: '0 0', easing: 'step-end' }, { translate: FRAME.step, easing: 'step-end' }, { translate: FRAME.step }], { duration: 380, iterations: Infinity });
    walk = node.animate([{ translate: '0 0' }, { translate: `${(to - x) * p.px}px 0` }], { duration: Math.abs(to - x) / PACE * 1000 });
    walk.onfinish = () => { x = to; walk = null; stop(); rest(); };
  }
  function wave() {
    if (waving) return;
    stop();
    strip.style.translate = FRAME.wave;
    waving = setTimeout(() => { waving = undefined; strip.style.translate = ''; rest(); }, WAVE_MS);
    if (!calm) body.animate([{ translate: '0 0' }, { translate: '0 -22%' }, { translate: '0 0' }], { duration: 360, easing: 'ease-out' });
  }

  place();
  const watch = new IntersectionObserver((all) => {
    const now = all[all.length - 1].isIntersecting;
    if (now === seen) return;
    seen = now;
    if (seen) rest(); else stop();
  });
  watch.observe(node);
  node.addEventListener('click', wave);
  return {
    update(next: StrollParams) {
      const moved = next.x !== p.x || next.lo !== p.lo || next.hi !== p.hi || next.px !== p.px;
      if (!moved) return;
      stop();
      p = next;
      x = Math.max(p.lo, Math.min(p.hi, x));
      place(); rest();
    },
    destroy() {
      stop();
      clearTimeout(waving);
      watch.disconnect();
      node.removeEventListener('click', wave);
    },
  };
}
