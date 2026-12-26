import { test, expect } from '@playwright/test';

// Children double tap a lot. When the first tap swaps what is under the finger,
// the second must not press whatever has just arrived there. Real taps, in every
// browser.

const KEY = 'craftrush_save_v1';
const SAVE = {
  level: 9, emeralds: 500, unlocked: ['steve', 'ninja'], cosmeticsOwned: ['none', 'hat_crown', 'hat_party', 'cape_red'], decorOwned: { torch: 2 },
  world: { town: 'plains', house: 0, carry: null, towns: { plains: { unlocked: true, villagers: {}, houses: [
    { style: 'plains', decor: [], people: [{ skin: 'ninja', cosmetics: { hat: 'hat_crown', cape: 'none' }, x: 0.5, y: 0.8 }] },
    { style: 'plains', decor: [], people: [] }, { style: 'plains', decor: [], people: [] },
  ] } } },
};
test.use({ hasTouch: true });

async function openGame(page, [width, height], save = SAVE) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(({ key, raw }) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, raw);
    // how far apart the browser says the two taps were
    const seen = [];
    for (const t of ['pointerdown', 'pointerup']) addEventListener(t, (e) => { seen.push([t, e.timeStamp]); }, true);
    window.gapOfLastTwoTaps = () => {
      const down = seen.findLastIndex(([t]) => t === 'pointerdown');
      return seen[down][1] - seen[down - 1][1];
    };
  }, { key: KEY, raw: JSON.stringify(save) });
  await page.goto('/');
  await expect(page.locator('#btnHouse')).toBeVisible();
}
const stored = (page) => page.evaluate((key) => localStorage.getItem(key), KEY);

/** Two real taps on one spot. Says whether they came as close together as a double tap does. */
async function doubleTap(page, [x, y], ms) {
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(ms);
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(40);   // long enough for a click that goes astray
  return await page.evaluate(() => window.gapOfLastTwoTaps()) < 320;
}

/** Everything as it was, and the friend standing here, in view. Says where a finger lands on them. */
const stand = (page, x, y) => page.evaluate(async ([x, y]) => {
  const frame = () => new Promise(requestAnimationFrame);
  if (CR.nav.screen !== 'house') { document.querySelector('.navTab[data-tab="house"]').click(); await frame(); }
  document.querySelector('#btnTrayClose')?.click();
  const people = CR.save.world.towns.plains.houses[0].people;
  if (!people.length) people.push(CR.save.friendsAway.pop());
  Object.assign(people[0], { skin: 'ninja', x, y, cosmetics: { hat: 'hat_crown', cape: 'none' } });
  CR.commit();
  const scene = document.querySelector('#houseScene');
  for (let still = 0, was = ''; still < 3;) {
    await frame();
    const el = document.querySelector('[data-friend]');
    const want = Math.max(0, Math.min(scene.scrollWidth - scene.clientWidth, el.offsetLeft - scene.clientWidth / 2));
    if (Math.abs(scene.scrollLeft - want) > 1) scene.scrollLeft = want;
    const r = el.getBoundingClientRect(), now = `${r.left} ${r.top} ${scene.clientWidth} ${scene.clientHeight}`;
    still = now === was ? still + 1 : 0; was = now;
  }
  const r = document.querySelector('[data-friend]').getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height * 0.6];
}, [x, y]);

for (const size of [[320, 568], [375, 548], [390, 844], [844, 390], [820, 1180]]) {
  test(`a double tap on a friend does the same as one tap at ${size.join('x')}`, async ({ page }) => {
    await openGame(page, size);
    await page.locator('#btnHouse').tap();
    await expect(page.locator('[data-friend]')).toBeVisible();
    const wrong = [];
    for (const ms of [90, 250]) for (const x of [0.04, 0.35, 0.65, 0.96]) for (const y of [0.65, 0.8, 1]) {
      for (let tries = 0; tries < 5; tries++) {
        const at = await stand(page, x, y);
        const before = await stored(page);
        const close = await doubleTap(page, at, ms);
        const now = await page.evaluate(() => ({ screen: CR.nav.screen, hats: document.querySelector('#dressHat')?.getAttribute('aria-pressed') }));
        const same = await stored(page) === before;
        if (!close) continue;             // a busy machine held the second tap back: that was two taps
        if (now.screen !== 'house' || now.hats !== 'true' || !same) wrong.push(`${ms}ms at ${x},${y}: ${JSON.stringify(now)} save ${same ? 'same' : 'changed'}`);
        break;
      }
    }
    expect(wrong).toEqual([]);
  });
}

