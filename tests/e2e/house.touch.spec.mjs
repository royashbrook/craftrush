import { test, expect } from '@playwright/test';
import { OPENS } from '../fixtures/house-saves.mjs';

// The house with real fingers. These go through the browser's own touch input,
// so hit testing, touch-action, scrolling and cancelling are all the real thing.
// Chromium only: see playwright.config.mjs.

const KEY = 'craftrush_save_v1';
const FULL = OPENS['all eight towns, every house full'].save;
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

async function openHouse(page) {
  await page.addInitScript(({ key, raw }) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  }, { key: KEY, raw: JSON.stringify(FULL) });
  await page.goto('/');
  await page.locator('#btnHouse').tap();
  await expect(page.locator('#houseScene')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type,
    touchPoints: points.map(([x, y, id = 1]) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 })) });
  const drag = async (from, to, steps = 10) => {
    await send('touchStart', [from]);
    for (let i = 1; i <= steps; i++) await send('touchMove', [[from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]]);
    await send('touchEnd', []);
  };
  return { send, drag };
}
const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)).world.towns.end.houses[0], KEY);
const boxOf = (page, thing) => stored(page).then((h) => h.decor.find((d) => d.item === thing));
const scrolled = (page) => page.locator('#houseScene').evaluate((el) => Math.round(el.scrollLeft));

/** Bring something to the middle of the view, and give the point a finger lands on it. */
async function show(item) {
  // a flick glides on, and a closing tray lays the room out again: wait until both are done
  await item.evaluate(async (el) => {
    const scene = document.querySelector('#houseScene');
    const frame = () => new Promise(requestAnimationFrame);
    for (let still = 0, was = ''; still < 5;) {
      const want = Math.max(0, Math.min(scene.scrollWidth - scene.clientWidth, el.offsetLeft - scene.clientWidth / 2));
      if (Math.abs(scene.scrollLeft - want) > 1) scene.scrollLeft = want;
      await frame();
      const r = el.getBoundingClientRect(), now = `${r.left} ${r.top} ${r.width} ${scene.clientHeight}`;
      still = now === was ? still + 1 : 0;
      was = now;
    }
  });
  // by the foot: something right at the top of the room has its head behind the house name
  const b = await item.boundingBox();
  return [b.x + b.width / 2, b.y + b.height - 14];
}

test('a finger on the wall pans the room, and a finger on a thing moves only the thing', async ({ page }) => {
  const { drag } = await openHouse(page);
  const before = await stored(page);
  const lamp = page.locator('[data-thing="room_lamp"]');
  const at = await show(lamp);
  const was = await scrolled(page);
  // straight along, the way a finger would pan: only touch-action stops the room taking it
  await drag(at, [at[0] - 70, at[1]]);
  await expect.poll(async () => (await boxOf(page, 'room_lamp')).x).toBeLessThan(before.decor[2].x - 0.05);
  expect(await scrolled(page)).toBe(was);

  const after = await stored(page);
  await drag([330, 300], [130, 300]);
  await expect.poll(() => scrolled(page)).toBeGreaterThan(was + 100);
  expect(await stored(page)).toEqual(after);
});

test('a tap that wobbles like a small finger is still a tap, and a real drag is not', async ({ page }) => {
  const { send } = await openHouse(page);
  const before = await stored(page);
  const friend = page.locator('[data-friend="ninja"]');
  for (const [px, opens] of [[0, true], [8, true], [10, true], [16, false]]) {
    const at = await show(friend);
    await send('touchStart', [at]);
    if (px) await send('touchMove', [[at[0] + px * 0.8, at[1] - px * 0.6]]);
    await send('touchEnd', []);
    await expect(page.locator('#dressHat'), `${px}px`).toHaveCount(opens ? 1 : 0);
    if (opens) {
      expect(await stored(page), `${px}px moves nobody`).toEqual(before);
      await page.locator('#btnTrayClose').tap();
    } else expect((await stored(page)).people).not.toEqual(before.people);
  }
});

