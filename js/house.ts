// The houses: what is in the save, and the few ways a player changes it.
//
// The old village had eight towns, and its data still sits in people's saves in
// two shapes: `world.towns.<id>.houses[]`, and the older flat playroom
// (`playmates`, `decor`, `roomTier`). The rules here:
//
//  - Reading never writes. Anything this file does not understand is skipped on
//    screen and left alone in the save. The old migrateWorld() rebuilt and
//    deleted records on load; do not bring that back.
//  - A change writes only the thing that changed. A house nobody has touched yet
//    is worked out on the fly and stored the first time something in it moves.
//  - Nothing is thrown away. Furniture goes back in `decorOwned`, friends go to
//    `friendsAway`, and both come out again.
//
// `friendsAway` and `lastHouse` are new keys. An older copy of the game ignores
// and keeps keys it does not know, so a save can go back and forth.
import type { Look, Save, Thing, Town } from '../types/craftrush.d.ts';
import { COSMETICS, SKINS } from './config.ts';
import { record } from './pwa-safety.ts';
import { THEME } from './theme.ts';

type Rec = Record<string, unknown>;
export type Part = 'skin' | 'hat' | 'cape';

export const TOWNS: Town[] = THEME.house?.towns ?? [];
export const THINGS: Thing[] = THEME.house?.things ?? [];
export const LOOKS: Look[] = THEME.house?.looks ?? [];

// Only adding stops here. A fuller old house still shows everything it has.
export const MAX_THINGS = 60;
export const MAX_FRIENDS = 24;

const PLAYROOM = 'playroom';
const FIRST_TOWN = 'plains';

export interface HouseRef {
  /** 'plains/0', or 'playroom' for the older flat one */
  key: string;
  town: string;
  index: number;
  name: string;
  look: Look;
}
export interface PlacedThing { at: number; item: string; def: Thing | null; x: number; y: number }
export interface Friend { skin: string; hat: string; cape: string }
/** `at` is the place in the stored list, or 'carry' for the one still being carried. */
export interface PlacedFriend extends Friend { at: number | 'carry'; x: number; y: number }
export type Bought = 'ok' | 'poor' | 'full' | 'no';

const text = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const isThing = (value: unknown): value is Rec => record(value) && typeof value.item === 'string';
const isFriend = (value: unknown): value is Rec => record(value) && typeof value.skin === 'string';
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
/** Four places is finer than a pixel and keeps the save small. */
const spot = (n: number) => Number.isFinite(n) ? Math.round(clamp01(n) * 1e4) / 1e4 : 0.5;
const townById = (id: string) => TOWNS.find((t) => t.id === id);
export const thingById = (id: string) => THINGS.find((t) => t.id === id) ?? null;

// ---------- which houses there are ----------

function townRecords(save: Save): Rec {
  return record(save.world) && record(save.world.towns) ? save.world.towns : {};
}

function hasPlayroom(save: Save) {
  // The first saves with a playroom were born with an empty one. Those players get
  // the furnished house instead, unless they had bought it a look. `lastHouse` keeps
  // the playroom on the list after everything in it has been put away.
  return save.lastHouse === PLAYROOM || list(save.playmates).length > 0 || list(save.decor).length > 0
    || LOOKS.some((l) => l.cost && l.id === save.roomTier);
}

function lookOf(id: unknown, town: string): Look {
  const home = (townById(town) ?? TOWNS[0]).look;
  if (id === home.id) return home;
  // a look this version does not know keeps its name in the save and is shown as the town's own
  return LOOKS.find((l) => l.id === id) ?? TOWNS.find((t) => t.look.id === id)?.look ?? home;
}

