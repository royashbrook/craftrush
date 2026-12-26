import { test, expect } from '@playwright/test';
import { OPENS } from '../fixtures/house-saves.mjs';
import { settled } from '../support/held-clock.mjs';

// The street with real fingers, through the browser's own touch input. Chromium
// only: see playwright.config.mjs.

const KEY = 'craftrush_save_v1';
const FULL = OPENS['all eight towns, every house full'].save;
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

async function openStreet(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(({ key, raw }) => { if (localStorage.getItem(key) === null) localStorage.setItem(key, raw); }, { key: KEY, raw: JSON.stringify(FULL) });
  await page.goto('/');
  await expect(page.locator('#btnVillage')).toBeVisible();
  const before = await page.evaluate((key) => localStorage.getItem(key), KEY);   // on the menu, before the street can store anything
  await page.locator('#btnVillage').tap();
  await expect(page.locator('#street')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type,
    touchPoints: points.map(([x, y, id = 1]) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 })) });
  // at the pace of a hand, and at rest before it lifts. Ten moves in no time at all look to the browser
  // like a flick, now and then one that goes the other way
  const drag = async (from, to, steps = 10, pace = 16) => {
    await send('touchStart', [from]);
    for (let i = 1; i <= steps; i++) {
      await send('touchMove', [[from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]]);
      if (pace) await page.waitForTimeout(pace);
    }
    if (pace) await page.waitForTimeout(120);
    await send('touchEnd', []);
  };
  await settled(page);
  return { send, drag, before };
}
const scrolled = (page) => page.locator('#street').evaluate((el) => Math.round(el.scrollLeft));
const left = async (page, selector) => (await page.locator(selector).first().boundingBox());

test('a finger pans the street from anywhere: a house, a villager, the sky, and none of them is pressed', async ({ page }) => {
  const { drag, before } = await openStreet(page);
  const middle = (b) => [b.x + b.width / 2, b.y + b.height / 2];
  const spots = { house: middle(await left(page, '[data-house="end/0"]')), sky: [200, 200] };
  for (const [what, at] of Object.entries(spots)) {
    const was = await scrolled(page);
    await drag(at, [at[0] - 130, at[1] + 6]);
    await expect.poll(() => scrolled(page), { message: what }).toBeGreaterThan(was + 80);
    await expect(page.locator('#street'), what).toBeVisible();
  }
  // whoever is in view now
  const who = await page.evaluate(() => {
    for (const el of document.querySelectorAll('.folk')) { const r = el.getBoundingClientRect(); if (r.left > 150 && r.right < 380) return [r.left + r.width / 2, r.top + r.height / 2]; }
    return null;
  });
  if (who) {
    const was = await scrolled(page);
    await drag(who, [who[0] - 120, who[1]]);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(was + 70);
    expect(await page.locator('.folk canvas').evaluateAll((all) => all.filter((cv) => cv.style.translate).length), 'nobody waved').toBe(0);
  }
  expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe(before);
  expect(await page.evaluate(() => [scrollX, scrollY, visualViewport.scale])).toEqual([0, 0, 1]);
});

test('a finger that comes down on a house and wobbles still goes in', async ({ page }) => {
  const { send } = await openStreet(page);
  const b = await left(page, '[data-house="end/0"]');
  const at = [b.x + b.width / 2, b.y + b.height * 0.6];
  await send('touchStart', [at]);
  await send('touchMove', [[at[0] + 5, at[1] - 4]]);
  await send('touchEnd', []);
  await expect(page.locator('#houseName')).toContainText('Moon Town 1');
});

test('a finger that drags up or down over a house does nothing', async ({ page }) => {
  // no tap straight after it: some browsers take that as a finger stopping a flick, and send no click
  const { drag } = await openStreet(page);
  const b = await left(page, '[data-house="end/0"]');
  const at = [b.x + b.width / 2, b.y + b.height * 0.6], was = await scrolled(page);
  for (const by of [-160, 90]) {
    await drag(at, [at[0], at[1] + by]);
    await page.waitForTimeout(60);   // long enough for a click that goes astray
    await expect(page.locator('#street')).toBeVisible();
    expect(await scrolled(page)).toBe(was);
  }
});

test('a second finger on the street changes nothing about the first', async ({ page }) => {
  const { send, before } = await openStreet(page);
  await send('touchStart', [[200, 300, 1]]);
  await send('touchStart', [[200, 300, 1], [90, 520, 2]]);
  await send('touchMove', [[190, 300, 1], [100, 520, 2]]);
  await send('touchEnd', []);
  await expect(page.locator('#street')).toBeVisible();
  expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
  expect(await page.locator('#street').evaluate((el) => getComputedStyle(el).touchAction), 'a finger can pan it and nothing else').toBe('pan-x');
  expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe(before);
});
