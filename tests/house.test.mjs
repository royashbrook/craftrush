import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportSave, importSave, loadSave, persistSave, getSaveStatus, SKINS, THEME_ART } from '../js/config.ts';
import { decodeSave, encodeSave } from '../js/savecode.ts';
import { saveSchemaError } from '../js/pwa-safety.ts';
import * as H from '../js/house.ts';
import { OPENS, REFUSED, VILLAGE_KEYS } from './fixtures/house-saves.mjs';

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
/** Every old village key, as text, so a comparison is byte for byte. */
const village = (save) => Object.fromEntries(VILLAGE_KEYS.map((k) => [k, JSON.stringify(save[k])]));
/** What an old save holds once the loader has added the defaults it always adds. */
const DEFAULTS = clone(device(null));
const expected = (save) => village({ ...DEFAULTS, ...save });
/** Look at everything a screen looks at. */
function openEveryHouse(save) {
  const houses = H.listHouses(save);
  for (const ref of houses) {
    H.thingsIn(save, ref); H.friendsIn(save, ref); H.looksFor(save, ref);
    H.houseFull(save, ref, 'things'); H.houseFull(save, ref, 'friends');
  }
  H.friendsAway(save); H.strangeThings(save); H.currentHouse(save);
  for (const part of ['skin', 'hat', 'cape']) H.wardrobe(save, part);
  return houses;
}

for (const [name, { save: old, houses: count, first, raw = JSON.stringify(old) }] of Object.entries(OPENS)) {
  test(`old save, ${name}: opening every house changes nothing`, () => {
    const save = device(raw);
    assert.equal(getSaveStatus(), 'saved', 'the game accepts it');
    const before = JSON.stringify(save);
    assert.equal(openEveryHouse(save).length, count, 'every house is there');
    assert.equal(JSON.stringify(save), before, 'looking writes nothing');
    assert.equal(persistSave(save), true);
    assert.deepEqual(village(JSON.parse(store[KEY])), expected(old));
  });

  test(`old save, ${name}: one change, saved, reloaded, exported and imported, and the rest is byte for byte the same`, async () => {
    const save = device(raw);
    const house = H.currentHouse(save);
    H.moveThing(save, house, 0, 0.5, 0.75);
    assert.equal(persistSave(save), true);

    const want = clone(old);
    if (first) Object.assign(first(want), { x: 0.5, y: 0.75 });
    else {
      // nothing was stored yet, so the free house is: that one and no other
      const town = H.TOWNS[0];
      const decor = clone(town.preset); Object.assign(decor[0], { x: 0.5, y: 0.75 });
      const stored = { unlocked: true, villagers: {}, houses: [{ style: town.look.id, decor, people: [] }] };
      if (want.world) want.world.towns.plains = stored;
      else want.world = { town: 'plains', house: 0, carry: null, towns: { plains: stored } };
    }
    const wanted = expected(want);
    assert.deepEqual(village(JSON.parse(store[KEY])), wanted, 'saved');
    const bytes = store[KEY];

    const again = loadSave();
    assert.deepEqual(village(again), wanted, 'reloaded');
    assert.equal(H.thingsIn(again, H.currentHouse(again))[0].x, 0.5, 'and it is where they put it');

    assert.equal(await decodeSave(await encodeSave(bytes)), bytes, 'the QR code carries it whole');
    const code = exportSave(again);
    device(null);
    assert.ok(importSave(code), 'a new device takes the code');
    assert.deepEqual(village(JSON.parse(store[KEY])), wanted, 'imported');
    assert.equal(saveSchemaError(JSON.parse(store[KEY])), '', 'an older copy of the game takes it too');
  });
}

for (const [name, raw] of Object.entries(REFUSED)) {
  test(`a save the game will not load, ${name}: the house opens and the stored text is not touched`, () => {
    const save = device(raw);
    assert.equal(getSaveStatus(), 'corrupt');
    const [house] = openEveryHouse(save);
    H.moveThing(save, house, 0, 0.5, 0.75);
    assert.equal(persistSave(save), false);
    assert.equal(store[KEY], raw);
  });
}

test('a new player has one free furnished house, and it is stored when they first change it', () => {
  const save = device(null);
  const [house, ...rest] = H.listHouses(save);
  assert.equal(rest.length, 0);
  assert.equal(house.name, 'My House');
  assert.equal(H.thingsIn(save, house).length, 5);
  assert.deepEqual(H.friendsIn(save, house), []);
  assert.equal(save.world, null, 'nothing is stored for looking');

  assert.equal(H.addFriend(save, house, 'steve', 0.4, 0.9), true);
  assert.equal(H.thingsIn(save, house).length, 5, 'the furniture stays where it was');
  assert.equal(save.emeralds, 0, 'and it was free');
  H.moveThing(save, house, 0, 0.9, 0.9);
  assert.notEqual(H.TOWNS[0].preset[0].x, 0.9, 'their bed is a copy, not the pattern for the next house');
});

