import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { OPENS, REFUSED, VILLAGE_KEYS } from '../fixtures/house-saves.mjs';
import { settled } from '../support/held-clock.mjs';

// The village street in a real browser: the way in and out, not spending by
// accident, and above all what ends up in storage. The rules are tested in node.

const KEY = 'craftrush_save_v1';
const FULL = OPENS['all eight towns, every house full'].save;
const NEW = { level: 2, emeralds: 0, unlocked: ['steve'], tutorialSeen: true };
const BOARD_FACE = JSON.parse(readFileSync(new URL('../../themes/craft/house.json', import.meta.url), 'utf8')).street.kerb;
const SIZES = [[390, 844], [844, 390], [820, 1180], [1180, 820], [320, 568]];
const HOUSE = '.navTab[data-tab="house"]', PLAY = '.navTab[data-tab="play"]';

/** Open the game on a device with this text in its save slot. */
async function openGame(page, raw = null, query = '') {
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[assets]')) problems.push(m.text()); });
  await page.addInitScript(({ key, raw }) => {
    Math.random = () => 0.5;
    if (raw !== null && localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  }, { key: KEY, raw });
  await page.goto(`/${query}`);
  await expect(page.locator('#btnVillage')).toBeVisible();
  return problems;
}
async function openStreet(page, raw = null, query = '') {
  const problems = await openGame(page, raw, query);
  // by key: these tests are quicker than any hand, and two quick taps on one spot count as one
  await page.locator('#btnVillage').press('Enter');
  await expect(page.locator('#street')).toBeVisible();
  await settled(page);
  return problems;
}
const text = (page) => page.evaluate((key) => localStorage.getItem(key), KEY);
const stored = async (page) => JSON.parse(await text(page));
const village = (save) => Object.fromEntries(VILLAGE_KEYS.map((k) => [k, JSON.stringify(save[k])]));
/** A thing on the street is in sight: some of it that a finger could land on. */
const inSight = (page, selector) => page.locator(selector).evaluate((el) => {
  const r = el.getBoundingClientRect(), s = document.querySelector('#street').getBoundingClientRect();
  return Math.min(r.right, s.right) - Math.max(r.left, s.left);
});

test('the village is one tap from the menu, the house is still one tap, and every way back works', async ({ page }) => {
  const problems = await openStreet(page);
  await expect(page.locator('.townName')).toHaveText('Sunny Village');
  await expect(page.locator('[data-house]')).toHaveCount(1);
  await expect(page.locator('[data-folk="neighbour"]')).toHaveCount(1);
  const before = await text(page);

  // in by the door, out by the button
  await page.locator('[data-house="plains/0"]').click();
  await expect(page.locator('#houseName')).toContainText('My House');
  await expect(page.locator('#house')).not.toContainText(/way back/i);
  await page.locator('#btnOutside').click();
  await expect(page.locator('#street')).toBeVisible();
  await expect(page.locator('#tabPlayLabel')).toHaveText('Play');
  // or by Back, in the bar and as the system's own gesture
  await page.locator('[data-house="plains/0"]').click();
  await expect(page.locator('#tabPlayLabel')).toHaveText('Back');
  await page.locator(PLAY).click();
  await expect(page.locator('#street')).toBeVisible();
  await page.locator('[data-house="plains/0"]').press('Enter');
  await page.goBack();
  await expect(page.locator('#street')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#menu')).toBeVisible();

  // straight home from the bar, and out from there too
  await page.locator(HOUSE).click();
  await expect(page.locator('#house')).toBeVisible();
  await page.locator('#btnOutside').click();
  await expect(page.locator('#street')).toBeVisible();
  await page.locator(HOUSE).click();
  await expect(page.locator('#house')).toBeVisible();
  await page.locator(PLAY).click();
  await expect(page.locator('#menu')).toBeVisible();
  expect(await text(page), 'and none of that wrote anything').toBe(before);
  expect(problems).toEqual([]);
});

for (const [width, height] of SIZES) for (const [who, save, home] of [['new', NEW, 'plains/0'], ['old', FULL, 'end/0']]) {
  test(`${who} at ${width}x${height}: home is in sight, everything is a full target, and nothing covers anything`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openGame(page, JSON.stringify(save));
    await page.locator('#btnVillage').click();
    const where = `${who} ${width}x${height}`;
    await expect.poll(() => page.locator('#village').evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(width);
    await settled(page);
    await expect.poll(() => inSight(page, `[data-house="${home}"]`), { message: `${where} home is in sight` }).toBeGreaterThan(125);
    const seen = await page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect(), nav = box(document.querySelector('#navbar'));
      const scene = document.querySelector('#street');
      return {
        small: [...document.querySelectorAll('#village button')].map((b) => [b.dataset.house ?? b.dataset.plot ?? b.dataset.folk ?? b.id, box(b)])
          .filter(([, r]) => r.width < 44 || r.height < 44).map(([id]) => id),
        low: [...document.querySelectorAll('#village button')].filter((b) => box(b).bottom > nav.top + 1).length,
        pans: scene.scrollWidth - scene.clientWidth, down: scene.scrollHeight - scene.clientHeight,
      };
    });
    expect(seen.small, where).toEqual([]);
    expect(seen.low, `${where} nothing is under the bottom bar`).toBe(0);
    if (who === 'old') expect(seen.pans, where).toBeGreaterThan(width);
    // the roofs and the plot stand clear of the sign and the arrows, or are tall enough to tap below them
    const free = await page.evaluate(() => [...document.querySelectorAll('.lot')].map((lot) => {
      lot.scrollIntoView({ inline: 'center', block: 'nearest' });
      const r = lot.getBoundingClientRect();
      return [0.3, 0.5, 0.65].map((y) => [y, document.elementFromPoint(r.left + r.width / 2, r.top + r.height * y)]).filter(([, el]) => el?.closest('.lot') !== lot)
        .map(([y, el]) => `${lot.dataset.house ?? lot.dataset.plot} at ${y}: ${el?.className || el?.id}`);
    }));
    expect(free.flat(), where).toEqual([]);
  });
}