/** Every house in the save, in every town, known or not. Never empty, never writes. */
export function listHouses(save: Save): HouseRef[] {
  const out: HouseRef[] = [];
  const towns = townRecords(save);
  const ids = [
    ...TOWNS.map((t) => t.id).filter((id) => record(towns[id])),
    ...Object.keys(towns).filter((id) => !townById(id)),
  ];
  for (const town of ids) {
    const rec = towns[town];
    if (!record(rec)) continue;
    const name = townById(town)?.name ?? 'Far Town';
    const stored = list(rec.houses);
    stored.forEach((house, index) => {
      if (!record(house)) return;
      out.push({ key: `${town}/${index}`, town, index, look: lookOf(house.style, town),
        name: stored.length > 1 ? `${name} ${index + 1}` : name });
    });
    // a town they own with no house in it: they had one, so show the one it came with
    if (!stored.length && rec.unlocked === true && townById(town)) {
      out.push({ key: `${town}/0`, town, index: 0, name, look: lookOf(null, town) });
    }
  }
  if (hasPlayroom(save)) {
    out.push({ key: PLAYROOM, town: FIRST_TOWN, index: 0, name: 'My Playroom', look: lookOf(save.roomTier, FIRST_TOWN) });
  }
  if (!out.length) {
    const rec = towns[FIRST_TOWN];
    const index = record(rec) ? list(rec.houses).length : 0;
    out.push({ key: `${FIRST_TOWN}/${index}`, town: FIRST_TOWN, index, name: '', look: lookOf(null, FIRST_TOWN) });
  }
  // most players have one house, and to them it is not "Plains Village"
  if (out.length === 1) out[0].name = 'My House';
  return out;
}

/** The house the old game was last in. A carried friend is waiting there. */
function lastOldHouse(save: Save, houses: HouseRef[]) {
  const key = record(save.world) ? `${text(save.world.town)}/${String(save.world.house)}` : '';
  return houses.find((h) => h.key === key) ?? houses[0];
}

export function currentHouse(save: Save, houses = listHouses(save)): HouseRef {
  return houses.find((h) => h.key === save.lastHouse) ?? lastOldHouse(save, houses);
}

/** Remember which house they went to, in a key of our own: the old pointer stays as it was. */
export function goToHouse(save: Save, ref: HouseRef) {
  save.lastHouse = ref.key;
}

// ---------- reading one house ----------

interface Slot { holder: Rec; people: string; decor: string; style: string }

function slotOf(save: Save, ref: HouseRef): Slot | null {
  if (ref.key === PLAYROOM) return { holder: save, people: 'playmates', decor: 'decor', style: 'roomTier' };
  const town = townRecords(save)[ref.town];
  const house = record(town) ? list(town.houses)[ref.index] : null;
  return record(house) ? { holder: house, people: 'people', decor: 'decor', style: 'style' } : null;
}

const presetOf = (town: string) => (townById(town) ?? TOWNS[0]).preset;

function where(item: Rec, i: number) {
  // no position stored: spread them along the floor so none hides behind another
  const x = typeof item.x === 'number' ? item.x : 0.12 + (i * 0.19) % 0.76;
  const y = typeof item.y === 'number' ? item.y : 0.86;
  return { x: clamp01(x), y: clamp01(y) };
}

export function thingsIn(save: Save, ref: HouseRef): PlacedThing[] {
  const slot = slotOf(save, ref);
  const stored: unknown[] = slot ? list(slot.holder[slot.decor]) : presetOf(ref.town);
  return stored.flatMap((raw, at) => isThing(raw)
    ? [{ at, item: raw.item as string, def: thingById(raw.item as string), ...where(raw, at) }] : []);
}

function friendOf(raw: Rec): Friend {
  const wears = record(raw.cosmetics) ? raw.cosmetics : {};
  return { skin: text(raw.skin), hat: text(wears.hat, 'none'), cape: text(wears.cape, 'none') };
}

export function friendsIn(save: Save, ref: HouseRef): PlacedFriend[] {
  const slot = slotOf(save, ref);
  const out: PlacedFriend[] = (slot ? list(slot.holder[slot.people]) : []).flatMap((raw, at) => isFriend(raw)
    ? [{ at, ...friendOf(raw), ...where(raw, at) }] : []);
  const carried = record(save.world) ? save.world.carry : null;
  if (isFriend(carried) && lastOldHouse(save, listHouses(save)).key === ref.key) {
    out.push({ at: 'carry', ...friendOf(carried), x: 0.24, y: 0.9 });
  }
  return out;
}

/** Friends who were put away, in the order they left. */
export function friendsAway(save: Save): (Friend & { at: number })[] {
  return list(save.friendsAway).flatMap((raw, at) => isFriend(raw) ? [{ at, ...friendOf(raw) }] : []);
}

/** How many of a thing are in the box. */
export function inBox(save: Save, item: string) {
  const n = record(save.decorOwned) ? save.decorOwned[item] : 0;
  return typeof n === 'number' && n >= 1 ? Math.floor(n) : 0;
}