test('houses keep their old ids and get names of our own', () => {
  const save = device(JSON.stringify(OPENS['all eight towns, every house full'].save));
  const names = H.listHouses(save).filter((h) => h.index === 0).map((h) => h.name);
  assert.deepEqual(names, ['Sunny Village 1', 'Blossom Town 1', 'Desert Town 1', 'Snowy City 1', 'Savanna Camp 1',
    'Toadstool Town 1', 'Moon Town 1', 'Ember Town 1']);
  assert.equal(H.currentHouse(save).key, 'end/0', 'it opens in the house they were last in');
  assert.ok(!/end city|bastion|purpur|blackstone|crafting|cherry|plains village|mushroom/i.test(JSON.stringify([H.TOWNS, H.THINGS, H.LOOKS]
    .flat().map((x) => [x.name, x.look?.name]))));
  assert.equal(H.thingById('crafting_table').name, 'Workbench');
});

test('going to another house is remembered without touching the old pointer', () => {
  const save = device(JSON.stringify(OPENS['one full town'].save));
  const world = JSON.stringify(save.world);
  H.goToHouse(save, H.listHouses(save)[2]);
  persistSave(save);
  assert.equal(H.currentHouse(loadSave()).key, 'plains/2');
  assert.equal(JSON.stringify(save.world), world);
  save.lastHouse = 'somewhere/7';
  assert.equal(H.currentHouse(save).key, 'plains/1', 'a house that is not there falls back to the old one');
});

test('a carried friend is standing in the house that opens, and moves in when touched', () => {
  const save = device(JSON.stringify(OPENS['a friend being carried'].save));
  const house = H.currentHouse(save);
  const found = H.listHouses(save).flatMap((h) => H.friendsIn(save, h)).filter((f) => f.at === 'carry');
  assert.deepEqual(found.map((f) => [f.skin, f.hat, f.cape]), [['knight', 'hat_crown', 'cape_ocean']], 'in one house, once');
  const elsewhere = H.listHouses(save)[0];
  H.goToHouse(save, elsewhere);
  assert.ok(H.friendsIn(save, house).some((f) => f.at === 'carry'), 'and stays there when the player goes next door');

  const at = H.moveFriend(save, house, 'carry', 0.6, 0.9);
  assert.equal(save.world.carry, null);
  const stored = save.world.towns.plains.houses[1].people;
  assert.equal(stored.length, 2);
  assert.deepEqual(stored[at], { skin: 'knight', cosmetics: { cape: 'cape_ocean', hat: 'hat_crown' }, x: 0.6, y: 0.9, nickname: 'Bo' });
});

test('what this version does not know gets a stand-in and keeps its stored value', () => {
  const { save: old } = OPENS['things from another version, gaps and odd numbers'];
  const save = device(JSON.stringify(old));
  const houses = H.listHouses(save);
  assert.deepEqual(houses.map((h) => h.key), ['plains/0', 'desert/0', 'snowy/0', 'atlantis/0']);
  const [plains, desert, , atlantis] = houses;
  const things = H.thingsIn(save, plains);
  assert.deepEqual(things.map((t) => [t.item, !!t.def]), [['moon_couch', false], ['bed', true], ['cake', true], ['torch', true]]);
  for (const t of [...things, ...H.friendsIn(save, plains)]) {
    assert.ok(t.x >= 0 && t.x <= 1 && t.y >= 0 && t.y <= 1, `${t.item ?? t.skin} is in the room`);
  }
  assert.equal(plains.look.id, 'plains', 'an unknown look shows the town one');
  assert.equal(H.thingsIn(save, desert).length, 5, 'a town they own with no house in it gets its house');
  assert.equal(atlantis.name, 'Far Town');
  assert.deepEqual(H.friendsIn(save, plains).map((f) => f.skin), ['dragon_rider', 'zombie', 'steve', 'dragon_rider']);
  assert.deepEqual(H.strangeThings(save), ['moon_couch', 'constructor']);
  assert.equal(H.inBox(save, 'toString'), 0, 'a name every object has is not furniture');

  // and it can be used like anything else
  assert.equal(H.putThingAway(save, plains, 0), true);
  assert.equal(save.decorOwned.moon_couch, 3);
  assert.equal(H.placeThing(save, atlantis, 'moon_couch', 0.5, 0.9), true);
  assert.equal(save.decorOwned.moon_couch, 2);
  assert.equal(save.world.towns.atlantis.houses[0].style, 'coral');
});

