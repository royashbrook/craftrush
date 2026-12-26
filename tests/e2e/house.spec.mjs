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
    // new things land at a random spot in view; behind a lamp, a tap on them would miss
    Math.random = () => 0.5;
    if (raw !== null && localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  }, { key: KEY, raw });
  await page.goto(`/${query}`);
  await page.locator('.navTab[data-tab="house"]').click();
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
      // by key: this test is quicker than any hand, and two quick taps on one spot count as one
      if (open) await page.locator(open).press('Enter');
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

test('nothing standing in the room, and no waiting update, covers the way to the next house', async ({ page }) => {
  const save = structuredClone(FULL);
  // friends all along the top, as high as the room lets them go. Not 0: those stack lowest of all
  save.world.towns.end.houses[0].people = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map((x) => ({ skin: 'ninja', cosmetics: {}, x, y: 0.08 }));
  await openHouse(page, JSON.stringify(save));
  const covered = () => page.evaluate(() => ['btnHousePrev', 'houseName', 'btnHouseNext'].filter((id) => {
    const r = document.getElementById(id).getBoundingClientRect();
    return [[0.5, 0.5], [0.1, 0.1], [0.9, 0.9]].some(([x, y]) =>
      document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)?.closest('button')?.id !== id);
  }));
  for (const [width, height] of [[390, 844], [844, 390], [1180, 820]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator('#house').evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(width);
    const wide = await page.locator('#houseScene').evaluate((el) => el.scrollWidth - el.clientWidth);
    for (const left of [0, wide / 2, wide]) {
      await page.locator('#houseScene').evaluate((el, x) => { el.scrollLeft = x; }, left);
      expect(await covered(), `${width}x${height} at ${left}`).toEqual([]);
    }
    // however high something is dropped, enough of it shows below the arrows to take hold of
    const sign = await page.locator('#houseSign').evaluate((el) => el.getBoundingClientRect().bottom);
    for (const feet of await page.locator('.houseItem.friend').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().bottom))) {
      expect(feet - sign).toBeGreaterThanOrEqual(40);
    }
    // the banner itself needs a real update, so stand one in with its own id and styles
    await page.evaluate(() => {
      const banner = document.createElement('aside');
      banner.id = 'updateBanner'; banner.innerHTML = '<span class="updateCopy"><b>UPDATE READY</b></span><button id="btnApplyUpdate">UPDATE</button>';
      document.querySelector('#stage').append(banner);
    });
    expect(await covered(), `${width}x${height} with an update waiting`).toEqual([]);
    await page.evaluate(() => document.querySelector('#updateBanner').remove());
  }
});