/** Things in the box that this version has no drawing for. */
export function strangeThings(save: Save) {
  return Object.keys(record(save.decorOwned) ? save.decorOwned : {})
    .filter((id) => !thingById(id) && inBox(save, id) > 0);
}

/** The looks a house can wear: its town's own, which is free there, then the ones for sale. */
export function looksFor(save: Save, ref: HouseRef) {
  const home = (townById(ref.town) ?? TOWNS[0]).look;
  return [home, ...LOOKS].map((look) => ({
    look,
    cost: look.cost ?? 0,
    owned: !look.cost || list(save.roomTiersOwned).includes(look.id),
    on: look.id === ref.look.id,
  }));
}

/** Old villagers are counted so the house can say hello. Nothing is paid out for them. */
export function villagersWaiting(save: Save) {
  const count = (crew: unknown) => Object.values(record(crew) ? crew : {})
    .reduce<number>((sum, n) => sum + (typeof n === 'number' && n > 0 ? n : 0), 0);
  let total = count(record(save.home) ? save.home.villagers : null);
  for (const town of Object.values(townRecords(save))) if (record(town)) total += count(town.villagers);
  return total;
}

// ---------- changing one house ----------
//
// Everything is read back through `save` after it is set. The save is a reactive
// proxy in the app, and only the copy read back from it tells the screen.

/** The stored house, putting the free one into the save if it is not there yet. */
function openSlot(save: Save, ref: HouseRef): Slot {
  if (ref.key === PLAYROOM) goToHouse(save, ref);
  const there = slotOf(save, ref);
  if (there) return there;
  if (!record(save.world)) save.world = { town: ref.town, house: ref.index, carry: null, towns: {} };
  const world = save.world as Rec;
  if (!record(world.towns)) world.towns = {};
  const towns = world.towns as Rec;
  if (!record(towns[ref.town])) towns[ref.town] = { unlocked: true, villagers: {}, houses: [] };
  const town = towns[ref.town] as Rec;
  if (!Array.isArray(town.houses)) town.houses = [];
  (town.houses as unknown[]).push({ style: ref.look.id, decor: presetOf(ref.town).map((d) => ({ ...d })), people: [] });
  return slotOf(save, ref)!;
}

function openList(save: Save, ref: HouseRef, which: 'people' | 'decor'): unknown[] {
  const slot = openSlot(save, ref);
  const key = slot[which];
  if (!Array.isArray(slot.holder[key])) slot.holder[key] = [];
  return slot.holder[key] as unknown[];
}

/** Where a friend is stored. The carried one moves in here, the first time they are touched. */
function openFriend(save: Save, ref: HouseRef, at: PlacedFriend['at']): { people: unknown[]; at: number } {
  const people = openList(save, ref, 'people');
  if (at !== 'carry') return { people, at };
  const world = save.world as Rec;
  people.push(world.carry);
  world.carry = null;
  return { people, at: people.length - 1 };
}

export function moveThing(save: Save, ref: HouseRef, at: number, x: number, y: number) {
  const thing = openList(save, ref, 'decor')[at];
  if (isThing(thing)) { thing.x = spot(x); thing.y = spot(y); }
}

export function moveFriend(save: Save, ref: HouseRef, at: PlacedFriend['at'], x: number, y: number) {
  const home = openFriend(save, ref, at);
  const friend = home.people[home.at];
  if (isFriend(friend)) { friend.x = spot(x); friend.y = spot(y); }
  return home.at;
}

/** Back in the box. It leaves the room only once the box is sure to have it. */
export function putThingAway(save: Save, ref: HouseRef, at: number) {
  const things = openList(save, ref, 'decor');
  const thing = things[at];
  if (!isThing(thing)) return false;
  const item = thing.item as string;
  if (!record(save.decorOwned)) save.decorOwned = {};
  const before = inBox(save, item);
  const stored = save.decorOwned[item];
  save.decorOwned[item] = (typeof stored === 'number' ? stored : 0) + 1;
  if (!(inBox(save, item) > before)) return false;
  things.splice(at, 1);
  return true;
}

export const houseFull = (save: Save, ref: HouseRef, which: 'things' | 'friends') => which === 'things'
  ? thingsIn(save, ref).length >= MAX_THINGS : friendsIn(save, ref).length >= MAX_FRIENDS;