test('two fingers on two things move one, and the next drag works', async ({ page }) => {
  const { send, drag } = await openHouse(page);
  const before = await stored(page);
  const rug = page.locator('[data-thing="room_rug"]'), bed = page.locator('[data-thing="bed"]');
  await page.locator('#houseScene').evaluate((el) => { el.scrollLeft = 0; });
  const centre = async (l) => { const b = await l.boundingBox(); return [b.x + b.width * 0.4, b.y + b.height * 0.6]; };
  const [a, b] = [await centre(bed), await centre(rug)];
  await send('touchStart', [[...a, 1]]);
  await send('touchMove', [[a[0], a[1] - 20, 1]]);
  await send('touchStart', [[a[0], a[1] - 20, 1], [...b, 2]]);
  for (let i = 1; i <= 5; i++) await send('touchMove', [[a[0], a[1] - 20 - i * 6, 1], [b[0], b[1] - i * 8, 2]]);
  await expect(page.locator('.houseItem.dragging')).toHaveCount(1);
  await send('touchEnd', []);
  await expect(page.locator('.houseItem.dragging')).toHaveCount(0);
  const after = await stored(page);
  expect(after.decor[0].y).toBeLessThan(before.decor[0].y);
  expect(after.decor.slice(1)).toEqual(before.decor.slice(1));

  const again = await centre(rug);
  await drag(again, [again[0], again[1] - 60]);
  expect((await boxOf(page, 'room_rug')).y).toBeLessThan(before.decor[1].y);
});

test('a drag the system takes away, or the browser loses, puts the thing back', async ({ page }) => {
  const { send, drag } = await openHouse(page);
  const before = await stored(page);
  const lamp = page.locator('[data-thing="room_lamp"]');
  const at = await show(lamp);
  await send('touchStart', [at]);
  await send('touchMove', [[at[0] - 40, at[1] - 60]]);
  await expect(page.locator('#houseBox')).toBeVisible();
  await send('touchCancel', []);
  await expect(page.locator('#houseBox')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);

  // no up and no cancel, only the capture gone
  await lamp.evaluate((el) => {
    el.setPointerCapture = () => {};
    const event = (type, x, y) => el.dispatchEvent(new PointerEvent(type, { pointerId: 77, clientX: x, clientY: y, bubbles: true }));
    const r = el.getBoundingClientRect();
    event('pointerdown', r.left + 10, r.top + 10); event('pointermove', r.left + 60, r.top - 40); event('lostpointercapture', 0, 0);
    delete el.setPointerCapture;
  });
  await expect(page.locator('.houseItem.dragging, #houseBox')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);

  const next = await show(lamp);
  await drag(next, [next[0], next[1] - 60]);
  await expect.poll(async () => (await boxOf(page, 'room_lamp')).y).toBeLessThan(before.decor[2].y);
});

test('a finger that leaves the room, or slips just below the floor, leaves the thing in it', async ({ page }) => {
  const { drag } = await openHouse(page);
  const lamp = page.locator('[data-thing="room_lamp"]');
  const scene = await page.locator('#houseScene').boundingBox();
  const floor = scene.y + scene.height;
  for (const [where, to] of [['above', [195, 2]], ['left', [1, 400]], ['right', [389, 400]], ['4px below the floor', [195, floor + 4]], ['on the bottom bar', [195, 835]]]) {
    const was = await boxOf(page, 'room_lamp');
    await drag(await show(lamp), to);
    const at = await boxOf(page, 'room_lamp');
    expect(at, where).toBeTruthy();
    // both of the last two end on the floor, so only the others must differ
    if (where !== 'on the bottom bar') expect(at, `${where}, it was picked up`).not.toEqual(was);
    const [thing, room] = await page.evaluate(() => ['[data-thing="room_lamp"]', '.houseRoom'].map((s) => {
      const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round);
    }));
    expect(thing[0], where).toBeGreaterThanOrEqual(room[0]);
    expect(thing[1], where).toBeGreaterThanOrEqual(room[1]);
    expect(thing[2], where).toBeLessThanOrEqual(room[2]);
    expect(thing[3], where).toBeLessThanOrEqual(room[3]);
    // and what was stored is in the room too, not only what is drawn
    expect(at.y * scene.height, where).toBeGreaterThan(90);
  }
  await drag(await show(lamp), [195, floor + 45]);
  await expect(lamp).toHaveCount(0);
});

test('held still by the side, a thing brings the room along gently', async ({ page }) => {
  const { send } = await openHouse(page);
  const lamp = page.locator('[data-thing="room_lamp"]');
  const at = await show(lamp);
  await send('touchStart', [at]);
  await send('touchMove', [[365, at[1] - 30]]);
  const from = await scrolled(page), began = Date.now();
  await expect.poll(() => scrolled(page)).toBeGreaterThan(from + 20);
  const speed = (await scrolled(page) - from) / ((Date.now() - began) / 1000);
  await send('touchEnd', []);
  expect(speed, 'px a second').toBeLessThan(300);
});
