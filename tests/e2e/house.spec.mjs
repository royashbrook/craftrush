import { test, expect } from '@playwright/test';
import { OPENS, REFUSED, VILLAGE_KEYS } from '../fixtures/house-saves.mjs';

// The house in a real browser: getting there, not spending by accident, and
// above all what ends up in storage. The rules themselves are tested in node.

const KEY = 'craftrush_save_v1';
const FULL = OPENS['all eight towns, every house full'].save;
const ODD = OPENS['things from another version, gaps and odd numbers'].save;

/** Open the game on a device with this text in its save slot, and go to the house. */
async function openHouse(page, raw = null, query = '') {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[assets]')) problems.push(m.text()); });
  await page.addInitScript(({ key, raw }) => {
    if (raw !== null && localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  }, { key: KEY, raw });
  await page.goto(`/${query}`);
  await page.locator('#btnHouse').click();
  await expect(page.locator('#houseScene')).toBeVisible();
  return problems;
}
const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
const village = (save) => Object.fromEntries(VILLAGE_KEYS.map((k) => [k, JSON.stringify(save[k])]));

async function drag(page, item, to) {
  await item.scrollIntoViewIfNeeded();
  const from = await item.boundingBox();
  const target = await to.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 6 });
  await page.mouse.up();
}

test('the house is one tap away, and looking at it stores nothing', async ({ page }) => {
  const problems = await openHouse(page);
  await expect(page.locator('#houseName')).toContainText('My House');
  await expect(page.locator('[data-thing]')).toHaveCount(5);
  expect((await stored(page)).world).toBeNull();

  await page.locator('.navTab[data-tab="play"]').click();
  await expect(page.locator('#menu')).toBeVisible();
  await page.locator('.navTab[data-tab="house"]').click();
  await expect(page.locator('#house')).toBeVisible();
  expect((await stored(page)).world).toBeNull();
  expect(problems).toEqual([]);
});

test('on a phone and an ipad, both ways up, the room pans and every button is a full target', async ({ page }) => {
  await openHouse(page, JSON.stringify(FULL));
  for (const [width, height] of [[390, 844], [844, 390], [820, 1180], [1180, 820]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator('#house').evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(width);
    for (const open of ['#btnThings', '#btnFriends', '#btnLook', '#houseName', null]) {
      if (open) await page.locator(open).click();
      // the room is laid out again a frame after its space changes
      await expect.poll(() => page.locator('#houseScene').evaluate((el) => el.scrollWidth - el.clientWidth),
        { message: `${width}x${height} ${open ?? 'closed'} pans` }).toBeGreaterThan(60);
      const seen = await page.evaluate(() => {
        const side = document.querySelector('#houseSide').getBoundingClientRect();
        const nav = document.querySelector('#navbar').getBoundingClientRect();
        const scene = document.querySelector('#houseScene');
        return {
          small: [...document.querySelectorAll('#house button, .houseItem')].map((b) => [b.id || b.dataset.card || b.dataset.thing || b.dataset.house, b.getBoundingClientRect()])
            .filter(([, r]) => r.width < 44 || r.height < 44).map(([id]) => id),
          sideOnScreen: side.right <= innerWidth + 1 && side.bottom <= nav.top + 1,
          roomHeight: scene.clientHeight,
        };
      });
      const where = `${width}x${height} ${open ?? 'closed'}`;
      expect(seen.small, where).toEqual([]);
      expect(seen.sideOnScreen, where).toBe(true);
      expect(seen.roomHeight, where).toBeGreaterThan(230);
      if (open) await page.locator('#btnTrayClose').click();
    }
  }
  const scene = page.locator('#houseScene');
  const box = await scene.boundingBox();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6 - 60, box.y + box.height * 0.45, { steps: 4 });
  await page.mouse.up();
  expect(await scene.evaluate((el) => el.scrollLeft)).toBeGreaterThan(40);
});

