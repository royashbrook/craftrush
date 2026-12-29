import { test, expect } from '@playwright/test';

const key = 'craftrush_save_v1';
const stored = (page) => page.evaluate((k) => localStorage.getItem(k), key);
const old = { unlocked: ['steve'], level: 3, tutorialSeen: true, sound: false, sfx: false, music: false,
  emeralds: 71, mine: { depth: 9, energy: 0, pickaxe: 'wood', inv: { diamond: 5 }, mineCoins: 59, dug: ['1,1'] } };

test('a trip to the mine from the street, and a souvenir after a reload', async ({ page, hasTouch }) => {
  const press = (s) => hasTouch ? page.locator(s).tap() : page.locator(s).click();
  await page.addInitScript(([k, data]) => {
    if (localStorage.getItem(k) === null) localStorage.setItem(k, JSON.stringify(data));
  }, [key, old]);
  await page.goto('/');
  await press('#btnVillage');
  await expect(page.locator('#btnMine')).toBeVisible();
  const before = await stored(page);
  expect(JSON.parse(before).mine).toEqual(old.mine);
  await press('#btnMine');
  await expect(page.locator('.exchange')).toContainText('59 old coins');
  await expect(page.locator('.tool')).toContainText('1 ore = 1 emerald');
  await expect(page.locator('#mine .wallet')).toContainText('359 ore');
  await expect(page.locator('#sellOre')).toHaveAccessibleName('Sell for 359 emeralds');
  expect(await stored(page)).toBe(before);
  await press('.rock:nth-of-type(2)');
  const dig = JSON.parse(await stored(page));
  expect(dig.mine.depth).toBe(10);
  expect(dig.mine.mineCoins).toBe(59);
  await expect(page.locator('#sellOre')).toHaveAccessibleName('Sell for 362 emeralds');
  await press('#sellOre');
  await expect(page.locator('#barEmeralds')).toHaveText('433');
  await expect(page.locator('#mine .call')).toContainText('Sold for 362 emeralds!');
  await expect(page.locator('.exchange')).toHaveCount(0);
  await expect(page.locator('#mine .wallet')).toHaveText('Bag: 0 ore');
  await press('#upgrade');
  await expect(page.locator('#barEmeralds')).toHaveText('432');
  await press('[data-find=mine_bloom]');
  await page.reload();
  await press('#btnVillage');
  await press('#btnMine');
  await expect(page.locator('.tool')).toContainText('Stone');
  await expect(page.locator('#sellOre')).toBeDisabled();
  const saved = JSON.parse(await stored(page));
  const { mineCoins, ...kept } = old.mine;
  expect(saved.mine).toEqual({ ...kept, depth: 10, inv: {}, pickaxe: 'stone', orePoints: 0 });
  expect(saved.emeralds).toBe(424);
  await expect(page.locator('#barEmeralds')).toHaveText('424');
  await press('[data-tab=play]');
  await expect(page.locator('#street')).toBeVisible();
  await expect(page.locator('#barEmeralds')).toHaveText('424');
  await press('[data-tab=house]');
  await press('#btnThings');
  await press('[data-card=mine_bloom]');
  await expect(page.locator('[data-card=mine_bloom]')).toHaveCount(0);
  expect(JSON.parse(await stored(page)).world.towns.plains.houses[0].decor.at(-1).item).toBe('mine_bloom');
});

test('a single coal can be sold right away for one emerald', async ({ page }) => {
  await page.addInitScript(([k, data]) => localStorage.setItem(k, JSON.stringify(data)),
    [key, { ...old, emeralds: 0, mine: {} }]);
  await page.goto('/');
  await page.locator('#btnVillage').click();
  await page.locator('#btnMine').click();
  const sell = page.locator('#sellOre');
  await expect(sell).toBeDisabled();
  await page.getByRole('button', { name: 'Dig Coal, worth 1 ore' }).first().click();
  await expect(sell).toHaveAccessibleName('Sell for 1 emerald');
  await sell.click();
  await expect(page.locator('#mine .call')).toContainText('Sold for 1 emerald!');
  await expect(page.locator('#barEmeralds')).toHaveText('1');
  await expect(sell).toBeDisabled();
});

test('all mining controls fit and can be tapped upright or sideways', async ({ page }, info) => {
  await page.addInitScript(([k, data]) => localStorage.setItem(k, JSON.stringify(data)), [key, old]);
  await page.goto('/');
  await page.locator('#btnVillage').press('Enter');
  await page.locator('#btnMine').press('Enter');
  for (const [width, height] of [[320,568], [390,844], [844,390], [768,1024], [568,320]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator('#mine button').evaluateAll((buttons) => buttons.filter((b) => {
      const r = b.getBoundingClientRect();
      return r.width < 44 || r.height < 44 || r.bottom > document.querySelector('#navbar').getBoundingClientRect().top
        || r.left < 0 || r.right > innerWidth || b.scrollWidth > b.clientWidth + 1
        || document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') !== b;
    }).map((b) => b.innerText)), { message: width + 'x' + height }).toEqual([]);
    if (process.env.MINE_LOOK) await page.screenshot({ path: info.outputPath(width + '.png'), scale: 'css' });
  }
});
