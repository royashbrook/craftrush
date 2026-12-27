import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportSave, importSave, loadSave, persistSave, getSaveStatus } from '../js/config.ts';
import { decodeSave, encodeSave } from '../js/savecode.ts';
import { saveSchemaError } from '../js/pwa-safety.ts';
import { contentKey } from '../js/atlaskey.ts';
import * as H from '../js/house.ts';
import * as V from '../js/village.ts';
import { OPENS, REFUSED } from './fixtures/house-saves.mjs';

const KEY = 'craftrush_save_v1';
let store;
/** A device, with this text in its save slot. */
function device(raw) {
  store = raw === null ? {} : { [KEY]: raw };
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  return loadSave();
}
const clone = (v) => JSON.parse(JSON.stringify(v));
const FULL = OPENS['all eight towns, every house full'].save;
const ODD = OPENS['things from another version, gaps and odd numbers'].save;
/** Counted from the raw text, not with the module's own sums. */
const crews = (raw) => [raw.home?.villagers, ...Object.values(raw.world?.towns ?? {}).map((t) => t.villagers)]
  .flatMap((c) => Object.values(c ?? {})).reduce((a, b) => a + b, 0);
/** A house as the old village itself stored one. */
const furnished = (town) => ({ style: town.look.id, decor: clone(town.preset), people: [] });

for (const [name, { save: old, houses: count, raw = JSON.stringify(old) }] of Object.entries(OPENS)) {
  test(`old save, ${name}: every house and every villager is on the street, and looking writes nothing`, () => {
    const save = device(raw);
    const before = JSON.stringify(save);
    const street = V.streetOf(save);
    assert.equal(JSON.stringify(save), before);
    const keys = street.flatMap((t) => t.houses.map((h) => h.key));
    assert.equal(keys.length, count);
    assert.deepEqual([...keys].sort(), H.listHouses(save).map((h) => h.key).sort(), 'each house once');
    for (const t of street) for (const h of t.houses) assert.equal(h.town, t.id, `${h.key} is in its own town`);
    assert.equal(street.reduce((n, t) => n + t.people, 0), crews(JSON.parse(raw)), 'everyone is counted');
    for (const t of street) assert.equal(t.folk.length, t.people ? Math.min(t.people, V.FOLK_SHOWN) : t === street[0] && !crews(JSON.parse(raw)) ? 1 : 0, t.id);
  });

  test(`old save, ${name}: buying a house changes that town and the emeralds, and not one other byte`, async () => {
    for (const { id, price } of V.streetOf(device(raw)).filter((t) => t.price !== null)) {
      const save = device(raw);
      save.emeralds = price + 7;
      const want = clone(save);
      const home = H.TOWNS.find((t) => t.id === id);
      const writes = [], lives = H.currentHouse(save).key;
      const { setItem } = localStorage;
      localStorage.setItem = (k, v) => { writes.push(k); setItem(k, v); };
      assert.equal(V.buyHouse(save, id), 'ok');
      assert.equal(persistSave(save), true);
      assert.deepEqual(writes, [KEY], 'one write');
      assert.equal(H.currentHouse(save).key, lives, 'and they live where they did');

      want.emeralds = 7;
      want.world ??= { town: 'plains', house: 0, carry: null, towns: {} };
      const town = want.world.towns[id] ??= { unlocked: true, villagers: {}, houses: [] };
      town.houses ??= [];
      const flat = H.listHouses(device(raw)).some((h) => h.key === 'playroom');
      if (!town.houses.length && !(flat && id === 'plains')) town.houses.push(furnished(home));   // the free one, until now only worked out
      town.houses.push(furnished(home));
      // someone whose only home is the old playroom: the new house is listed before it, so the save says where they live
      if (flat && id === 'plains' && town.houses.length === 1) Object.assign(want, { lastHouse: 'playroom', hadPlayroom: true });
      const bytes = JSON.stringify(save);
      assert.deepEqual(clone(save), want);
      for (const key of Object.keys(want)) assert.equal(JSON.stringify(save[key]), JSON.stringify(want[key]), key);

      device(bytes);
      const again = loadSave();
      assert.equal(JSON.stringify(again), bytes, 'reloaded');
      assert.equal(V.streetOf(again).find((t) => t.id === id).houses.at(-1).key, `${id}/${town.houses.length - 1}`, 'at the end of the row');
      assert.equal(await decodeSave(await encodeSave(bytes)), bytes, 'the QR code carries it whole');
      const code = exportSave(again);
      device(null);
      assert.ok(importSave(code));
      assert.equal(store[KEY], bytes, 'imported');
      assert.equal(saveSchemaError(JSON.parse(bytes)), '', 'and an older copy of the game takes it');
    }
  });
}