test('leaving the house gives the run back its own screen', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('/');
  await page.locator('#btnHouse').waitFor();
  const shape = () => page.evaluate(() => {
    const r = document.querySelector('#stage').getBoundingClientRect();
    const cv = document.querySelector('#gameCanvas');
    return [Math.round(r.width), Math.round(r.height), cv.width, cv.height];
  });
  const before = await shape();
  await page.locator('#btnHouse').click();
  await expect.poll(async () => (await shape())[0]).toBe(1180);
  await page.locator('.navTab[data-tab="play"]').click();
  await expect.poll(shape).toEqual(before);
});

test('a first tap never spends, a second quick tap buys one, and too few emeralds gets a clear answer', async ({ page }) => {
  await openHouse(page, JSON.stringify({ level: 2, emeralds: 100, unlocked: ['steve'] }));
  await page.locator('#btnThings').click();
  await expect(page.locator('[data-card="bed"] .cardTag')).toContainText('250');
  await page.locator('[data-card="bed"]').click();
  await expect(page.locator('#houseShort')).toContainText('150 more to go');
  await expect(page.locator('#btnHouseBuy')).toHaveCount(0);

  await page.locator('[data-card="chest"]').click();
  await expect(page.locator('#barEmeralds')).toHaveText('100');
  await expect(page.locator('#btnHouseBuy')).toContainText('40');
  await page.locator('#btnHouseBuy').dblclick({ noWaitAfter: true });
  await expect(page.locator('#barEmeralds')).toHaveText('60');
  await expect(page.locator('[data-thing]')).toHaveCount(6);
  expect((await stored(page)).emeralds).toBe(60);

  await page.locator('#btnTrayClose').click();
  await page.locator('#btnLook').click();
  await page.locator('[data-card="oak"]').click();
  await expect(page.locator('#houseShort')).toContainText('540 more to go');
  await page.locator('#btnHousePlay').click();
  await expect(page.locator('#menu')).toBeVisible();
});

test('furniture is dragged, put in the box, and comes back out free', async ({ page }) => {
  await openHouse(page, JSON.stringify({ level: 2, emeralds: 0, unlocked: ['steve'] }));
  const bed = page.locator('[data-thing="bed"]');
  await drag(page, bed, page.locator('#houseScene'));
  const moved = (await stored(page)).world.towns.plains.houses[0].decor[0];
  expect(moved.item).toBe('bed');
  expect(moved.x).toBeGreaterThan(0.12);

  await page.reload();
  await page.locator('#btnHouse').click();
  expect((await stored(page)).world.towns.plains.houses[0].decor[0]).toEqual(moved);

  await drag(page, bed, page.locator('#houseSide'));
  await expect(bed).toHaveCount(0);
  await expect(page.locator('#houseBox')).toHaveCount(0);
  expect((await stored(page)).decorOwned.bed).toBe(1);
  await page.locator('#btnThings').click();
  await expect(page.locator('[data-card="bed"] .cardTag')).toHaveText('HAVE 1');
  await page.locator('[data-card="bed"]').click();
  await expect(bed).toHaveCount(1);
  await expect(page.locator('[data-card="bed"] .cardTag')).toContainText('250');
  expect((await stored(page)).emeralds).toBe(0);
});

