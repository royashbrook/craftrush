import { test, expect } from '@playwright/test';
import { heldClock, once, settled, tapTimes, twice } from '../support/held-clock.mjs';

// Real taps on the street, in every browser, and the double taps of a child in a
// hurry: when the first one swaps the screen, the second must press nothing on it.

const KEY = 'craftrush_save_v1';
const plain = () => ({ style: 'plains', decor: [], people: [] });
const SAVE = {
  level: 9, emeralds: 3000, unlocked: ['steve'], tutorialSeen: true,
  world: { town: 'plains', house: 0, carry: null, towns: { plains: { unlocked: true, villagers: { farmer: 3, miner: 2 }, houses: [plain(), plain()] } } },
};
test.use({ hasTouch: true });

async function openGame(page, [width, height]) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(({ key, raw }) => { if (localStorage.getItem(key) === null) localStorage.setItem(key, raw); }, { key: KEY, raw: JSON.stringify(SAVE) });
  await page.addInitScript(heldClock);
  // everyone stands still, so a tap lands where the test means it to. Walking has its own test
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#btnVillage')).toBeVisible();
}
const text = (page) => page.evaluate((key) => localStorage.getItem(key), KEY);
const screen = (page) => page.evaluate(() => [CR.nav.screen, CR.nav.playing]);
/** The middle of something on the street, brought into view. */
async function middle(page, selector, down = 0.5) {
  await settled(page);
  const el = page.locator(selector).first();
  await el.evaluate((node) => {
    const s = document.querySelector('#street'), r = node.getBoundingClientRect();
    s.scrollLeft += r.left + r.width / 2 - s.clientWidth / 2;
  });
  const b = await el.boundingBox();
  return [b.x + b.width / 2, b.y + b.height * down];
}

for (const size of [[320, 568], [390, 844], [844, 390], [820, 1180], [1180, 820]]) {
  test(`double taps on the street do the same as one at ${size.join('x')}`, async ({ page }) => {
    await openGame(page, size);
    const before = await text(page);
    // whatever a second tap would land on at this size, the page must not hear it
    expect(await twice(page, '#btnVillage')).toBe(1);
    expect(await screen(page), 'the second tap goes into no house').toEqual(['village', false]);
    await expect(page.locator('#plotBar')).toHaveCount(0);

    // all over the front of the house, down to the gate: only in, and nothing in there is pressed
    for (const down of [0.35, 0.6, 0.95]) {
      expect(await twice(page, await middle(page, '[data-house="plains/0"]', down))).toBe(1);
      expect(await screen(page), `in, at ${down}`).toEqual(['house', false]);
      await expect(page.locator('#houseTray')).toHaveCount(0);
      expect(await twice(page, '#btnOutside')).toBe(1);
      expect(await screen(page), `out, at ${down}`).toEqual(['village', false]);
      await expect(page.locator('#plotBar')).toHaveCount(0);
    }
    // Back turns into Play under the finger
    await tapTimes(page, await middle(page, '[data-house="plains/0"]'), 1);
    expect(await twice(page, '.navTab[data-tab="play"]')).toBe(1);
    expect(await screen(page)).toEqual(['village', false]);

    // the bar comes up with BUY in it: a second or fifth tap on the plot does not find it
    for (const down of [0.2, 0.5, 0.95]) {
      expect(await tapTimes(page, await middle(page, '[data-plot="plains"]', down), 5, 200)).toBe(1);
      await expect(page.locator('#plotBar')).toBeVisible();
      await expect(page.locator('#barEmeralds')).toHaveText('3000');
      expect(await twice(page, '#btnPlotClose')).toBe(1);
      await expect(page.locator('#plotBar')).toHaveCount(0);
      expect(await screen(page)).toEqual(['village', false]);
    }
    expect(await text(page), 'and all that wrote nothing').toBe(before);

    await tapTimes(page, await middle(page, '[data-plot="plains"]'), 1);
    expect(await twice(page, '#btnPlotBuy')).toBe(1);
    await expect(page.locator('#barEmeralds')).toHaveText('2100');
    await expect(page.locator('[data-house]')).toHaveCount(3);
    await expect(page.locator('#plotBar')).toHaveCount(0);
    expect(await screen(page)).toEqual(['village', false]);
  });
}

for (const size of [[390, 844], [844, 390], [1180, 820]]) {
  test(`a double tap on a tab stays on that tab, however wide the bar was, at ${size.join('x')}`, async ({ page }) => {
    await openGame(page, size);
    const tab = (name) => `.navTab[data-tab="${name}"]`;
    // the street and the house are as wide as the screen, and the shop and the settings are not
    for (const from of ['village', 'house']) for (const [to, shows] of [['shop', 'shop'], ['settings', 'more']]) {
      await once(page, tab('house'));
      if (from === 'village') await once(page, '#btnOutside');
      await twice(page, tab(to));
      expect(await screen(page), `${from} to ${to}`).toEqual([shows, false]);
    }
    // and Back to the house from its shop, where the bar gets wide again
    await once(page, tab('house'));
    await once(page, '#btnFriends');
    await once(page, '[data-shop="skin"]');
    await twice(page, tab('play'));
    expect(await screen(page)).toEqual(['house', false]);
  });
}

test('one real tap goes in, comes out, buys, and gets a wave', async ({ page }) => {
  await openGame(page, [390, 844]);
  await page.locator('#btnVillage').tap();
  const folk = page.locator('.folk').first();
  await tapTimes(page, await middle(page, '.folk'), 1);
  expect(await folk.locator('canvas').evaluate((cv) => cv.style.translate)).toMatch(/^-66/);
  await tapTimes(page, await middle(page, '[data-house="plains/1"]'), 1);
  await expect(page.locator('#houseName')).toContainText('Sunny Village 2');
  await once(page, '#btnOutside');
  await tapTimes(page, await middle(page, '[data-plot="plains"]'), 1);
  await once(page, '#btnPlotBuy');
  await expect(page.locator('#barEmeralds')).toHaveText('2100');
  await tapTimes(page, await middle(page, '[data-house="plains/2"]'), 1);
  await expect(page.locator('#houseName')).toContainText('Sunny Village 3');
});

test('too few emeralds, tapped twice on Play, stops at the menu', async ({ page }) => {
  await openGame(page, [390, 844]);
  await page.evaluate(() => { CR.save.emeralds = 10; CR.commit(); });
  await once(page, '#btnVillage');
  await tapTimes(page, await middle(page, '[data-plot="plains"]'), 1);
  expect(await twice(page, '#btnPlotPlay')).toBe(1);
  expect(await screen(page)).toEqual(['menu', false]);
});