for (const [name, raw] of Object.entries(REFUSED)) {
  test(`a save the game will not load, ${name}: there is a street, and the stored text is not touched`, () => {
    const save = device(raw);
    assert.equal(getSaveStatus(), 'corrupt');
    save.emeralds = 9999;
    assert.ok(V.streetOf(save).length > 0);
    assert.equal(V.buyHouse(save, 'plains'), 'ok');
    assert.equal(persistSave(save), false);
    assert.equal(store[KEY], raw);
  });
}

test('a new player sees their house, a plot and one neighbour, and none of it is stored', () => {
  const save = device(null);
  const [town, ...rest] = V.streetOf(save);
  assert.equal(rest.length, 0);
  assert.equal(town.name, 'Sunny Village');
  assert.deepEqual(town.houses.map((h) => h.name), ['My House']);
  assert.equal(town.people, 0, 'the neighbour is not somebody they own');
  assert.deepEqual(town.folk.map((f) => f.def.id), ['neighbour']);
  assert.equal(town.price, V.HOUSE_PRICES[1]);
  assert.equal(save.world, null);
});

test('a second house does not take the place of the free one, and both keep their furniture', () => {
  const save = device(null);
  save.emeralds = 500;
  assert.equal(V.buyHouse(save, 'plains'), 'ok');
  assert.deepEqual(H.listHouses(save).map((h) => [h.key, h.name]), [['plains/0', 'Sunny Village 1'], ['plains/1', 'Sunny Village 2']]);
  for (const h of H.listHouses(save)) assert.equal(H.thingsIn(save, h).length, 5);
  H.moveThing(save, H.listHouses(save)[1], 0, 0.9, 0.9);
  assert.equal(H.thingsIn(save, H.listHouses(save)[0])[0].x, 0.1, 'and are not the same furniture');
  assert.equal(H.TOWNS[0].preset[0].x, 0.1);
  assert.equal(H.currentHouse(save).key, 'plains/0', 'buying does not move them out of their house');
});

test('each house in a town costs more, four fill it, and too few emeralds changes nothing', () => {
  const save = device(null);
  const paid = [];
  for (const price of [500, 900, 1600]) {
    save.emeralds = price - 1;
    const before = JSON.stringify(save);
    assert.equal(V.streetOf(save)[0].price, price);
    assert.equal(V.buyHouse(save, 'plains'), 'poor');
    assert.equal(JSON.stringify(save), before);
    save.emeralds = price;
    assert.equal(V.buyHouse(save, 'plains'), 'ok');
    paid.push(price - save.emeralds);
    assert.equal(save.emeralds, 0, 'never below zero');
  }
  assert.deepEqual(paid, [500, 900, 1600]);
  save.emeralds = 1e6;
  const full = JSON.stringify(save);
  assert.equal(V.streetOf(save)[0].price, null);
  assert.equal(V.buyHouse(save, 'plains'), 'no');
  for (const id of ['cherry', 'atlantis', '__proto__', 'constructor', '']) assert.equal(V.buyHouse(save, id), 'no', id);
  assert.equal(JSON.stringify(save), full);
});

test('a town with more houses than there are plots, a town never opened and a town nobody knows sell nothing', () => {
  const save = device(JSON.stringify(ODD));
  save.emeralds = 1e6;
  const price = Object.fromEntries(V.streetOf(save).map((t) => [t.id, t.price]));
  assert.deepEqual(price, { plains: 500, desert: 500, snowy: null, atlantis: null });
  const full = device(JSON.stringify(FULL));
  full.world.towns.plains.houses.push(furnished(H.TOWNS[0]));
  assert.equal(V.streetOf(full)[0].houses.length, 5);
  assert.equal(V.streetOf(full)[0].price, null);
});

test('villagers earn nothing: time, counts and emeralds stay as they are', () => {
  const save = device(JSON.stringify(FULL));
  const { home, world } = clone(save);
  V.streetOf(save);
  assert.equal(save.emeralds, FULL.emeralds);
  assert.deepEqual(clone(save.home), home);
  assert.deepEqual(clone(save.world), world);
  // and buying a house does not touch them either
  const one = device(JSON.stringify(OPENS['one full town'].save));
  one.emeralds = 1e4;
  const before = clone(one);
  V.buyHouse(one, 'plains');
  assert.deepEqual(clone(one.home), before.home);
  assert.deepEqual(clone(one.world.towns.plains.villagers), before.world.towns.plains.villagers);
  assert.equal(before.emeralds - one.emeralds, 1600);
});