test('a whole old village is on the street, town by town, and walking all of it changes nothing', async ({ page }) => {
  const problems = await openStreet(page, JSON.stringify(FULL));
  await expect(page.locator('.townName')).toHaveText(['Sunny Village', 'Blossom Town', 'Desert Town', 'Snowy City', 'Savanna Camp', 'Toadstool Town', 'Moon Town', 'Ember Town']);
  await expect(page.locator('[data-house]')).toHaveCount(32);
  await expect(page.locator('.townPeople')).toHaveText(Array(8).fill('12'));
  await expect(page.locator('[data-plot]')).toHaveCount(0);
  for (const kind of ['farmer', 'miner', 'trader', 'librarian']) {
    expect(await page.locator(`[data-town="desert"] [data-folk="${kind}"]`).count(), kind).toBeGreaterThan(0);
  }
  // the arrows go town by town, and round the end
  const signAt = () => page.evaluate(() => {
    const step = document.querySelector('#btnTownPrev').getBoundingClientRect();
    return document.elementsFromPoint(step.right + 24, step.top + 20).find((el) => el.closest('.town'))?.closest('.town').dataset.town;
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [arrow, town] of [['#btnTownNext', 'nether'], ['#btnTownNext', 'plains'], ['#btnTownNext', 'cherry'], ['#btnTownPrev', 'plains'], ['#btnTownPrev', 'nether']]) {
    await page.locator(arrow).click();
    await expect.poll(signAt, { message: `${arrow} to ${town}` }).toBe(town);
  }
  expect(village(await stored(page))).toEqual(village(FULL));

  await page.locator('[data-house="nether/2"]').click();
  await expect(page.locator('#houseName')).toContainText('Ember Town 3');
  await page.locator('#btnOutside').click();
  await expect.poll(() => inSight(page, '[data-house="nether/2"]'), { message: 'out of the door they came in by' }).toBeGreaterThan(125);
  const now = await stored(page);
  expect(village(now), 'only which house they are in is remembered').toEqual(village(FULL));
  expect(now.lastHouse).toBe('nether/2');
  expect(problems).toEqual([]);
});

for (const [who, save] of [['a new player', null], ['a whole old village', FULL], ['an old playroom', OPENS['one flat playroom'].save]]) {
  test(`${who}: opening the street, panning it and tapping about on it stores nothing at all`, async ({ page }) => {
    await openGame(page, save && JSON.stringify(save));
    // read on the menu, before there is a street to store anything
    const all = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    const before = await all();
    await page.evaluate(() => {
      window.stores = [];
      for (const name of ['setItem', 'removeItem', 'clear']) {
        const was = Storage.prototype[name];
        Storage.prototype[name] = function (...a) { window.stores.push([name, a[0]]); return was.apply(this, a); };
      }
    });
    const nothing = async (what) => {
      expect(await page.evaluate(() => window.stores), what).toEqual([]);
      expect(await all(), what).toBe(before);
    };
    await page.locator('#btnVillage').press('Enter');
    await expect(page.locator('#street')).toBeVisible();
    await settled(page);
    await nothing('opening it');

    const at = await page.locator('#street').boundingBox();
    await page.mouse.move(at.x + at.width * 0.7, at.y + 150);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width * 0.2, at.y + 150, { steps: 6 });
    await page.mouse.up();
    await page.locator('#street').evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    await settled(page);
    await nothing('panning it');

    for (const arrow of ['#btnTownNext', '#btnTownPrev']) if (await page.locator(arrow).count()) await page.locator(arrow).click();
    await page.locator('.tile').first().dispatchEvent('click');   // the scenery
    await page.locator('.folk').first().dispatchEvent('click');
    if (await page.locator('[data-plot]').count()) {
      await page.locator('[data-plot]').first().press('Enter');
      await page.keyboard.press('Escape');
    }
    await nothing('tapping about');

    // home and out again, back to the menu, and in once more
    const home = await page.evaluate(() => CR.save.world ? `${CR.save.world.town}/${CR.save.world.house}` : null);
    await page.locator(`[data-house="${home ?? (save ? 'playroom' : 'plains/0')}"]`).press('Enter');
    await expect(page.locator('#house')).toBeVisible();
    await page.locator('#btnOutside').press('Enter');
    await page.locator(PLAY).press('Enter');
    await page.locator('#btnVillage').press('Enter');
    await settled(page);
    await nothing('going home, out, and in again');
  });
}

