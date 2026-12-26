import { test, expect } from '@playwright/test';
import { heldClock, once, tapTimes, twice } from '../support/held-clock.mjs';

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

/** `held`: the clock moves only when the test says so. One test keeps the browser's own. */
async function openGame(page, [width, height], { save = SAVE, held = true } = {}) {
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
  if (held) await page.addInitScript(heldClock);
  await page.goto('/');
  await expect(page.locator('#btnVillage')).toBeVisible();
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

const HOUSE = '.navTab[data-tab="house"]';
/** One tap opens the tray on hats. Anything else after two is wrong. */
async function check(page, before) {
  const now = await page.evaluate(() => ({ screen: CR.nav.screen, hats: document.querySelector('#dressHat')?.getAttribute('aria-pressed') }));
  const same = await stored(page) === before;
  return now.screen === 'house' && now.hats === 'true' && same ? null : `${JSON.stringify(now)} save ${same ? 'same' : 'changed'}`;
}

for (const size of [[320, 568], [375, 548], [390, 844], [844, 390], [820, 1180]]) {
  test(`a double tap on a friend does the same as one tap at ${size.join('x')}`, async ({ page }) => {
    await openGame(page, size);
    await once(page, HOUSE);
    await expect(page.locator('[data-friend]')).toBeVisible();
    const wrong = [];
    for (const ms of [90, 250]) for (const x of [0.04, 0.35, 0.65, 0.96]) for (const y of [0.65, 0.8, 1]) {
      const at = await stand(page, x, y);
      const before = await stored(page);
      await twice(page, at, ms);
      const what = await check(page, before);
      if (what) wrong.push(`${ms}ms at ${x},${y}: ${what}`);
    }
    expect(wrong).toEqual([]);
  });
}

test('and by the clock of the browser itself', async ({ page }) => {
  await openGame(page, [390, 844], { held: false });
  await page.locator(HOUSE).tap();
  await expect(page.locator('[data-friend]')).toBeVisible();
  const wrong = [];
  for (let tries = 0; tries < 6; tries++) {
    const at = await stand(page, 0.35, 0.8);
    const before = await stored(page);
    await page.waitForTimeout(450);   // nothing before these two for the first to be a double of
    const close = await doubleTap(page, at, 90);
    const what = await check(page, before);
    if (close && what) wrong.push(what);   // too far apart, and a busy machine made them two taps
  }
  expect(wrong).toEqual([]);
});

for (const size of [[390, 844], [844, 390]]) {
  test(`in a crowded room, a double tap that puts a friend away meets nobody else at ${size.join('x')}`, async ({ page }) => {
    // someone under every spot a second tap could land on
    const save = structuredClone(SAVE);
    save.world.towns.plains.houses[0].people = [0.08, 0.3, 0.5, 0.7, 0.9].flatMap((y) =>
      Array.from({ length: 13 }, (_, i) => ({ skin: 'ninja', cosmetics: { hat: 'none', cape: 'none' }, x: 0.02 + i * 0.08, y })));
    await openGame(page, size, { save });
    await twice(page, HOUSE);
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

    await twice(page, HOUSE);
    await expect(page.locator('#house')).toBeVisible();
    await expect(tray).toHaveCount(0);
    const before = await stored(page);

    // opening and closing each tray presses nothing in it, and opens no other
    for (const [button, open] of [['#btnThings', 'Pick a thing'], ['#btnFriends', 'Who is coming over?'], ['#btnLook', 'Paint the room']]) {
      await twice(page, button);
      await expect(page.locator('.houseSay'), button).toContainText(open);
      await twice(page, '#btnTrayClose');
      await expect(tray, button).toHaveCount(0);
      await expect(page.locator('#house'), button).toBeVisible();
    }
    expect(await stored(page)).toBe(before);

    // cards: one friend, one thing out of the box, one bought
    await once(page, '#btnFriends');
    await twice(page, '[data-card="steve"]');
    expect((await house()).people).toHaveLength(2);
    await once(page, '#btnTrayClose');
    await once(page, '#btnThings');
    await twice(page, '[data-card="torch"]');
    expect((await house()).decor).toHaveLength(1);
    await twice(page, '[data-card="chest"]');
    await expect(page.locator('#barEmeralds')).toHaveText('500');
    await twice(page, '#btnHouseBuy');
    await expect(page.locator('#barEmeralds')).toHaveText('460');
    expect((await house()).decor).toHaveLength(2);

    // too few emeralds, and the way to a run: it stops at the menu and starts nothing
    await once(page, '#btnTrayClose');
    await once(page, '#btnLook');
    await once(page, '[data-card="oak"]');
    expect(await twice(page, '#btnHousePlay'), 'the menu never hears the second tap').toBe(1);
    await expect(page.locator('#menu')).toBeVisible();
    expect(await page.evaluate(() => [CR.nav.playing, CR.game.state])).toEqual([false, 'menu']);
    await once(page, HOUSE);

    // put away, and the way to the shop
    await page.locator('[data-friend="ninja"]').press('Enter');
    await twice(page, '#btnRest');
    await expect(page.locator('[data-friend="ninja"]')).toHaveCount(0);
    await expect(tray).toHaveCount(0);
    await once(page, '#btnFriends');
    const settled = await stored(page);
    await twice(page, '[data-shop="skin"]');
    await expect(page.locator('#shop')).toBeVisible();
    await expect(page.locator('[data-shop-item="steve"]'), 'still on what they wear, no other card picked').toHaveAttribute('aria-pressed', 'true');
    expect(await stored(page)).toBe(settled);
    await once(page, '.navTab[data-tab="play"]');

    // the arrows are the exception: each tap is a step
    await tapTimes(page, '#btnHouseNext', 2);
    await expect(page.locator('#houseName')).toContainText('Sunny Village 3');
  });
}

test('with a tray open too, two quick taps on an arrow are two steps', async ({ page }) => {
  await openGame(page, [390, 844]);
  await once(page, HOUSE);
  await once(page, '#btnThings');
  await tapTimes(page, '#btnHouseNext', 2);
  await expect(page.locator('#houseTray')).toHaveCount(0);
  await expect(page.locator('#houseName')).toContainText('Sunny Village 3');
  // on a wide screen the arrow moves when the tray closes, and the second tap would press what comes there
  await page.setViewportSize({ width: 1180, height: 820 });
  await once(page, '#btnThings');
  await tapTimes(page, '#btnHouseNext', 2);
  await expect(page.locator('#houseName')).toContainText('Sunny Village 1');
  await expect(page.locator('#houseTray')).toHaveCount(0);
});

test('a finger that drums on a friend only opens the tray, however long it goes on', async ({ page }) => {
  await openGame(page, [375, 548]);
  await once(page, HOUSE);
  const wrong = [];
  for (const x of [0.04, 0.35, 0.65, 0.96]) for (const y of [0.65, 0.8, 1]) {
    const at = await stand(page, x, y);
    const before = await stored(page);
    await tapTimes(page, at, 5, 200);
    const now = await page.evaluate(() => ({ screen: CR.nav.screen, hats: document.querySelector('#dressHat')?.getAttribute('aria-pressed') }));
    if (now.screen !== 'house' || now.hats !== 'true' || await stored(page) !== before) wrong.push(`${x},${y}: ${JSON.stringify(now)}`);
  }
  expect(wrong).toEqual([]);
});

test('after a mouse puts something in the box, the next finger and the next click both count', async ({ page }) => {
  await openGame(page, [390, 844]);
  await page.locator(HOUSE).click();
  const putAway = async () => {
    const at = await stand(page, 0.5, 0.8);
    const side = await page.locator('#houseSide').boundingBox();
    await page.mouse.move(...at);
    await page.mouse.down();
    await page.mouse.move(at[0] + 30, at[1] + 30, { steps: 3 });
    await page.mouse.move(side.x + side.width / 2, side.y + side.height - 6, { steps: 4 });
    await page.mouse.up();
    await expect(page.locator('[data-friend]')).toHaveCount(0);
  };
  await putAway();
  await once(page, '#btnThings');
  await expect(page.locator('#houseTray')).toBeVisible();
  await putAway();
  await page.locator('#btnThings').click();
  await expect(page.locator('#houseTray')).toBeVisible();
});

test('with the keyboard, both arrows keep their place when they close a tray', async ({ page }) => {
  await openGame(page, [390, 844]);
  await page.locator(HOUSE).press('Enter');
  for (const arrow of ['#btnHouseNext', '#btnHousePrev']) {
    await page.locator('#btnThings').press('Enter');
    await expect(page.locator('#houseTray')).toBeFocused();
    await page.locator(arrow).press('Enter');
    await expect(page.locator('#houseTray')).toHaveCount(0);
    await expect(page.locator(arrow)).toBeFocused();
  }
});