test('a crowd is drawn as a few, with one of every kind among them', () => {
  const save = device(JSON.stringify({ level: 3, home: { villagers: { farmer: 40, miner: 9, fisher: 1, trader: 2, librarian: 1 }, lastCollect: 5 } }));
  const [town] = V.streetOf(save);
  assert.equal(town.people, 53);
  assert.equal(town.folk.length, 8);
  assert.deepEqual([...new Set(town.folk.map((f) => f.def.id))].sort(), ['farmer', 'fisher', 'librarian', 'miner', 'trader']);
  const looks = town.folk.filter((f) => f.def.id === 'farmer').map((f) => f.look);
  assert.equal(new Set(looks).size, looks.length, 'and two farmers do not look the same');
});

test('odd crews: unknown kinds are neighbours, and halves, words and huge numbers do no harm', () => {
  const [plains, , , atlantis] = V.streetOf(device(JSON.stringify(ODD)));
  assert.equal(plains.people, 7);
  assert.deepEqual([...new Set(plains.folk.map((f) => f.def.id))].sort(), ['farmer', 'neighbour']);
  assert.equal(atlantis.name, 'Far Town');
  const save = device(`{"level":2,"world":{"towns":{"cherry":{"unlocked":true,"houses":[],"villagers":{"farmer":1e300,"miner":0.5}},"snowy":{"villagers":{"miner":0.5}},"__proto__":{"villagers":{"trader":2}}}}}`);
  const street = V.streetOf(save);
  assert.deepEqual(street.map((t) => [t.id, t.people, t.folk.length]), [['cherry', 1e300, 8], ['__proto__', 2, 2]], 'a town with nobody home still shows who lives there');
});

test('the old playroom stands first, and a new house still goes on the end', () => {
  const save = device(JSON.stringify(OPENS['a flat playroom and a town'].save));
  assert.deepEqual(V.streetOf(save)[0].houses.map((h) => h.key), ['playroom', 'plains/0', 'plains/1', 'plains/2']);
  assert.equal(V.streetOf(save)[0].price, null, 'it counts as one of the four');
  const flat = device(JSON.stringify(OPENS['one flat playroom'].save));
  flat.emeralds = 500;
  assert.equal(V.buyHouse(flat, 'plains'), 'ok');
  assert.deepEqual(V.streetOf(flat)[0].houses.map((h) => h.key), ['playroom', 'plains/0']);
  assert.equal(H.currentHouse(flat).key, 'playroom', 'and they still live where they did');
});

const real = (file) => readFileSync(new URL(`fixtures/real-old-saves/${file}.json`, import.meta.url), 'utf8');
/** Playrooms people used: never painted, painted, and as the old versions left them. */
const PLAYROOMS = {
  'never painted': JSON.stringify({ ...OPENS['one flat playroom'].save, roomTier: 'cabin' }),
  painted: JSON.stringify(OPENS['one flat playroom'].save),
  'furniture, and no friends list at all': JSON.stringify({ ...OPENS['one flat playroom'].save, roomTier: 'cabin', playmates: undefined }),
  'real, friends and no furniture': real('playmates-played'),
  'real, painted': real('furniture-played'),
};
function emptyOut(save, ref) {
  while (H.thingsIn(save, ref).length) assert.ok(H.putThingAway(save, ref, 0));
  while (H.friendsIn(save, ref).length) assert.ok(H.putFriendAway(save, ref, 0));
}
const keysOf = (save) => V.streetOf(save).flatMap((t) => t.houses.map((h) => h.key));

