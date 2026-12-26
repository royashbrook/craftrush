// Saves as they really sit on people's devices, back to the first playroom.
//
// Each one is the exact text in storage. `first` is where the first thing in the
// house that opens is kept, so a test can make the same single change by hand
// and compare everything else byte for byte.
import { readFileSync } from 'node:fs';

const friend = (skin, x, y, hat = 'none', cape = 'none') => ({ skin, cosmetics: { cape, hat }, x, y });
const thing = (item, x, y) => ({ item, x, y });
const base = {
  emeralds: 340, level: 12, bestLevel: 12, mode: 'shooter', skin: 'alex',
  unlocked: ['steve', 'alex', 'knight', 'ninja'], sound: true, bestCrowd: 210, tutorialSeen: true,
  camera: 'far', speed: 'normal',
  cosmetics: { cape: 'cape_red', hat: 'none', trail: 'none', pet: 'none' },
  cosmeticsOwned: ['none', 'cape_red', 'cape_ocean', 'hat_party', 'hat_crown'],
  campaign: { done: ['mine_obsidian'] },
};
const mine = { depth: 88, energy: 4, energyTs: 1785000000000, pickaxe: 'diamond', dug: ['1,2', '3,9'], inv: { gold: 7 }, mx: 4, my: 88 };
const home = { lastCollect: 1785000000000 };

const TOWNS = ['plains', 'cherry', 'desert', 'snowy', 'savanna', 'mushroom', 'end', 'nether'];
const LOOKS = ['oak', 'stone', 'quartz', 'cabin'];
const ITEMS = ['bed', 'room_rug', 'room_lamp', 'crafting_table', 'potted_plant', 'chest', 'cake', 'torch', 'painting', 'room_shelf'];
const fullHouse = (town, h) => ({
  style: h === 0 ? town : LOOKS[h],
  decor: ITEMS.map((item, i) => thing(item, 0.06 + i * 0.097, item === 'painting' || item === 'room_shelf' ? 0.42 : 0.72 + ((i * 7 + h) % 5) * 0.06)),
  people: [friend('steve', 0.22, 0.88, 'hat_crown'), friend('ninja', 0.47, 0.94, 'none', 'cape_ocean'), friend('knight', 0.71, 0.9, 'hat_party', 'cape_red')],
});
const crew = (n) => ({ farmer: n, miner: 1, fisher: 0, trader: 2, librarian: 1 });

const playroom = {
  ...base,
  playmates: [friend('alex', 0.31, 0.84, 'hat_party'), friend('steve', 0.62, 0.9)],
  decor: [thing('bed', 0.2, 0.9), thing('crafting_table', 0.44, 0.82), thing('cake', 0.8, 0.95)],
  roomTier: 'oak', roomTiersOwned: ['yard', 'oak'],
  home: { villagers: crew(3), lastCollect: 1784000000000 },
};

const oneTown = {
  ...base, home, mine, roomTiersOwned: ['cabin', 'quartz'], decorOwned: { cake: 2, bed: 0 },
  world: {
    towns: {
      plains: { unlocked: true, houses: [fullHouse('plains', 0), { style: 'quartz', decor: [thing('chest', 0.3, 0.9), thing('bed', 0.55, 0.8)], people: [friend('alex', 0.42, 0.9)] }, { style: 'plains', decor: [], people: [] }], villagers: crew(4) },
      cherry: { unlocked: false, houses: [], villagers: crew(0) },
    },
    _villagersMoved: true, town: 'plains', house: 1, carry: null,
  },
};

const allTowns = {
  ...base, emeralds: 5230, home, mine, roomTiersOwned: ['cabin', 'oak', 'stone', 'quartz'],
  decorOwned: { chest: 3, torch: 1, room_lamp: 0 },
  world: {
    towns: Object.fromEntries(TOWNS.map((t) => [t, { unlocked: true, houses: [0, 1, 2, 3].map((h) => fullHouse(t, h)), villagers: crew(8) }])),
    _villagersMoved: true, town: 'end', house: 0, carry: null,
  },
};

const carried = structuredClone(oneTown);
carried.world.carry = { ...friend('knight', 0.5, 0.8, 'hat_crown', 'cape_ocean'), nickname: 'Bo' };