test('someone with an old playroom buys a house, and House in the bar still goes to the playroom', async ({ page }) => {
  await openStreet(page, JSON.stringify({ ...OPENS['one flat playroom'].save, emeralds: 900 }));
  await page.locator('[data-plot="plains"]').press('Enter');
  await page.locator('#btnPlotBuy').press('Enter');
  await expect(page.locator('[data-house]')).toHaveCount(2);
  await page.locator(HOUSE).press('Enter');
  await expect(page.locator('#houseName')).toContainText('My Playroom');
  await expect(page.locator('[data-friend]')).toHaveCount(2);
});

test('a plot never sells on the first tap, a double press on BUY buys one, and it is there after a reload', async ({ page }) => {
  await openStreet(page, JSON.stringify({ ...NEW, emeralds: 1500 }));
  const plot = page.locator('[data-plot="plains"]');
  await expect(plot).toContainText('500');
  const before = await text(page);
  await plot.click();
  await expect(page.locator('#plotBar')).toBeVisible();
  await expect(page.locator('#btnPlotBuy')).toContainText('500');
  expect(await text(page)).toBe(before);
  await page.locator('#btnPlotClose').click();
  await expect(page.locator('#plotBar')).toHaveCount(0);
  expect(await text(page)).toBe(before);

  await plot.press('Enter');
  await page.evaluate(() => { window.writes = 0; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (...a) { window.writes++; return set.apply(this, a); }; });
  await page.locator('#btnPlotBuy').dblclick({ noWaitAfter: true });
  await expect(page.locator('#barEmeralds')).toHaveText('1000');
  await expect(page.locator('[data-house]')).toHaveCount(2);
  await expect(plot).toContainText('900');
  await expect(page.locator('#plotBar')).toHaveCount(0);
  expect(await page.evaluate(() => window.writes), 'one write').toBe(1);
  const now = await stored(page);
  expect(now.emeralds).toBe(1000);
  expect(now.world.towns.plains.houses).toHaveLength(2);

  await page.reload();
  await page.locator('#btnVillage').click();
  await expect(page.locator('#barEmeralds')).toHaveText('1000');
  await page.locator('[data-house="plains/1"]').click();
  await expect(page.locator('#houseName')).toContainText('Sunny Village 2');
  await expect(page.locator('[data-thing]'), 'with its furniture').toHaveCount(5);
});

test('too few emeralds says how many more, and the way to a run is right there', async ({ page }) => {
  await openStreet(page, JSON.stringify({ ...NEW, emeralds: 310 }));
  await page.locator('[data-plot="plains"]').click();
  await expect(page.locator('#plotShort')).toContainText('190 more to go');
  await expect(page.locator('#btnPlotBuy')).toHaveCount(0);
  await page.locator('#btnPlotPlay').click();
  await expect(page.locator('#menu')).toBeVisible();
  expect((await stored(page)).emeralds).toBe(310);
});

test('two tabs cannot buy the same house twice or bring emeralds back', async ({ page, context }) => {
  await openStreet(page, JSON.stringify({ ...NEW, emeralds: 700 }));
  const other = await context.newPage();
  await openStreet(other);
  for (const tab of [page, other]) {
    await tab.locator('[data-plot="plains"]').press('Enter');
    await tab.locator('#btnPlotBuy').press('Enter');
  }
  await expect(other.locator('#saveWarning')).toBeVisible();
  const now = await stored(page);
  expect([now.emeralds, now.world.towns.plains.houses.length]).toEqual([200, 2]);
  await other.reload();
  await expect(other.locator('#barEmeralds')).toHaveText('200');
});