test('furniture is bought once, goes back in the box, and comes out free', () => {
  const save = device(null);
  const [house] = H.listHouses(save);
  save.emeralds = 100;
  assert.equal(H.buyThing(save, house, 'bed', 0.5, 0.9), 'poor');
  assert.deepEqual([save.emeralds, save.world], [100, null], 'not enough changes nothing');
  assert.equal(H.buyThing(save, house, 'nonsense', 0.5, 0.9), 'no');
  assert.equal(H.buyThing(save, house, 'potted_plant', 0.5, 0.9), 'ok');
  assert.equal(save.emeralds, 40);
  const bought = H.thingsIn(save, house).length - 1;
  assert.equal(H.putThingAway(save, house, bought), true);
  assert.equal(H.inBox(save, 'potted_plant'), 1);
  assert.equal(H.placeThing(save, house, 'potted_plant', 0.2, 0.9), true);
  assert.equal(H.placeThing(save, house, 'potted_plant', 0.2, 0.9), false, 'there was only one');
  assert.equal(save.emeralds, 40);
});

test('a thing the box cannot count stays in the room', () => {
  const save = device(null);
  const [house] = H.listHouses(save);
  H.moveThing(save, house, 0, 0.1, 0.8);
  save.decorOwned.bed = 1e300;
  assert.equal(H.putThingAway(save, house, 0), false);
  assert.equal(H.thingsIn(save, house).length, 5);
});

test('a thing taken out of the box is in the room, and the box has one less', () => {
  const save = device(JSON.stringify(OPENS['one full town'].save));
  const house = H.currentHouse(save);
  const before = H.thingsIn(save, house);
  assert.equal(H.placeThing(save, house, 'cake', 0.25, 0.875), true);
  const after = H.thingsIn(save, house);
  assert.deepEqual(after.slice(0, -1), before, 'the rest stays');
  assert.deepEqual([after.at(-1).item, after.at(-1).x, after.at(-1).y], ['cake', 0.25, 0.875]);
  assert.equal(save.decorOwned.cake, 1);
});

test('storing a town\'s first house keeps everything the town already held', () => {
  const save = device(JSON.stringify(OPENS['things from another version, gaps and odd numbers'].save));
  const town = { unlocked: true, villagers: { farmer: 3, wizard: 1 }, sign: 'mind the cactus' };
  save.world.towns.desert = clone(town);
  const desert = H.listHouses(save).find((h) => h.key === 'desert/0');
  H.moveThing(save, desert, 0, 0.5, 0.75);
  const { houses, ...rest } = clone(save.world.towns.desert);
  assert.equal(houses.length, 1);
  assert.deepEqual(rest, town);
});

test('a resting friend keeps what this version does not know about them', () => {
  const save = device(JSON.stringify(OPENS['things from another version, gaps and odd numbers'].save));
  const [house, , snowy] = H.listHouses(save);
  const friend = save.world.towns.plains.houses[0].people[0];
  friend.nickname = 'Bo'; friend.likes = ['cake', { colour: 'red' }];
  const was = clone(friend);
  assert.equal(H.putFriendAway(save, house, 0), true);
  assert.deepEqual(clone(save.friendsAway), [was]);
  assert.equal(H.bringFriendBack(save, snowy, 0, 0.5, 0.75), true);
  assert.deepEqual(clone(save.world.towns.snowy.houses[0].people[0]), { ...was, x: 0.5, y: 0.75 });
});

test('a list of resting friends this version cannot read is left alone, and the friend stays', () => {
  for (const odd of [{ later: 'version' }, 'later', 7, null]) {
    const save = device(JSON.stringify({ ...OPENS['one full town'].save, friendsAway: odd }));
    const house = H.currentHouse(save);
    assert.equal(H.putFriendAway(save, house, 0), false);
    assert.deepEqual(clone(save.friendsAway), odd);
    assert.equal(H.friendsIn(save, house).length, 1);
    assert.deepEqual(H.friendsAway(save), []);
  }
});

test('a place that is not a number is never stored', () => {
  const save = device(JSON.stringify(OPENS['one full town'].save));
  const house = H.currentHouse(save);
  for (const n of [NaN, Infinity, -Infinity]) {
    H.moveThing(save, house, 0, n, n);
    H.moveFriend(save, house, 0, n, n);
    H.addFriend(save, house, 'steve', n, n);
    H.placeThing(save, house, 'cake', n, n);
    const text = JSON.stringify(save.world);
    assert.ok(!text.includes('"x":null') && !text.includes('"y":null'), `${n}`);
    assert.equal(saveSchemaError(JSON.parse(JSON.stringify(save))), '');
  }
});