test('a friend comes over, dresses up, rests, and comes back dressed', async ({ page }) => {
  await openHouse(page, JSON.stringify({ level: 2, emeralds: 5, unlocked: ['steve', 'ninja'], cosmeticsOwned: ['none', 'hat_crown'] }));
  await page.locator('#btnFriends').click();
  await expect(page.locator('#houseCards [data-card]')).toHaveCount(2);
  await page.locator('[data-card="ninja"]').click();
  await page.locator('#btnTrayClose').click();
  await page.locator('[data-friend="ninja"]').click();
  await expect(page.locator('#houseCards [data-card]')).toHaveCount(2);
  await page.locator('[data-card="hat_crown"]').click();
  const people = async () => (await stored(page)).world.towns.plains.houses[0].people;
  expect((await people())[0]).toMatchObject({ skin: 'ninja', cosmetics: { hat: 'hat_crown', cape: 'none' } });

  await page.locator('#btnRest').click();
  await expect(page.locator('[data-friend]')).toHaveCount(0);
  await page.reload();
  await page.locator('#btnHouse').click();
  await page.locator('#btnFriends').click();
  await page.locator('[data-resting="ninja"]').click();
  await expect(page.locator('[data-friend="ninja"]')).toHaveCount(1);
  expect((await people())[0].cosmetics.hat).toBe('hat_crown');
  expect((await stored(page)).emeralds).toBe(5);
});

test('a whole old village opens, and moving one bed changes one bed', async ({ page }) => {
  const problems = await openHouse(page, JSON.stringify(FULL));
  await expect(page.locator('#houseName')).toContainText('Moon Town 1');
  await expect(page.locator('#houseVillagers')).toBeVisible();
  expect(village(await stored(page))).toEqual(village(FULL));

  await page.locator('#btnHouseNext').click();
  await expect(page.locator('#houseName')).toContainText('Moon Town 2');
  await page.locator('#houseName').click();
  await expect(page.locator('[data-house]')).toHaveCount(32);
  await page.locator('[data-house="nether/3"]').click();
  await expect(page.locator('#houseName')).toContainText('Ember Town 4');
  expect(village(await stored(page)), 'walking about changes nothing').toEqual(village(FULL));

  await drag(page, page.locator('[data-thing="bed"]'), page.locator('#houseScene'));
  const now = await stored(page);
  const bed = now.world.towns.nether.houses[3].decor[0];
  const want = structuredClone(FULL);
  expect(bed.x).not.toBe(want.world.towns.nether.houses[3].decor[0].x);
  Object.assign(want.world.towns.nether.houses[3].decor[0], { x: bed.x, y: bed.y });
  expect(village(now)).toEqual(village(want));
  expect(now.emeralds).toBe(FULL.emeralds);

  await page.reload();
  await page.locator('#btnHouse').click();
  await expect(page.locator('#houseName')).toContainText('Ember Town 4');
  expect(village(await stored(page))).toEqual(village(want));
  expect(problems).toEqual([]);
});

test('odd old things get a stand-in, and a carried friend is in the room', async ({ page }) => {
  const problems = await openHouse(page, JSON.stringify(ODD));
  await expect(page.locator('[data-thing="moon_couch"]')).toBeVisible();
  await expect(page.locator('[data-friend="dragon_rider"]')).toHaveCount(2);
  expect(village(await stored(page))).toEqual(village(ODD));
  await page.locator('#btnThings').click();
  await expect(page.locator('[data-card="moon_couch"] .cardTag')).toHaveText('HAVE 2');
  expect(problems).toEqual([]);
});

test('a save that needs rescue is still there, byte for byte, after a visit to the house', async ({ page }) => {
  const raw = REFUSED['a house with no style at all'];
  await openHouse(page, raw);
  await expect(page.locator('#saveWarning')).toBeVisible();
  await page.locator('#btnFriends').click();
  await page.locator('[data-card="steve"]').click();
  await expect(page.locator('[data-friend]')).toHaveCount(1);
  expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe(raw);
});

test('the neon theme paints the same house its own way', async ({ page }) => {
  const problems = await openHouse(page, JSON.stringify(FULL), '?theme=neon');
  await expect(page.locator('#houseName')).toContainText('Moon Town 1');
  await expect(page.locator('[data-thing]')).toHaveCount(10);
  const wall = () => page.locator('.houseBackdrop').evaluate((cv) => [...cv.getContext('2d').getImageData(3, 3, 1, 1).data]);
  expect(await wall()).toEqual([0x24, 0x1f, 0x45, 255]);
  expect(problems).toEqual([]);
});