test('the arrows go one way each, and Escape closes a tray', async ({ page }) => {
  await openHouse(page, JSON.stringify(FULL));
  await page.locator('#btnHousePrev').click();
  await expect(page.locator('#houseName')).toContainText('Toadstool Town 4');
  await page.locator('#btnHouseNext').click();
  await expect(page.locator('#houseName')).toContainText('Moon Town 1');

  // with the keyboard too, as often as you like
  await page.locator('#btnHouseNext').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#houseName')).toContainText('Moon Town 2');
  await expect(page.locator('#btnHouseNext')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#houseName')).toContainText('Moon Town 3');
  await expect(page.locator('#houseTray')).toHaveCount(0);

  // and with a tray open, which closes
  await page.locator('#btnThings').press('Enter');
  await page.locator('#btnHousePrev').press('Enter');
  await expect(page.locator('#houseTray')).toHaveCount(0);
  await expect(page.locator('#btnHousePrev')).toBeFocused();

  await page.locator('#btnThings').press('Enter');
  await expect(page.locator('#houseTray')).toBeFocused();
  await page.locator('[data-card="bed"]').press('Enter');
  await expect(page.locator('[data-card="bed"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#btnHouseBuy').press('Enter');
  await expect(page.locator('[data-card="bed"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#houseTray')).toHaveCount(0);
  await expect(page.locator('#btnThings')).toBeFocused();
});

test('a thing can be moved and put away with the keyboard, and friends have names', async ({ page }) => {
  await openHouse(page, JSON.stringify(FULL));
  await expect(page.getByRole('button', { name: 'Ninja, tap to dress up' })).toBeVisible();
  const lamp = page.locator('[data-thing="room_lamp"]');
  const decor = async () => (await stored(page)).world.towns.end.houses[0].decor;
  const was = (await decor())[2];
  await lamp.press('ArrowRight');
  await lamp.press('ArrowUp');
  const now = (await decor())[2];
  expect(now.x).toBeGreaterThan(was.x);
  expect(now.y).toBeLessThan(was.y);
  await lamp.press('Delete');
  await expect(lamp).toHaveCount(0);

  // the last thing put away is first of all, before others in the box that are listed ahead of it
  await page.locator('[data-thing="bed"]').press('Delete');
  await page.locator('#btnThings').click();
  const cards = () => page.locator('.houseCard').evaluateAll((all) => all.slice(0, 4).map((c) => c.dataset.card));
  expect(await cards()).toEqual(['bed', 'chest', 'torch', 'room_lamp']);
  await page.locator('#btnTrayClose').click();

  await page.locator('[data-friend="ninja"]').press('Delete');
  await page.locator('#btnFriends').click();
  await page.locator('[data-resting="ninja"]').press('Enter');
  await expect(page.locator('[data-friend="ninja"]')).toHaveCount(1);
  await expect(page.locator('.houseCard').first()).toBeFocused();
});

test('after a run, House in the bar shows the house, with the reward already saved', async ({ page }) => {
  await openHouse(page, JSON.stringify({ level: 2, emeralds: 7, unlocked: ['steve'], tutorialSeen: true }));
  await page.locator('.navTab[data-tab="play"]').click();
  await page.locator('#btnPlayGates').click();
  await expect(page.locator('#hud')).toBeVisible();
  await page.evaluate(() => { CR.game.setWorth(20); CR.game.endRun(true); });
  await expect(page.locator('#result')).toBeVisible();
  const saved = await stored(page);
  expect(saved.level).toBe(3);
  expect(saved.emeralds).toBeGreaterThan(7);
  // the other tabs leave the card up, as they always have
  await page.locator('.navTab[data-tab="shop"]').click();
  await expect(page.locator('#result')).toBeVisible();

  await page.locator('.navTab[data-tab="house"]').click();
  await expect(page.locator('#result')).toHaveCount(0);
  await expect(page.locator('#btnThings')).toBeVisible();
  expect(await stored(page)).toEqual(saved);
  await page.locator('.navTab[data-tab="play"]').click();
  await page.locator('#btnPlayGates').click();
  await expect(page.locator('#hud')).toBeVisible();
});

test('a run that is going is always shown, whatever screen is under it', async ({ page }) => {
  await openHouse(page, JSON.stringify({ level: 2, emeralds: 0, unlocked: ['steve'], tutorialSeen: true }));
  await page.locator('.navTab[data-tab="play"]').click();
  await page.locator('#btnPlayGates').click();
  await expect(page.locator('#hud')).toBeVisible();
  await page.evaluate(() => CR.game.endRun(false));
  await expect(page.locator('#result')).toBeVisible();
  await page.evaluate(() => { CR.nav.screen = 'house'; });
  await page.locator('#btnRetry').click();
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('#gameCanvas')).toBeVisible();
  const draws = await page.evaluate(async () => {
    const draw = CR.game.render; let n = 0;
    CR.game.render = function () { n++; return draw.call(this); };
    for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
    return n;
  });
  expect(draws).toBeGreaterThan(0);
});

test('from a paused run, the house and its Play button never lose the run', async ({ page }) => {
  await openHouse(page, JSON.stringify({ level: 2, emeralds: 0, unlocked: ['steve'], tutorialSeen: true }));
  await page.locator('.navTab[data-tab="play"]').click();
  await page.locator('#btnPlayGates').click();
  await page.locator('#btnPause').click();
  await page.locator('.navTab[data-tab="house"]').click();
  await page.locator('#btnThings').click();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => CR.game.paused), 'Escape closed the tray, not the pause').toBe(true);
  await page.locator('#btnThings').press('Enter');   // quicker than any hand, and two quick taps on one spot count as one
  await page.locator('[data-card="bed"]').click();
  await page.locator('#btnHousePlay').click();
  await expect(page.locator('#pause')).toBeVisible();
  await page.locator('#btnResume').click();
  await expect(page.locator('#hud')).toBeVisible();
  expect(await page.evaluate(() => CR.game.state)).toBe('run');
});

test('a new player can go to the shop for hats, capes and friends, and one tap comes back', async ({ page }) => {
  await openHouse(page);
  await page.locator('#btnFriends').click();
  await page.locator('[data-card="steve"]').click();
  await page.locator('[data-shop="skin"]').click();
  await expect(page.locator('#shopTab-skin')).toHaveAttribute('aria-selected', 'true');
  for (const what of ['hat', 'cape']) {
    await page.locator('.navTab[data-tab="play"]').click();
    await page.locator('[data-friend="steve"]').click();
    if (what === 'cape') await page.locator('#dressCape').click();
    await page.locator(`[data-shop="${what}"]`).click();
    await expect(page.locator(`#shopTab-${what}`)).toHaveAttribute('aria-selected', 'true');
  }
  await page.locator('.navTab[data-tab="play"]').click();
  await expect(page.locator('#house')).toBeVisible();
});

