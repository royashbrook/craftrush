import { test, expect } from '@playwright/test';

// One tap on a friend opens the dress tray and does nothing else. The tray
// appears under the finger, and the browser then sends that tap's own click to
// whatever is there: it used to put the friend away, or go to the shop. Real
// taps, in every browser, on a friend all over the floor.

const KEY = 'craftrush_save_v1';
const SAVE = {
  level: 9, emeralds: 500, unlocked: ['steve', 'ninja'], cosmeticsOwned: ['none', 'hat_crown', 'hat_party', 'cape_red'],
  world: { town: 'plains', house: 0, carry: null, towns: { plains: { unlocked: true, villagers: {}, houses: [
    { style: 'plains', decor: [], people: [{ skin: 'ninja', cosmetics: { hat: 'hat_crown', cape: 'none' }, x: 0.5, y: 0.8 }] },
    { style: 'plains', decor: [], people: [] },
  ] } } },
};
test.use({ hasTouch: true });

async function openHouse(page, viewport) {
  await page.setViewportSize(viewport);
  await page.addInitScript(({ key, raw }) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  }, { key: KEY, raw: JSON.stringify(SAVE) });
  await page.goto('/');
  await page.locator('.navTab[data-tab="house"]').tap();
  await expect(page.locator('[data-friend]')).toBeVisible();
}
const stored = (page) => page.evaluate((key) => localStorage.getItem(key), KEY);

/** Stand the friend here, in view, and say where a finger lands on them. */
const stand = (page, x, y) => page.evaluate(async ([x, y]) => {
  const friend = CR.save.world.towns.plains.houses[0].people[0];
  friend.x = x; friend.y = y; CR.commit();
  const scene = document.querySelector('#houseScene');
  for (let still = 0, was = ''; still < 3;) {
    await new Promise(requestAnimationFrame);
    const el = document.querySelector('[data-friend]');
    const want = Math.max(0, Math.min(scene.scrollWidth - scene.clientWidth, el.offsetLeft - scene.clientWidth / 2));
    if (Math.abs(scene.scrollLeft - want) > 1) scene.scrollLeft = want;
    const r = el.getBoundingClientRect(), now = `${r.left} ${r.top} ${scene.clientWidth} ${scene.clientHeight}`;
    still = now === was ? still + 1 : 0; was = now;
  }
  const r = document.querySelector('[data-friend]').getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height * 0.6];
}, [x, y]);

for (const [width, height] of [[320, 568], [375, 548], [390, 844], [844, 390]]) {
  test(`a tap on a friend anywhere on the floor only opens the dress tray at ${width}x${height}`, async ({ page }) => {
    await openHouse(page, { width, height });
    const wrong = [];
    for (const x of [0.04, 0.2, 0.4, 0.6, 0.8, 0.96]) for (const y of [0.62, 0.75, 0.88, 1]) {
      const at = await stand(page, x, y);
      const before = await stored(page);
      await page.touchscreen.tap(...at);
      await page.waitForTimeout(40);   // long enough for the click that used to go astray
      const now = await page.evaluate(() => ({ screen: CR.nav.screen, tray: !!document.querySelector('#dressHat'), hat: document.querySelector('#dressHat')?.getAttribute('aria-pressed') }));
      if (now.screen !== 'house' || !now.tray || now.hat !== 'true' || await stored(page) !== before) wrong.push(`${x},${y}: ${JSON.stringify(now)}`);
      if (now.screen !== 'house') await page.locator('.navTab[data-tab="house"]').click();
      await page.evaluate(() => {
        // put back whatever a stray click undid, so one miss does not hide the next
        document.querySelector('#btnTrayClose')?.click();
        const people = CR.save.world.towns.plains.houses[0].people;
        if (!people.length) { people.push(CR.save.friendsAway.pop()); }
        people[0].cosmetics.hat = 'hat_crown'; people[0].cosmetics.cape = 'none'; people[0].skin = 'ninja';
      });
    }
    expect(wrong).toEqual([]);
  });
}

test('the very next tap counts, however quick, and so does a click with no finger', async ({ page }) => {
  await openHouse(page, { width: 390, height: 844 });
  const hat = () => page.evaluate(() => CR.save.world.towns.plains.houses[0].people[0].cosmetics.hat);
  const at = await stand(page, 0.5, 0.75);
  const middle = async (selector) => { const b = await page.locator(selector).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await page.touchscreen.tap(...at);
  // away from the friend: a second tap on the same spot is a double tap, which is another test
  const card = await middle('[data-card="hat_party"]'), close = await middle('#btnTrayClose');
  for (const there of [card, close]) expect(Math.hypot(there[0] - at[0], there[1] - at[1])).toBeGreaterThan(50);
  await page.locator('#btnTrayClose').tap();
  await stand(page, 0.5, 0.75);

  await page.touchscreen.tap(...at);
  await page.touchscreen.tap(...card);
  await expect.poll(hat).toBe('hat_party');
  await page.locator('#btnTrayClose').tap();
  await stand(page, 0.5, 0.75);
  await page.touchscreen.tap(...at);
  await page.touchscreen.tap(...close);
  await expect(page.locator('#houseTray')).toHaveCount(0);
  await stand(page, 0.5, 0.75);

  // a browser that sends no click for a wobbly tap: the tray still opens, and nothing waits to eat a later one
  const wobble = () => page.evaluate(([x, y]) => {
    const el = document.querySelector('[data-friend]');
    el.setPointerCapture = () => {};
    const send = (type, dx) => el.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: x + dx, clientY: y, bubbles: true }));
    send('pointerdown', 0); send('pointermove', 10); send('pointerup', 10);
    delete el.setPointerCapture;
  }, at);
  await wobble();
  await expect(page.locator('#dressHat')).toBeVisible();
  // what a keyboard or a screen reader sends: a click and no pointer
  await page.evaluate(() => document.querySelector('[data-card="none"]').click());
  expect(await hat()).toBe('none');
  await page.locator('#btnTrayClose').tap();
  await stand(page, 0.5, 0.75);
  await wobble();
  await page.locator('[data-card="hat_crown"]').tap();
  expect(await hat()).toBe('hat_crown');
});