for (const [name, raw] of Object.entries(PLAYROOMS)) {
  test(`a playroom, ${name}: buying a house does not move them out, here or after a reload`, () => {
    const save = device(raw);
    save.emeralds = 5000;
    for (let n = 0; n < 3; n++) {
      assert.equal(V.buyHouse(save, 'plains'), 'ok');
      assert.equal(H.currentHouse(save).key, 'playroom');
      persistSave(save);
      assert.equal(H.currentHouse(loadSave()).key, 'playroom');
    }
  });

  for (const when of ['before', 'after']) {
    test(`a playroom, ${name}: emptied ${when} they buy a house, it stays on the street and the price does not fall`, () => {
      let save = device(raw);
      save.emeralds = 5000;
      const [playroom] = H.listHouses(save);
      if (when === 'before') emptyOut(save, playroom);
      assert.equal(V.buyHouse(save, 'plains'), 'ok');
      if (when === 'after') emptyOut(save, playroom);
      const there = (what) => {
        assert.deepEqual(keysOf(save), ['playroom', 'plains/0'], what);
        assert.deepEqual(H.listHouses(save).map((h) => h.key).sort(), ['plains/0', 'playroom'], what);
        assert.equal(V.streetOf(save)[0].price, 900, what);
      };
      there('at once');
      H.goToHouse(save, H.listHouses(save).find((h) => h.key === 'plains/0'));
      there('from next door');
      persistSave(save);
      save = loadSave();
      there('after a reload');
      const code = exportSave(save);
      device(null);
      save = importSave(code);
      there('on a new device');
      // an older copy of the game may leave anything here
      for (const last of ['plains/0', 'playroom', 'nowhere/3', '', 7, null, undefined]) {
        save.lastHouse = last;
        there(`lastHouse is ${last}`);
      }
    });
  }
}

test('a playroom emptied in an earlier version, where nothing says so but where they are, stays too', () => {
  const save = device(JSON.stringify({ ...JSON.parse(PLAYROOMS['never painted']), playmates: [], decor: [], lastHouse: 'playroom', emeralds: 5000 }));
  assert.deepEqual(keysOf(save), ['playroom']);
  assert.equal(V.buyHouse(save, 'plains'), 'ok');
  H.goToHouse(save, H.listHouses(save).find((h) => h.key === 'plains/0'));
  assert.deepEqual(keysOf(save), ['playroom', 'plains/0']);
  assert.equal(V.streetOf(save)[0].price, 900);
});

test('someone who never had a playroom, or never used it, has one house and gets no playroom out of anything they do', () => {
  for (const [who, raw] of [['new', null], ['nobody used it', JSON.stringify(OPENS['a flat playroom nobody used'].save)]]) {
    const save = device(raw);
    save.emeralds = 5000;
    assert.deepEqual(keysOf(save), ['plains/0'], who);
    emptyOut(save, H.currentHouse(save));
    assert.deepEqual(keysOf(save), ['plains/0'], `${who}, emptied`);
    V.buyHouse(save, 'plains');
    for (const h of H.listHouses(save)) { H.goToHouse(save, h); emptyOut(save, h); }
    H.goToHouse(save, H.listHouses(save)[0]);
    assert.deepEqual(keysOf(save), ['plains/0', 'plains/1'], `${who}, after a purchase`);
    assert.equal(V.streetOf(save)[0].price, 900, who);
  }
});

test('a playroom that v1.7.2 has made into a town house is not shown a second time', () => {
  const save = device(PLAYROOMS['never painted']);
  save.emeralds = 5000;
  V.buyHouse(save, 'plains');
  emptyOut(save, H.currentHouse(save));
  // what that version does to such a save
  for (const key of ['playmates', 'decor', 'roomTier']) delete save[key];
  assert.deepEqual(keysOf(save), ['plains/0']);
  assert.equal(H.currentHouse(save).key, 'plains/0');
});

test('the street fits every screen: big houses, whole pixels, and always more to one side or all of it in sight', () => {
  const save = device(null), old = device(JSON.stringify(FULL));
  for (const [w, h] of [[320, 464], [375, 444], [390, 740], [430, 828], [667, 271], [844, 286], [820, 1076], [1180, 716], [1920, 976]]) {
    const { px, high, ground, road } = V.streetSize(w, h), at = `${w}x${h}`;
    assert.ok(V.LOT * px >= 130, `${at} a house is ${V.LOT * px}px wide`);
    assert.ok(V.LOT * px <= w * 0.75, `${at} there is some of the next one to see`);
    for (const wide of [V.LOT, V.VERGE]) assert.ok(Math.abs(wide * px - Math.round(wide * px)) < 1e-6, `${at} no seams`);
    assert.ok(high * px >= h && ground - 46 > 0 && road < high - 12, `${at} everything has its place`);
    for (const s of [save, old]) {
      const towns = V.streetOf(s), plan = V.streetPlan(towns, w, px);
      assert.ok(plan.wide * px >= w - 1e-6, `${at} the street reaches both sides`);
      assert.equal(plan.rows.reduce((n, r) => n + r.wide, 0), plan.wide);
      plan.rows.forEach((r, i) => {
        assert.ok(Math.abs(r.wide * px - Math.round(r.wide * px)) < 1e-6, `${at} no seams between towns`);
        for (let n = 0; n < towns[i].folk.length; n++) {
          const b = V.beat(n, towns[i].folk.length, towns[i], r.verge, r.wide);
          assert.ok(b.lo >= 0 && b.lo <= b.x && b.x <= b.hi && b.hi <= r.wide, `${at} ${towns[i].id} villager ${n}`);
        }
      });
    }
  }
});