test('friends come from skins they own, get dressed in what they own, and rest without losing it', () => {
  const save = device(JSON.stringify(OPENS['one full town'].save));
  const [house, , empty] = H.listHouses(save);
  assert.equal(H.addFriend(save, empty, 'wizard', 0.5, 0.9), false, 'not a skin they have');
  assert.equal(H.addFriend(save, empty, 'ninja', 0.5, 0.9), true);
  assert.equal(H.dressFriend(save, empty, 0, 'hat', 'hat_crown'), 0);
  H.dressFriend(save, empty, 0, 'cape', 'cape_galaxy');
  assert.deepEqual(H.friendsIn(save, empty).map((f) => [f.skin, f.hat, f.cape]), [['ninja', 'hat_crown', 'none']]);
  assert.deepEqual(H.wardrobe(save, 'hat').map((w) => w.id), ['none', 'hat_party', 'hat_crown']);

  assert.equal(H.putFriendAway(save, empty, 0), true);
  assert.deepEqual(H.friendsIn(save, empty), []);
  persistSave(save);
  const again = loadSave();
  assert.deepEqual(H.friendsAway(again).map((f) => [f.skin, f.hat]), [['ninja', 'hat_crown']]);
  assert.equal(H.bringFriendBack(again, house, 0, 0.3, 0.9), true, 'and can come out in another house');
  assert.deepEqual(H.friendsAway(again), []);
  assert.equal(H.friendsIn(again, house).at(-1).hat, 'hat_crown');
});

test('a friend with nothing on, or a skin they no longer have, can still be dressed', () => {
  const save = device(JSON.stringify(OPENS['things from another version, gaps and odd numbers'].save));
  const [house] = H.listHouses(save);
  H.dressFriend(save, house, 1, 'hat', 'hat_party');
  H.dressFriend(save, house, 0, 'hat', 'hat_crown');
  const people = save.world.towns.plains.houses[0].people;
  assert.deepEqual(people[1], { skin: 'zombie', cosmetics: { hat: 'hat_party' } });
  assert.deepEqual(people[0].cosmetics, { hat: 'hat_crown', cape: 'cape_red', glasses: 'cool' });
});

test('paint: the town look is free, others are bought once and kept', () => {
  const save = device(null);
  const [house] = H.listHouses(save);
  save.emeralds = 700;
  assert.equal(H.setLook(save, house, 'oak'), 'no', 'picking it does not spend');
  assert.equal(save.emeralds, 700);
  assert.equal(H.setLook(save, house, 'oak', true), 'ok');
  assert.equal(save.emeralds, 100);
  assert.equal(H.setLook(save, H.currentHouse(save), 'stone', true), 'poor');
  assert.equal(H.currentHouse(save).look.id, 'oak');
  assert.equal(H.setLook(save, H.currentHouse(save), 'plains'), 'ok');
  assert.equal(H.setLook(save, H.currentHouse(save), 'oak', true), 'ok');
  assert.equal(save.emeralds, 100, 'and never paid for twice');
});

test('the playroom stays on the list after everything in it is put away', () => {
  const save = device(JSON.stringify(OPENS['one flat playroom'].save));
  const [house] = H.listHouses(save);
  H.setLook(save, house, 'cabin');
  while (H.thingsIn(save, house).length) assert.ok(H.putThingAway(save, house, 0));
  while (H.friendsIn(save, house).length) assert.ok(H.putFriendAway(save, house, 0));
  assert.deepEqual(H.listHouses(save).map((h) => h.key), ['playroom']);
  assert.equal(H.friendsAway(save).length, 2);
  assert.equal(save.world, null, 'and no second house appears');
});

test('a full house takes no more, and says so before it takes any emeralds', () => {
  const save = device(null);
  const [house] = H.listHouses(save);
  save.emeralds = 1e6;
  while (H.buyThing(save, house, 'torch', 0.5, 0.9) === 'ok') { /* fill it up */ }
  assert.equal(H.thingsIn(save, house).length, H.MAX_THINGS);
  const left = save.emeralds;
  assert.equal(H.buyThing(save, house, 'torch', 0.5, 0.9), 'full');
  assert.equal(save.emeralds, left);
  while (H.addFriend(save, house, 'steve', 0.5, 0.9)) { /* everyone */ }
  assert.equal(H.friendsIn(save, house).length, H.MAX_FRIENDS);
  assert.ok(JSON.stringify(save.world).length < 16_000, 'a full house is a small part of the 1 MiB a save may be');
});