test('with the keyboard: Escape leaves the plot alone, and a bought house is where you are', async ({ page }) => {
  await openStreet(page, JSON.stringify({ ...NEW, emeralds: 600 }));
  await page.locator('[data-plot="plains"]').press('Enter');
  await expect(page.locator('#plotBar')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#plotBar')).toHaveCount(0);
  await expect(page.locator('[data-plot="plains"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.locator('#btnPlotBuy').press('Enter');
  await expect(page.locator('[data-house="plains/1"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#houseName')).toContainText('Sunny Village 2');
});

test('villagers walk about, but only in sight, and one tap is one wave', async ({ page }) => {
  await openStreet(page, JSON.stringify(FULL));
  const moving = () => page.evaluate(() => document.getAnimations().map((a) => a.effect.target.closest('.folk'))
    .filter(Boolean).map((el) => { const r = el.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth; }));
  await expect.poll(async () => (await moving()).length, { timeout: 15000 }).toBeGreaterThan(0);
  expect((await moving()).every(Boolean), 'nobody walks where nobody looks').toBe(true);
  // nor after the screen is turned, when everyone is given their place again
  await page.setViewportSize({ width: 844, height: 390 });
  await settled(page);
  await page.waitForTimeout(4500);
  await expect.poll(async () => (await moving()).length, { timeout: 15000 }).toBeGreaterThan(0);
  expect((await moving()).every(Boolean), 'and after a turn').toBe(true);

  const before = await text(page);
  const who = page.locator('[data-town="end"] .folk').first();
  const drawing = () => who.locator('canvas').evaluate((cv) => cv.style.translate);
  await who.dispatchEvent('click');
  expect(await drawing()).toMatch(/^-66/);
  await who.dispatchEvent('click');
  expect(await who.evaluate((el) => el.getAnimations({ subtree: true }).length), 'a second tap does not start another').toBeLessThanOrEqual(1);
  await expect.poll(drawing).toBe('');
  expect(await text(page), 'and it is only a wave').toBe(before);
});

test('with reduced motion nobody moves, a tap still gets a wave, and nothing is drawn', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStreet(page, JSON.stringify(FULL));
  await page.evaluate(() => {
    window.strokes = 0; window.walks = 0;
    const { fillRect, drawImage } = CanvasRenderingContext2D.prototype, { animate } = Element.prototype;
    CanvasRenderingContext2D.prototype.fillRect = function (...a) { window.strokes++; return fillRect.apply(this, a); };
    CanvasRenderingContext2D.prototype.drawImage = function (...a) { window.strokes++; return drawImage.apply(this, a); };
    Element.prototype.animate = function (...a) { window.walks++; return animate.apply(this, a); };
  });
  const who = page.locator('[data-town="end"] .folk').first();
  await who.click();
  expect(await who.locator('canvas').evaluate((cv) => cv.style.translate)).toMatch(/^-66/);
  await page.waitForTimeout(5000);   // longer than anyone rests when they do walk
  expect(await page.evaluate(() => [window.strokes, window.walks]), 'neither the street nor the run behind it').toEqual([0, 0]);
  await expect(page.locator('#gameCanvas')).toBeHidden();
});

test('from a paused run, the street and its Play button never lose the run', async ({ page }) => {
  await openGame(page, JSON.stringify(NEW));
  await page.locator('#btnPlayGates').click();
  await page.locator('#btnPause').click();
  await page.locator(HOUSE).click();
  await page.locator('#btnOutside').click();
  await page.locator('[data-plot="plains"]').click();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => CR.game.paused), 'Escape closed the bar, not the pause').toBe(true);
  await page.locator('[data-plot="plains"]').press('Enter');
  await page.locator('#btnPlotPlay').click();
  await page.locator('#btnResume').click();
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('#gameCanvas')).toBeVisible();
  expect(await page.evaluate(() => CR.game.state)).toBe('run');
});

test('a waiting update does not cover the arrows or the sign', async ({ page }) => {
  await openStreet(page, JSON.stringify(FULL));
  // the banner itself needs a real update, so stand one in with its own id and styles
  await page.evaluate(() => {
    const banner = document.createElement('aside');
    banner.id = 'updateBanner'; banner.innerHTML = '<span class="updateCopy"><b>UPDATE READY</b></span><button id="btnApplyUpdate">UPDATE</button>';
    document.querySelector('#stage').append(banner);
  });
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => {
      const banner = document.querySelector('#updateBanner').getBoundingClientRect();
      return ['#btnTownPrev', '#btnTownNext'].every((s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        const sign = [...document.querySelectorAll('.townSign')].every((el) => el.getBoundingClientRect().top >= banner.bottom);
        return sign && r.top >= banner.bottom && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button')?.matches(s);
      });
    }), { message: `${width}x${height}` }).toBe(true);
  }
});