/** A double tap on the middle of this. Quick, so that a busy machine still has time to spare. */
async function twice(page, selector) {
  await page.waitForTimeout(360);   // whatever was tapped before this is over
  const b = await page.locator(selector).first().boundingBox();
  expect(await doubleTap(page, [b.x + b.width / 2, b.y + b.height / 2], 50), 'close enough to be a double tap').toBe(true);
}

for (const size of [[390, 844], [844, 390]]) {
  test(`in a crowded room, a double tap that opens the house or puts a friend away meets nobody else at ${size.join('x')}`, async ({ page }) => {
    // someone under every spot a second tap could land on
    const save = structuredClone(SAVE);
    save.world.towns.plains.houses[0].people = [0.08, 0.3, 0.5, 0.7, 0.9].flatMap((y) =>
      Array.from({ length: 13 }, (_, i) => ({ skin: 'ninja', cosmetics: { hat: 'none', cape: 'none' }, x: 0.02 + i * 0.08, y })));
    await openGame(page, size, save);
    await twice(page, '#btnHouse');
    await expect(page.locator('[data-friend]')).toHaveCount(65);
    await expect(page.locator('#houseTray')).toHaveCount(0);

    await page.locator('[data-friend]').first().press('Enter');
    await twice(page, '#btnRest');
    await expect(page.locator('[data-friend]')).toHaveCount(64);
    await expect(page.locator('#houseTray')).toHaveCount(0);
  });

  test(`a double tap anywhere else in the house does the same as one tap at ${size.join('x')}`, async ({ page }) => {
    await openGame(page, size);
    const house = () => page.evaluate(() => CR.save.world.towns.plains.houses[0]);
    const tray = page.locator('#houseTray');

    await twice(page, '#btnHouse');
    await expect(page.locator('#house')).toBeVisible();
    await expect(tray).toHaveCount(0);
    const before = await stored(page);

    // opening and closing each tray presses nothing in it, and opens no other
    for (const [button, open] of [['#btnThings', 'Pick a thing'], ['#btnFriends', 'Who is coming over?'], ['#btnLook', 'Paint the room']]) {
      await twice(page, button);
      await expect(page.locator('.houseSay'), button).toContainText(open);
      await twice(page, '#btnTrayClose');
      await expect(tray, button).toHaveCount(0);
    }
    expect(await stored(page)).toBe(before);

    // cards: one friend, one thing out of the box, one bought
    await page.locator('#btnFriends').tap();
    await twice(page, '[data-card="steve"]');
    expect((await house()).people).toHaveLength(2);
    await page.locator('#btnTrayClose').tap();
    await page.waitForTimeout(360);
    await page.locator('#btnThings').tap();
    await twice(page, '[data-card="torch"]');
    expect((await house()).decor).toHaveLength(1);
    await twice(page, '[data-card="chest"]');
    await expect(page.locator('#barEmeralds')).toHaveText('500');
    await twice(page, '#btnHouseBuy');
    await expect(page.locator('#barEmeralds')).toHaveText('460');
    expect((await house()).decor).toHaveLength(2);
    await page.locator('#btnTrayClose').tap();

    // put away, and the way to the shop
    await page.locator('[data-friend="ninja"]').press('Enter');
    await twice(page, '#btnRest');
    await expect(page.locator('[data-friend="ninja"]')).toHaveCount(0);
    await expect(tray).toHaveCount(0);
    await page.waitForTimeout(360);
    await page.locator('#btnFriends').tap();
    const settled = await stored(page);
    await twice(page, '[data-shop="skin"]');
    await expect(page.locator('#shop')).toBeVisible();
    await expect(page.locator('[data-shop-item="steve"]'), 'still on what they wear, no other card picked').toHaveAttribute('aria-pressed', 'true');
    expect(await stored(page)).toBe(settled);

    // the arrows are the exception: each tap is a step
    await page.locator('.navTab[data-tab="play"]').tap();
    await twice(page, '#btnHouseNext');
    await expect(page.locator('#houseName')).toContainText('Sunny Village 3');
  });
}
