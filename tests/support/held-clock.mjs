// Double taps are about time, and a busy machine has its own idea of that. These
// taps are real, but the page's clock only moves when a test says so.

/** Runs in the page before the game. The clock is the real one until a test first moves it. */
export function heldClock() {
  const now = performance.now.bind(performance);
  const stamp = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp').get;
  let held = null;
  performance.now = () => held ?? now();
  Object.defineProperty(Event.prototype, 'timeStamp', { configurable: true, get() { return held ?? stamp.call(this); } });
  window.later = (ms) => { held = (held ?? now()) + ms; };
}

/** The street has its size and has stopped moving. */
export const settled = (page) => page.evaluate(async () => {
  for (let still = 0, was = ''; still < 4;) {
    await new Promise(requestAnimationFrame);
    const s = document.querySelector('#street'), r = s?.getBoundingClientRect();
    const now = s ? `${r.width} ${r.height} ${s.scrollLeft} ${s.scrollWidth}` : '';
    still = now && now === was ? still + 1 : 0; was = now;
  }
});

const later = (page, ms) => page.evaluate((n) => window.later(n), ms);
const centre = async (page, target) => {
  if (Array.isArray(target)) return target;
  const b = await page.locator(target).first().boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
};

/** Taps on one spot, this far apart, long after whatever came before. Says how many clicks the page got to hear. */
export async function tapTimes(page, target, times, ms = 90) {
  const at = await centre(page, target);
  await page.evaluate(() => {
    if (window.clicks === undefined) document.addEventListener('click', () => { window.clicks++; }, true);
    window.clicks = 0;
  });
  for (let i = 0; i < times; i++) {
    await later(page, i ? ms : 1000);
    await page.touchscreen.tap(...at);
  }
  await page.waitForTimeout(40);   // long enough for a click that goes astray
  return page.evaluate(() => window.clicks);
}
export const twice = (page, target, ms) => tapTimes(page, target, 2, ms);
/** One tap with nothing before it to be a double of. */
export async function once(page, target) {
  await later(page, 1000);
  await page.locator(target).first().tap();
}