// Two fingers on one house, as when a child tries to zoom. Chromium sends no click after that, but
// iOS sends one to whatever both fingers were on, so these send what it sends.
test('two fingers never go in, open the plot, buy or get a wave, and one finger still does', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStreet(page, JSON.stringify({ ...NEW, emeralds: 3000 }));
  const before = await text(page);
  /** Fingers down on this one after another, all up again, then the click iOS sends. The last finger may land elsewhere. */
  const press = (selector, fingers, last = selector) => page.evaluate(([selector, fingers, last]) => {
    const el = document.querySelector(selector), r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const send = (node, type, id) => node.dispatchEvent(new PointerEvent(type, { pointerId: 40 + id, pointerType: 'touch', isPrimary: id === 0, clientX: x + id * 9, clientY: y, bubbles: true, cancelable: true }));
    const on = (id) => id && id === fingers - 1 ? document.querySelector(last) : el;
    for (let id = 0; id < fingers; id++) send(on(id), 'pointerdown', id);
    for (let id = 0; id < fingers; id++) send(on(id), 'pointerup', id);
    el.dispatchEvent(new PointerEvent('click', { pointerId: 1, pointerType: 'mouse', detail: 1, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  }, [selector, fingers, last]);
  const now = () => page.evaluate(() => [CR.nav.screen, !!document.querySelector('#plotBar'), [...document.querySelectorAll('.folk canvas')].filter((cv) => cv.style.translate).length]);

  for (const fingers of [2, 3]) for (const what of ['[data-house="plains/0"]', '[data-plot="plains"]', '.folk']) {
    await press(what, fingers);
    expect(await now(), `${fingers} fingers on ${what}`).toEqual(['village', false, 0]);
    // the other finger can be anywhere: the bar, the sky, another house
    await press(what, fingers, '#navbar');
    expect(await now(), `${what} and the bottom bar`).toEqual(['village', false, 0]);
  }
  await press('[data-plot="plains"]', 1);
  expect(await now(), 'one finger opens the plot').toEqual(['village', true, 0]);
  await press('#btnPlotBuy', 2);
  expect(await text(page), 'two do not buy').toBe(before);
  await press('#btnPlotClose', 1);
  await press('.folk', 1);
  expect(await now(), 'one gets a wave').toEqual(['village', false, 1]);
  await press('.folk', 2);
  // a key or a screen reader sends a click with no finger at all, and that counts even now
  await page.locator('[data-plot="plains"]').press('Enter');
  expect((await now())[1]).toBe(true);
  await press('#btnPlotBuy', 1);
  await expect(page.locator('[data-house]')).toHaveCount(2);
  expect((await stored(page)).emeralds).toBe(2500);
  await press('[data-house="plains/0"]', 1);
  expect((await now())[0], 'one finger goes in').toBe('house');
});

test('the price on the plot can be read, in both themes', async ({ page }) => {
  for (const query of ['', '?theme=neon']) {
    await openStreet(page, JSON.stringify(NEW), query);
    const contrast = await page.evaluate(() => {
      const plot = document.querySelector('[data-plot]'), cv = plot.previousElementSibling, box = cv.getBoundingClientRect();
      const words = plot.querySelector('.plotPrice').getBoundingClientRect(), px = box.width / cv.width;
      // the board itself, just beside the words
      const board = cv.getContext('2d').getImageData(Math.round((words.left - box.left) / px) - 2, Math.round((words.top + words.height / 2 - box.top) / px), 1, 1).data;
      const ink = getComputedStyle(plot.querySelector('.plotPrice')).color.match(/\d+/g).map(Number);
      const light = (c) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => { const v = c[i] / 255; return sum + k * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
      const [a, b] = [light(ink), light(board)].sort((p, q) => q - p);
      return (a + 0.05) / (b + 0.05);
    });
    expect(contrast, query || 'craft').toBeGreaterThan(4.5);
  }
});

/** A new player's town with this many houses, so that the next one costs 500, 900 or 1600. */
const row = (houses) => JSON.stringify({ ...NEW, world: { town: 'plains', house: houses - 1, carry: null, towns: { plains: { unlocked: true, villagers: {}, houses: Array.from({ length: houses }, () => ({ style: 'plains', decor: [], people: [] })) } } } });
/** Pans the whole street and names every place where these words show and are cut, or are whole and do not show. */
const cutWords = (page, selector, by) => page.evaluate(async ([selector, by]) => {
  const s = document.querySelector('#street'), edge = s.getBoundingClientRect(), out = [];
  const over = [...document.querySelectorAll('.townStep, #btnMine')].map((el) => el.getBoundingClientRect());
  let shown = 0;
  const wrong = () => [...document.querySelectorAll(selector)].flatMap((el) => {
    const r = el.getBoundingClientRect(), shows = getComputedStyle(el).visibility === 'visible';
    // how much room there is on the side with the least: below nothing, and it is cut
    const room = Math.min(r.left - edge.left, edge.right - r.right, ...over.filter((o) => o.bottom > r.top && o.top < r.bottom).map((o) => Math.max(r.left - o.right, o.left - r.right)));
    if (shows && room >= 0) shown++;
    if (room <= -r.width) return [];   // nobody sees any of it
    return Math.abs(room) < 3 || shows === room >= 0 ? [] : [`${el.textContent.trim()} at ${Math.round(s.scrollLeft)}: ${Math.round(room)} to spare, ${shows ? 'shown' : 'hidden'}`];
  });
  for (let left = 0; left <= s.scrollWidth - s.clientWidth + by; left += by) {
    s.scrollLeft = left;
    // the street looks again when the browser says it has scrolled. However long that takes, it has to come out right
    let bad = [];
    for (let frame = 0; frame < 60; frame++) {
      await new Promise(requestAnimationFrame);
      bad = wrong();
      if (!bad.length) break;
    }
    out.push(...bad);
    if (out.length > 4) break;
  }
  return { out, shown: shown > 0 };
}, [selector, by]);

// one page and one load for each save: WebKit can fail a reload that comes right after a load
for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
  for (const [houses, price] of [[1, '500'], [2, '900'], [3, '1600']]) {
    test(`a price of ${price} is whole or not there, wherever the street is panned to, at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openStreet(page, row(houses));
      await expect(page.locator('.plotPrice')).toHaveText(price);
      expect(await cutWords(page, '.plotPrice', 23)).toEqual({ out: [], shown: true });
    });
  }
  test(`a town's name is whole or not there, wherever the street is panned to, at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openStreet(page, JSON.stringify(FULL));
    expect(await cutWords(page, '.townSign', 61)).toEqual({ out: [], shown: true });
  });
}

test('a price that a purchase pushes half off the screen is gone at once', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStreet(page, JSON.stringify({ ...NEW, emeralds: 3000 }));
  const price = page.locator('.plotPrice');
  // the plot moves along by a house and nothing scrolls, so stand where its next place is half in sight
  await page.locator('#street').evaluate((s) => {
    const r = document.querySelector('.plotPrice').getBoundingClientRect(), lot = document.querySelector('.tileBox').getBoundingClientRect().width;
    s.scrollLeft += r.left + r.width / 2 + lot - innerWidth;
  });
  await expect(price).toBeVisible();
  await page.locator('[data-plot="plains"]').press('Enter');
  await page.locator('#btnPlotBuy').press('Enter');
  await expect(price).toHaveText('900');
  const at = await price.evaluate((el) => { const r = el.getBoundingClientRect(); return [r.left < innerWidth - 9, r.right > innerWidth + 9]; });
  expect(at, 'half in sight').toEqual([true, true]);
  await expect(price).toBeHidden();
});

test('when the screen turns, the words are right in the first frame that is painted', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openStreet(page, JSON.stringify(FULL));
  // an observer that comes after the street's own sees each new size just before it is painted
  await page.evaluate(() => {
    window.sizes = 0; window.wrong = [];
    new ResizeObserver(() => {
      sizes++;
      const over = [...document.querySelectorAll('.townStep, #btnMine')].map((el) => el.getBoundingClientRect());
      for (const el of document.querySelectorAll('.townSign')) {
        const r = el.getBoundingClientRect(), shows = getComputedStyle(el).visibility === 'visible';
        const room = Math.min(r.left, innerWidth - r.right, ...over.map((o) => Math.max(r.left - o.right, o.left - r.right)));
        if (room > -r.width && Math.abs(room) >= 3 && shows !== room >= 0) wrong.push(`${el.textContent.trim()} at ${innerWidth}: ${Math.round(room)} to spare, ${shows ? 'shown' : 'hidden'}`);
      }
    }).observe(document.querySelector('#street'));
  });
  await page.locator('#street').dispatchEvent('wheel');   // they have panned, so a turn keeps the middle
  for (const [town, past] of [['desert', -27], ['savanna', -60], ['nether', -27]]) {
    await page.locator(`[data-town="${town}"]`).evaluate((el, x) => { document.querySelector('#street').scrollLeft += el.getBoundingClientRect().left - innerWidth / 2 - x; }, past);
    await settled(page);
    for (const [width, height] of [[390, 844], [844, 390]]) {
      const before = await page.evaluate(() => sizes);
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => sizes)).toBeGreaterThan(before);
      await settled(page);
    }
  }
  expect(await page.evaluate(() => wrong)).toEqual([]);
});