test('the street opens at home, with the plot next door as far in sight as leaves the house whole', () => {
  const start = (save, key, w, h) => {
    const { px } = V.streetSize(w, h), view = w / px, towns = V.streetOf(save), plan = V.streetPlan(towns, w, px);
    const from = V.streetStart(towns, plan, key, view);
    const t = towns.findIndex((town) => town.houses.some((x) => x.key === key)), n = towns[t].houses.findIndex((x) => x.key === key);
    return { from, view, lot: plan.rows[t].left + plan.rows[t].verge + V.LOT * n };
  };
  const board = V.LOT + V.BOARD - V.BOARD_HALF;
  for (const [w, h] of [[320, 464], [375, 444], [390, 740], [430, 828], [844, 286], [820, 1076], [1180, 716]]) {
    const { from, view, lot } = start(device(null), 'plains/0', w, h), at = `${w}x${h}`;
    assert.ok(from <= lot + 4 && from + view >= lot + 62, `${at} the house is whole`);
    assert.ok(from + view >= lot + board + 14, `${at} the plus on the board is in sight`);
    assert.ok(from >= lot + (V.LOT - view) / 2 - 1e-9, `${at} never the other way`);
    // no plot next door: home is simply in the middle
    const full = start(device(JSON.stringify(FULL)), 'snowy/3', w, h);
    assert.ok(Math.abs(full.from + full.view / 2 - full.lot - V.LOT / 2) < 1e-9, at);
    const one = device(JSON.stringify(OPENS['real, several towns'].raw ? JSON.parse(OPENS['real, several towns'].raw) : null));
    const first = start(one, 'plains/0', w, h);
    assert.ok(Math.abs(first.from + first.view / 2 - first.lot - V.LOT / 2) < 1e-9, `${at} a house between two others`);
  }
  // once all of the board shows there is no reason to go further
  const wide = start(device(null), 'plains/0', 844, 286);
  assert.ok(wide.from + wide.view >= wide.lot + V.LOT + V.BOARD + V.BOARD_HALF);
  assert.ok(wide.from < wide.lot - 20);
});

test('a stroll stays on its own bit of pavement and is always worth the walk', () => {
  for (const x of [10, 30, 50]) for (let at = 0; at < 1; at += 0.05) {
    const to = V.nextStop(x, 10, 50, at);
    assert.ok(to >= 10 && to <= 50 && Math.abs(to - x) >= 8, `${x} to ${to}`);
  }
});

test('every villager, tree and roof has what the street needs to draw it, in both themes', () => {
  for (const id of ['craft', 'neon']) {
    const at = (file) => JSON.parse(readFileSync(new URL(`../themes/${id}/${file}`, import.meta.url), 'utf8'));
    const house = at('house.json'), packed = at('atlas.json').sprites;
    const drawn = [...house.folk.flatMap((f) => f.looks.map((l) => contentKey(f.sprite, l))),
      ...house.towns.map((t) => contentKey(t.outside.tree.sprite, t.outside.tree.palette ?? null)), 'ui_village', 'ui_house', 'flowers'];
    for (const key of drawn) assert.ok(packed[key], `${id} ${key}`);
    for (const f of house.folk) assert.equal(packed[contentKey(f.sprite, null)].frames.length, 3, `${f.id} stands, steps and waves`);
    for (const t of house.towns) assert.ok(['gable', 'flat', 'steep', 'round'].includes(t.outside.roof.shape), t.id);
    for (const kind of ['farmer', 'miner', 'fisher', 'trader', 'librarian', 'neighbour']) assert.ok(house.folk.some((f) => f.id === kind), kind);
    assert.ok(!packed.villager_body && !packed.head_villager, 'the old villagers stay retired');
  }
});