/** Put out something they already have. Costs nothing. */
export function placeThing(save: Save, ref: HouseRef, item: string, x: number, y: number) {
  if (inBox(save, item) < 1 || houseFull(save, ref, 'things')) return false;
  openList(save, ref, 'decor').push({ item, x: spot(x), y: spot(y) });
  save.decorOwned[item] -= 1;
  return true;
}

export function buyThing(save: Save, ref: HouseRef, item: string, x: number, y: number): Bought {
  const def = thingById(item);
  if (!def) return 'no';
  if (houseFull(save, ref, 'things')) return 'full';
  if (save.emeralds < def.cost) return 'poor';
  openList(save, ref, 'decor').push({ item, x: spot(x), y: spot(y) });
  save.emeralds -= def.cost;
  return 'ok';
}

const ownsSkin = (save: Save, id: string) => SKINS.some((s) => s.id === id) && save.unlocked.includes(id);

/** A new friend in a skin they own. */
export function addFriend(save: Save, ref: HouseRef, skin: string, x: number, y: number) {
  if (!ownsSkin(save, skin) || houseFull(save, ref, 'friends')) return false;
  openList(save, ref, 'people').push({ skin, cosmetics: { cape: 'none', hat: 'none' }, x: spot(x), y: spot(y) });
  return true;
}

/** A friend goes to rest, dressed as they are, and can come out in any house. */
export function putFriendAway(save: Save, ref: HouseRef, at: PlacedFriend['at']) {
  if (save.friendsAway === undefined) save.friendsAway = [];
  if (!Array.isArray(save.friendsAway)) return false;
  const home = openFriend(save, ref, at);
  const friend = home.people[home.at];
  if (!isFriend(friend)) return false;
  save.friendsAway.push(friend);
  home.people.splice(home.at, 1);
  return true;
}

export function bringFriendBack(save: Save, ref: HouseRef, at: number, x: number, y: number) {
  const away = list(save.friendsAway);
  const friend = away[at];
  if (!isFriend(friend) || houseFull(save, ref, 'friends')) return false;
  friend.x = spot(x); friend.y = spot(y);
  openList(save, ref, 'people').push(friend);
  away.splice(at, 1);
  return true;
}

/** What a friend can wear, from what the player owns. */
export function wardrobe(save: Save, part: Part) {
  if (part === 'skin') return SKINS.filter((s) => save.unlocked.includes(s.id)).map(({ id, name }) => ({ id, name }));
  return COSMETICS[part].filter((c) => c.id === 'none' || save.cosmeticsOwned.includes(c.id)).map(({ id, name }) => ({ id, name }));
}

/** Returns where the friend is now, since a carried one moves in when dressed. */
export function dressFriend(save: Save, ref: HouseRef, at: PlacedFriend['at'], part: Part, id: string): PlacedFriend['at'] {
  if (!wardrobe(save, part).some((w) => w.id === id)) return at;
  const home = openFriend(save, ref, at);
  const friend = home.people[home.at];
  if (!isFriend(friend)) return home.at;
  if (part === 'skin') friend.skin = id;
  else {
    if (!record(friend.cosmetics)) friend.cosmetics = {};
    (friend.cosmetics as Rec)[part] = id;
  }
  return home.at;
}

/** Change the room's look, buying it first if `pay` says so. */
export function setLook(save: Save, ref: HouseRef, id: string, pay = false): Bought {
  const choice = looksFor(save, ref).find((l) => l.look.id === id);
  if (!choice) return 'no';
  if (!choice.owned) {
    if (!pay) return 'no';
    if (save.emeralds < choice.cost) return 'poor';
    save.roomTiersOwned.push(id);
    save.emeralds -= choice.cost;
  }
  const slot = openSlot(save, ref);
  slot.holder[slot.style] = id;
  return 'ok';
}

// ---------- fitting a room on a screen ----------

/**
 * How wide the room is and how big things in it are, for a given view. The room
 * is always wider than the view, so there is always something to pan to, and
 * `unit` never gets so small that a friend is hard to grab.
 */
export function roomLayout(viewW: number, viewH: number) {
  const roomW = Math.round(Math.max(viewW * 1.25, Math.min(viewH * 1.9, viewW * 2.4)));
  const unit = Math.max(0.86, Math.min(2, viewH / 360, viewW / 280));
  return { roomW, unit };
}