for (const [width, height] of SIZES) {
  test(`the price stands on the board, not beside it, at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openStreet(page, row(3));   // the longest price there is
    const under = await page.evaluate(() => {
      const plot = document.querySelector('[data-plot]'), cv = plot.previousElementSibling, box = cv.getBoundingClientRect(), px = box.width / cv.width;
      const r = plot.querySelector('.plotPrice').getBoundingClientRect(), g = cv.getContext('2d');
      const at = (x, y) => [...g.getImageData(Math.floor((x - box.left) / px), Math.floor((y - box.top) / px), 1, 1).data].slice(0, 3).map((c) => c.toString(16).padStart(2, '0')).join('');
      return [r.left, (r.left + r.right) / 2, r.right].flatMap((x) => [r.top, r.bottom].map((y) => `#${at(x, y)}`));
    });
    expect(under).toEqual(Array(6).fill(BOARD_FACE));
  });
}

for (const [width, height] of [[320, 568], [375, 548], [390, 844], [430, 932]]) {
  test(`a new player at ${width}x${height} sees that a house is for sale, beside all of their own`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openStreet(page);
    const seen = await page.evaluate(() => {
      // where the plus really is: the columns of the plot's drawing with a tall stroke of its green in them
      const cv = document.querySelector('[data-plot]').previousElementSibling, d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      const stroke = [];
      for (let x = 7; x < 45; x++) {   // inside the board's frame: the tree beside it has the same green
        let run = 0, best = 0;
        for (let y = 0; y < cv.height; y++) { const i = (y * cv.width + x) * 4; run = d[i] === 0x3f && d[i + 1] === 0x8f && d[i + 2] === 0x35 ? run + 1 : 0; best = Math.max(best, run); }
        if (best === 9) stroke.push(x);
      }
      // in drawn pixels along each tile: the house with its roof is 4 to 62
      const at = (selector, from, to) => { const r = document.querySelector(selector).parentElement.getBoundingClientRect(), px = r.width / 66; return [r.left + from * px, r.left + to * px]; };
      const house = at('[data-house]', 4, 62), plus = at('[data-plot]', stroke[0] - 3, stroke.at(-1) + 4), board = at('[data-plot]', 5, 47);
      return { strokes: stroke.length, house, plus, board: Math.min(innerWidth, board[1]) - board[0], part: (Math.min(innerWidth, board[1]) - board[0]) / (board[1] - board[0]), wide: house[1] - house[0] };
    });
    expect(seen.strokes, 'one plus, three pixels thick').toBe(3);
    expect(seen.house[0], 'the house is whole').toBeGreaterThanOrEqual(0);
    expect(seen.house[1]).toBeLessThanOrEqual(width);
    expect(seen.plus[1], 'and so is the plus on the board').toBeLessThanOrEqual(width);
    expect(seen.part, 'a good half of the board').toBeGreaterThan(0.5);
    expect(seen.wide, 'and the house is the main thing').toBeGreaterThan(seen.board * 1.8);
  });
}