/** An old save whose first house holds this many things, each in its own place. */
const houseOf = (count) => {
  const save = clone(OPENS['one full town'].save);
  save.world.house = 0;
  save.world.towns.plains.houses[0].decor = Array.from({ length: count }, (_, i) => (
    { item: i % 2 ? 'torch' : 'cake', x: ((i * 37) % 101) / 101, y: ((i * 53) % 97) / 97 }));
  return { ...save, emeralds: 1e6, decorOwned: { cake: 30 } };
};

test('a house filled to the old limit of 60 takes 40 more, bought or from the box, and all of it is kept', async () => {
  const save = device(JSON.stringify(houseOf(60)));
  const house = H.currentHouse(save);
  assert.equal(house.key, 'plains/0');
  const old = clone(save.world.towns.plains.houses[0].decor);
  for (let i = 0; i < 20; i++) {
    assert.equal(H.buyThing(save, house, 'torch', i / 20, 0.9), 'ok');
    assert.equal(H.placeThing(save, house, 'cake', i / 20, 0.8), true);
  }
  assert.equal(H.thingsIn(save, house).length, 100);

  const spent = () => [save.emeralds, H.inBox(save, 'cake'), JSON.stringify(save.world)];
  const before = spent();
  assert.equal(H.buyThing(save, house, 'torch', 0.5, 0.9), 'full');
  assert.equal(H.placeThing(save, house, 'cake', 0.5, 0.9), false);
  assert.deepEqual(spent(), before, 'a full house spends nothing');

  assert.equal(H.putThingAway(save, house, 99), true);
  assert.equal(H.placeThing(save, house, 'cake', 0.5, 0.9), true, 'one put away frees one spot');
  assert.equal(H.placeThing(save, house, 'cake', 0.5, 0.9), false, 'and only one');

  assert.equal(persistSave(save), true);
  const want = clone(save.world);
  assert.deepEqual(want.towns.plains.houses[0].decor.slice(0, 60), old, 'the first 60 are as they were');
  assert.deepEqual(clone(loadSave().world), want, 'reopened');
  assert.equal(await decodeSave(await encodeSave(store[KEY])), store[KEY], 'the QR code carries it whole');
  const code = exportSave(loadSave());
  device(null);
  assert.ok(importSave(code));
  assert.deepEqual(clone(loadSave().world), want, 'moved by code');
});

test('an older house with more than the limit keeps all of it', () => {
  const save = device(JSON.stringify(houseOf(130)));
  const house = H.currentHouse(save);
  const before = JSON.stringify(save.world);
  assert.equal(H.thingsIn(save, house).length, 130);
  assert.equal(H.placeThing(save, house, 'cake', 0.5, 0.9), false);
  assert.equal(persistSave(save), true);
  assert.equal(JSON.stringify(loadSave().world), before);
});

test('every thing, look and town has what the screen needs to draw it', () => {
  const art = JSON.parse(readFileSync(new URL('sprites.json', `${THEME_ART}/`), 'utf8'));
  for (const t of H.THINGS) assert.ok(art[t.sprite] && t.cost > 0 && t.size > 0, t.id);
  for (const name of ['room_mystery', 'head_fallback', 'pm_torso', 'pm_arm', 'pm_leg', 'room_window', 'room_door', 'ui_box', 'ui_close']) assert.ok(art[name], name);
  for (const l of [...H.LOOKS, ...H.TOWNS.map((t) => t.look)]) {
    assert.ok(['planks', 'bricks', 'tiles'].includes(l.pattern), l.id);
    for (const k of ['wall', 'wallAlt', 'trim', 'floor', 'floorAlt']) assert.match(l[k], /^#[0-9a-f]{6}$/, `${l.id} ${k}`);
  }
  for (const t of H.TOWNS) for (const d of t.preset) assert.ok(H.thingById(d.item), `${t.id} ${d.item}`);
  assert.ok(SKINS.length > 0);
});

test('a room is always wider than the screen, and a friend is always big enough to grab', () => {
  for (const [w, h] of [[390, 676], [390, 370], [320, 400], [750, 286], [430, 286], [820, 1000], [1090, 716], [1920, 976]]) {
    const { roomW, unit } = H.roomLayout(w, h);
    assert.ok(roomW >= w * 1.2, `${w}x${h} pans`);
    assert.ok(56 * unit >= 44, `${w}x${h} friend is ${56 * unit}px wide`);
    assert.ok(96 * unit <= h * 0.6, `${w}x${h} friend fits`);
  }
});