const strange = {
  ...base, futureKey: { keep: ['me', 1.5, null] },
  roomTiersOwned: ['cabin', 'castle'], decorOwned: { moon_couch: 2, chest: 1.5, constructor: 1 }, home, mine: { ...mine, pickaxe: 'laser' },
  world: {
    town: 'atlantis', house: 9, weather: 'rain',
    carry: { skin: 'dragon_rider' },
    towns: {
      plains: { unlocked: true, sign: 'keep out', houses: [{
        style: 'castle', name: 'home', decor: [
          { item: 'moon_couch', x: 0.3, y: 0.9, spin: 3 }, { item: 'bed' }, { item: 'cake', x: -4, y: 77 }, { item: 'torch', x: 'left', y: null }],
        people: [{ skin: 'dragon_rider', cosmetics: { hat: 'hat_laser', cape: 'cape_red', glasses: 'cool' }, x: 0.5, y: 0.9 }, { skin: 'zombie' }, { skin: 'steve', cosmetics: {}, x: 9, y: -2 }],
      }], villagers: { farmer: 2, wizard: 5 } },
      atlantis: { unlocked: true, houses: [{ style: 'coral', decor: [thing('bubble', 0.4, 0.9)], people: [friend('alex', 0.6, 0.9)] }] },
      desert: { unlocked: true },
      snowy: { unlocked: false, houses: [{ style: 'snowy', decor: [thing('bed', 0.5, 0.9)], people: [] }] },
    },
  },
};

/** Saves the game opens. */
export const OPENS = {
  'one flat playroom': { save: playroom, houses: 1, first: (s) => s.decor[0] },
  'a flat playroom nobody used': {
    save: { ...base, playmates: [], decor: [], roomTier: 'yard', roomTiersOwned: ['yard'], home: { villagers: crew(0), lastCollect: 0 } },
    houses: 1, first: null,
  },
  'one full town': { save: oneTown, houses: 3, first: (s) => s.world.towns.plains.houses[1].decor[0] },
  'all eight towns, every house full': { save: allTowns, houses: 32, first: (s) => s.world.towns.end.houses[0].decor[0] },
  'a friend being carried': { save: carried, houses: 3, first: (s) => s.world.towns.plains.houses[1].decor[0] },
  'a flat playroom and a town': {
    save: { ...oneTown, playmates: playroom.playmates, decor: playroom.decor, roomTier: 'stone' },
    houses: 4, first: (s) => s.world.towns.plains.houses[1].decor[0],
  },
  'things from another version, gaps and odd numbers': {
    save: strange, houses: 4, first: (s) => s.world.towns.plains.houses[0].decor[0],
  },
  'a world with nothing in it': { save: { ...base, world: { towns: {}, town: 'plains', house: 0, carry: null } }, houses: 1, first: null },
};

// Made by running the old versions themselves and playing them, not written by
// hand. The text is exactly what each one left in storage.
const real = (file, houses, first) => {
  const raw = readFileSync(new URL(`real-old-saves/${file}.json`, import.meta.url), 'utf8');
  return { raw, save: JSON.parse(raw), houses, first };
};
Object.assign(OPENS, {
  'real, the first home screen': real('home-played', 1, null),
  'real, the first furniture': real('furniture-played', 1, (s) => s.decor[0]),
  'real, the first town, opened once': real('towns-untouched', 1, (s) => s.world.towns.plains.houses[0].decor[0]),
  'real, several towns': real('towns-played', 7, (s) => s.world.towns.end.houses[0].decor[0]),
  'real, a friend being carried': real('bin-carrying', 7, (s) => s.world.towns.nether.houses[0].decor[0]),
  'real, the last village version': real('v172-played', 10, (s) => s.world.towns.plains.houses[1].decor[0]),
});

const broken = structuredClone(oneTown);
delete broken.world.towns.plains.houses[1].style;
const holed = structuredClone(oneTown);
holed.world.towns.plains.houses[0].decor[2] = null;

/** Text the game has always refused to load. It must be left exactly as it is. */
export const REFUSED = {
  'a house with no style at all': JSON.stringify(broken),
  'a hole in a list of furniture': JSON.stringify(holed),
  'a file cut off half way': JSON.stringify(allTowns).slice(0, 4000),
};

/** Everything the old village kept, in either shape. */
export const VILLAGE_KEYS = ['home', 'mine', 'world', 'decorOwned', 'roomTiersOwned', 'playmates', 'decor', 'roomTier', 'futureKey'];