test('turning the screen keeps the place they panned to', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStreet(page, JSON.stringify(FULL));
  const middle = () => page.evaluate(() => [...document.querySelectorAll('.lot')].map((el) => { const r = el.getBoundingClientRect(); return [Math.abs(r.left + r.width / 2 - innerWidth / 2), el.dataset.house]; }).sort((a, b) => a[0] - b[0])[0][1]);
  await page.locator('#street').dispatchEvent('wheel');
  await page.locator('[data-house="snowy/1"]').evaluate((el) => { const s = document.querySelector('#street'), r = el.getBoundingClientRect(); s.scrollLeft += r.left + r.width / 2 - innerWidth / 2; });
  expect(await middle()).toBe('snowy/1');
  for (const [width, height] of [[844, 390], [390, 844], [1180, 820]]) {
    await page.setViewportSize({ width, height });
    await settled(page);
    expect(await middle(), `${width}x${height}`).toBe('snowy/1');
  }
});

/** The town whose sign is first in sight. */
const town = (page) => page.evaluate(() => {
  const step = document.querySelector('#btnTownPrev').getBoundingClientRect().right;
  return [...document.querySelectorAll('.townSign')].find((el) => el.getBoundingClientRect().left >= step - 1)?.closest('.town').dataset.town;
});

test('quick taps on an arrow add up, and a finger on the street ends what an arrow started', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStreet(page, JSON.stringify({ ...FULL, world: { ...FULL.world, town: 'plains' } }));
  // all while the street is still on its way to the first of them
  await page.locator('#btnTownNext').evaluate((el) => { for (let i = 0; i < 4; i++) el.click(); });
  await settled(page);
  await expect.poll(() => town(page)).toBe('savanna');
  await page.locator('#btnTownPrev').evaluate((el) => { for (let i = 0; i < 2; i++) el.click(); });
  await settled(page);
  await expect.poll(() => town(page)).toBe('desert');

  // they pan on to somewhere else by hand, and the next tap goes on from there
  await page.mouse.move(200, 200);
  await page.mouse.down();
  await page.mouse.move(100, 200, { steps: 4 });
  await page.mouse.up();
  await page.locator('[data-house="mushroom/1"]').evaluate((el) => el.scrollIntoView({ inline: 'center' }));
  await settled(page);
  await page.locator('#btnTownNext').click();
  await settled(page);
  await expect.poll(() => town(page)).toBe('end');
});

