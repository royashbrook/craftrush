import { test, expect } from '@playwright/test';
import { heldClock, once, settled, twice } from '../support/held-clock.mjs';

// A paused run can always be found again. Every way off the pause screen and back,
// by touch, ends on RESUME, and behind it is the same run to the last arrow.

const SAVE = { level: 9, emeralds: 40, unlocked: ['steve'], tutorialSeen: true };
const PLAY = '.navTab[data-tab="play"]', SHOP = '.navTab[data-tab="shop"]', HOUSE = '.navTab[data-tab="house"]', MORE = '#navMore';
const BACK = 'the back gesture';
const STREET = [HOUSE, '#btnOutside'], MINE = [...STREET, '#btnMine'];
const WAYS = {
  'Play, from the pause screen itself': [PLAY],
  'back, from the pause screen itself': [BACK],
  'back, again and again': [BACK, BACK, BACK],
  'House, Play in the bar': [HOUSE, PLAY],
  'House, back': [HOUSE, BACK],
  'House, its own Play': [HOUSE, '#btnThings', '[data-card="bed"]', '#btnHousePlay'],
  'House, the shop for friends, Back, Play': [HOUSE, '#btnFriends', '[data-shop="skin"]', PLAY, PLAY],
  'Shop, Play': [SHOP, PLAY],
  'Shop, back': [SHOP, BACK],
  'Shop from the pause screen, Back': ['#btnPauseShop', PLAY],
  'Shop from the pause screen, Settings, Play': ['#btnPauseShop', MORE, PLAY],
  'Settings, Play': [MORE, PLAY],
  'Settings, back': [MORE, BACK],
  'Settings, About, Back, Play': [MORE, '#btnAbout', PLAY, PLAY],
  'Settings, About, back, back': [MORE, '#btnAbout', BACK, BACK],
  'Village, Play': [...STREET, PLAY],
  'Village, back': [...STREET, BACK],
  'Village, a plot, its own Play': [...STREET, '[data-plot="plains"]', '#btnPlotPlay'],
  'Mine, Back, Play': [...MINE, PLAY, PLAY],
  'Mine, back, back': [...MINE, BACK, BACK],
};
test.use({ hasTouch: true });

async function openGame(page, [width, height]) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((raw) => { if (localStorage.getItem('craftrush_save_v1') === null) localStorage.setItem('craftrush_save_v1', raw); }, JSON.stringify(SAVE));
  await page.addInitScript(heldClock);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#btnVillage')).toBeVisible();
}
/** A run two seconds old, by its own steps and not by the clock, and then paused. */
async function pausedRun(page) {
  await once(page, '#btnPlayShooter');
  await expect(page.locator('#hud')).toBeVisible();
  await page.evaluate(() => { CR.paused = true; for (let i = 0; i < 120; i++) CR.game.update(1 / 60); });
  await once(page, '#btnPause');
  await expect(page.locator('#btnResume')).toBeVisible();
  // from here only the game's own pause holds it
  await page.evaluate(() => { CR.paused = false; });
}
/** Everything the run is made of, and the size of the canvas it is on. */
const run = (page) => page.evaluate(() => {
  const g = CR.game, apart = new Set(['canvas', 'ctx', 'save', 'hooks', 'cam', 'queue', 'keys', 'paused', '_timeouts', '_inputCleanup', '_hud']), seen = new WeakSet();
  const all = Object.fromEntries(Object.entries(g).filter(([k]) => !apart.has(k)));
  return JSON.stringify([g.canvas.width, g.canvas.height, all], (_, v) => {
    if (!v || typeof v !== 'object') return v;
    if (seen.has(v)) return 'as above';
    seen.add(v);
    return v;
  });
});
const screen = (page) => page.evaluate(() => [CR.nav.screen, CR.nav.playing]);

for (const size of [[390, 844], [1180, 820]]) {
  test(`every way back from a paused run ends on RESUME, and it is the same run, at ${size.join('x')}`, async ({ page }) => {
    test.setTimeout(90000);
    await openGame(page, size);
    await pausedRun(page);
    const before = await run(page), found = {}, want = {};
    for (const [way, steps] of Object.entries(WAYS)) {
      for (const step of steps) {
        if (step === BACK) await page.goBack(); else await once(page, step);
        if (step === '#btnOutside') await settled(page);
        if (await page.locator('#menu').isVisible()) break;   // one more back from here would leave the game, and the run with it
      }
      want[way] = 'RESUME';
      found[way] = await page.locator('#btnResume').isVisible() ? 'RESUME' : (await screen(page))[0];
      if (found[way] !== 'RESUME') await page.evaluate(() => CR.togglePause(true));   // so the other ways are tried too
      expect(await page.evaluate(() => CR.game.paused), way).toBe(true);
      // hold the steps, so that what RESUME brings back can be read before it moves on
      await page.evaluate(() => { CR.paused = true; });
      await once(page, '#btnResume');
      await expect(page.locator('#hud')).toBeVisible();
      await expect(page.locator('#gameCanvas')).toBeVisible();
      expect(await run(page) === before, `${way}: the same run`).toBe(true);
      expect(await page.evaluate(() => CR.game.paused), way).toBe(false);
      await once(page, '#btnPause');
      await page.evaluate(() => { CR.paused = false; });
    }
    expect(found).toEqual(want);
    // and it does go on
    const at = await page.evaluate(() => CR.game.playerZ);
    await once(page, '#btnResume');
    await expect.poll(() => page.evaluate(() => CR.game.playerZ)).toBeGreaterThan(at);
  });
}

// on a small phone, and on one on its side, the menu has something to press where GIVE UP was
for (const size of [[320, 568], [390, 844], [844, 390], [1180, 820]]) {
  test(`a new run takes GIVE UP first, and a double tap on that starts nothing, at ${size.join('x')}`, async ({ page }) => {
    await openGame(page, size);
    await pausedRun(page);
    const old = await page.evaluate(() => CR.game.runId);
    await once(page, HOUSE);
    await twice(page, PLAY);
    expect(await screen(page), 'a double tap on Play stops at the pause screen').toEqual(['pause', true]);
    expect(await page.evaluate(() => CR.game.paused)).toBe(true);
    await expect(page.locator('#modeLaunchers'), 'no new run can be started over a paused one').toHaveCount(0);
    await page.locator('#btnQuit').scrollIntoViewIfNeeded();
    await twice(page, '#btnQuit');
    expect(await screen(page)).toEqual(['menu', false]);
    await once(page, '#btnPlayGates');
    await expect(page.locator('#hud')).toBeVisible();
    await expect(page.locator('#menu')).toBeHidden();
    expect(await page.evaluate(() => [CR.game.state, CR.game.mode, CR.nav.paused])).toEqual(['run', 'gates', false]);
    expect(await page.evaluate(() => CR.game.runId)).not.toBe(old);
  });
}