test('the hidden run is not drawn behind the house, and is back at once', async ({ page }) => {
  await openHouse(page);
  const draws = await page.evaluate(async () => {
    const draw = CR.game.render; let n = 0;
    CR.game.render = function () { n++; return draw.call(this); };
    for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame);
    return n;
  });
  expect(draws).toBe(0);
  await expect(page.locator('#gameCanvas')).toBeHidden();
  // the first painted frame of the menu already has the run behind it
  const first = await page.evaluate(async () => {
    document.querySelector('.navTab[data-tab="play"]').click();
    await new Promise(requestAnimationFrame);
    const cv = document.querySelector('#gameCanvas');
    return { seen: getComputedStyle(cv).visibility, sky: cv.getContext('2d').getImageData(5, 5, 1, 1).data[3] };
  });
  expect(first).toEqual({ seen: 'visible', sky: 255 });
});

test('leaving the house gives the run back its own screen', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('/');
  await page.locator('#btnVillage').waitFor();
  const shape = () => page.evaluate(() => {
    const r = document.querySelector('#stage').getBoundingClientRect();
    const cv = document.querySelector('#gameCanvas');
    return [Math.round(r.width), Math.round(r.height), cv.width, cv.height];
  });
  const before = await shape();
  await page.locator('.navTab[data-tab="house"]').click();
  await expect.poll(async () => (await shape())[0]).toBe(1180);
  await page.locator('.navTab[data-tab="play"]').click();
  await expect.poll(shape).toEqual(before);
});

test('a first tap never spends, a second quick tap buys one, and too few emeralds gets a clear answer', async ({ page }) => {
  await openHouse(page, JSON.stringify({ level: 2, emeralds: 100, unlocked: ['steve'] }));
  await page.locator('#btnThings').press('Enter');
  await expect(page.locator('[data-card="bed"] .cardTag')).toContainText('250');
  await page.locator('[data-card="bed"]').click();
  await expect(page.locator('#houseShort')).toContainText('150 more to go');
  // in the theme's gold, whatever that is
  const gold = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--gold)';
    const want = getComputedStyle(probe).color; probe.remove();
    return [getComputedStyle(document.querySelector('#houseShort')).color, want];
  });
  expect(gold[0]).toBe(gold[1]);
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
  await page.locator('.navTab[data-tab="house"]').press('Enter');
  expect((await stored(page)).world.towns.plains.houses[0].decor[0]).toEqual(moved);

  await drag(page, bed, page.locator('#houseSide'));
  await expect(bed).toHaveCount(0);
  await expect(page.locator('#houseBox')).toHaveCount(0);
  expect((await stored(page)).decorOwned.bed).toBe(1);
  await page.locator('#btnThings').press('Enter');
  await expect(page.locator('[data-card="bed"] .cardTag')).toHaveText('HAVE 1');
  // it is the first card, in full view, on the smallest screens too
  for (const [width, height] of [[320, 568], [844, 390], [667, 375], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => {
      const list = document.querySelector('#houseCards').getBoundingClientRect(), first = document.querySelector('.houseCard');
      const r = first.getBoundingClientRect();
      return [first.dataset.card, r.top >= list.top - 1 && r.bottom <= list.bottom + 1];
    }), { message: `${width}x${height}` }).toEqual(['bed', true]);
  }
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
  await expect(page.locator('[data-shop="hat"]')).toBeVisible();
  await page.locator('[data-card="hat_crown"]').click();
  const people = async () => (await stored(page)).world.towns.plains.houses[0].people;
  expect((await people())[0]).toMatchObject({ skin: 'ninja', cosmetics: { hat: 'hat_crown', cape: 'none' } });

  await page.locator('#btnRest').click();
  await expect(page.locator('[data-friend]')).toHaveCount(0);
  await page.reload();
  await page.locator('.navTab[data-tab="house"]').click();
  await page.locator('#btnFriends').click();
  await page.locator('[data-resting="ninja"]').click();
  await expect(page.locator('[data-friend="ninja"]')).toHaveCount(1);
  expect((await people())[0].cosmetics.hat).toBe('hat_crown');
  expect((await stored(page)).emeralds).toBe(5);
});

test('a whole old village opens, and moving one bed changes one bed', async ({ page }) => {
  const problems = await openHouse(page, JSON.stringify(FULL));
  await expect(page.locator('#houseName')).toContainText('Moon Town 1');
  await expect(page.locator('#house')).not.toContainText(/way back/i);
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
  await page.locator('.navTab[data-tab="house"]').click();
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