test('the sign of the town they are in stays in sight, however far they pan', async ({ page }) => {
  await openStreet(page, JSON.stringify(FULL));
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await settled(page);
    const missing = await page.evaluate(async () => {
      const s = document.querySelector('#street'), out = [];
      for (let left = 0; left < s.scrollWidth - s.clientWidth; left += 97) {
        s.scrollLeft = left;
        await new Promise(requestAnimationFrame);
        // the town that fills the middle of the screen
        const here = [...document.querySelectorAll('.town')].find((el) => { const r = el.getBoundingClientRect(); return r.left <= innerWidth / 2 && r.right > innerWidth / 2; });
        const town = here.getBoundingClientRect(), r = here.querySelector('.townSign').getBoundingClientRect();
        // pushed along by the end of its town, never off the side while there is room for it
        const room = Math.min(town.right, innerWidth) - Math.max(town.left, 0);
        if (room > r.width + 70 && (r.left < 0 || r.right > innerWidth)) out.push(`${here.dataset.town} at ${left}: ${Math.round(r.left)} to ${Math.round(r.right)}`);
      }
      return out;
    });
    expect(missing, `${width}x${height}`).toEqual([]);
  }
});

test('buying a house and turning the screen draw again what they change, just as a fresh visit would', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStreet(page, JSON.stringify({ ...NEW, emeralds: 3000 }));
  const tiles = () => page.evaluate(() => [...document.querySelectorAll('#street .tile')].map((cv) => cv.toDataURL()));
  const fresh = async () => { await page.locator(PLAY).press('Enter'); await page.locator('#btnVillage').press('Enter'); await settled(page); return tiles(); };
  const alone = await tiles();
  await page.locator('[data-plot="plains"]').press('Enter');
  await page.locator('#btnPlotBuy').press('Enter');
  await expect(page.locator('[data-house]')).toHaveCount(2);
  const bought = await tiles();
  expect(bought[1], 'the first house has its number now').not.toBe(alone[1]);
  expect(await fresh()).toEqual(bought);
  await page.setViewportSize({ width: 844, height: 390 });
  await settled(page);
  const turned = await tiles();
  expect(turned[1]).not.toBe(bought[1]);
  expect(await fresh()).toEqual(turned);
});

test('a mouse drags the street along, and letting go over a house does not go in', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await openStreet(page, JSON.stringify(FULL));
  const scene = page.locator('#street');
  await expect.poll(() => inSight(page, '[data-house="end/0"]')).toBeGreaterThan(200);
  const from = await scene.evaluate((el) => el.scrollLeft);
  await page.mouse.move(500, 700);
  await page.mouse.down();
  await page.mouse.move(380, 700, { steps: 5 });
  await page.mouse.up();
  expect(await scene.evaluate((el) => el.scrollLeft)).toBeCloseTo(from + 120, -1);
  await expect(page.locator('#house')).toHaveCount(0);
  await page.locator('[data-house="end/1"]').click();
  await expect(page.locator('#houseName')).toContainText('Moon Town 2');
});

test('a save that needs rescue is still there, byte for byte, after a visit and a house', async ({ page }) => {
  const raw = REFUSED['a house with no style at all'];
  await openStreet(page, raw);
  await expect(page.locator('#saveWarning')).toBeVisible();
  await page.evaluate(() => { CR.save.emeralds = 5000; });
  await page.locator('[data-plot]').first().press('Enter');
  await page.locator('#btnPlotBuy').press('Enter');
  await expect(page.locator('[data-house]')).toHaveCount(2);
  expect(await text(page)).toBe(raw);
});

test('the neon theme has a street of its own', async ({ page }) => {
  const problems = await openStreet(page, JSON.stringify(FULL), '?theme=neon');
  await expect(page.locator('[data-house]')).toHaveCount(32);
  const kerbs = await page.evaluate(() => {
    const cv = document.querySelector('[data-town="end"] .tile');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, seen = new Set();
    for (let i = 0; i < d.length; i += 4) seen.add(`${d[i]},${d[i + 1]},${d[i + 2]}`);
    return seen.has('255,45,149');
  });
  expect(kerbs).toBe(true);
  expect(problems).toEqual([]);
});
