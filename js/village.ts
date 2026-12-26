// The village street: which houses and villagers stand on it, and buying one more house.
//
// The same rules as js/house.ts, which reads the houses themselves:
//
//  - Looking never writes. Who is out on the street is worked out from the counts
//    an old save holds, and those counts are never changed.
//  - Villagers earn nothing. `home.lastCollect` is not even read here.
//  - Buying is the only write: the new house, the emeralds for it, and where they
//    live if that would have changed.
import type { FolkDef, Look, Outside, Palette, Save, StreetLook } from '../types/craftrush.d.ts';
import { TOWNS, currentHouse, goToHouse, listHouses, openSlot, type Bought, type HouseRef } from './house.ts';
import { record } from './pwa-safety.ts';
import { THEME } from './theme.ts';

/**
 * What the next house in a town costs, by how many stand there now. The first one
 * came free, and the list ends where the town is full: four, as it always was.
 * docs/BALANCE.md has the sums.
 */
export const HOUSE_PRICES = [0, 500, 900, 1600];
/** More than this in one town is a crowd nobody can tap. The sign says how many live there. */
export const FOLK_SHOWN = 8;

export const FOLK: FolkDef[] = THEME.house?.folk ?? [];
export const STREET: StreetLook | undefined = THEME.house?.street;
/** The one who says hello on a street with no villagers. */
const NEIGHBOUR = 'neighbour';

export interface Folk { def: FolkDef; look: number }
export interface StreetTown {
  id: string;
  name: string;
  look: Look;
  outside: Outside;
  houses: HouseRef[];
  /** the next house here, or null when the town is full */
  price: number | null;
  /** everyone the save says lives here, drawn or not */
  people: number;
  folk: Folk[];
}

const homeOf = (id: string) => TOWNS.find((t) => t.id === id);

/** How many of each kind live in one stored crew. Halves and nonsense are nobody. */
function crewOf(stored: unknown): [string, number][] {
  return Object.entries(record(stored) ? stored : {}).flatMap(([kind, n]): [string, number][] =>
    typeof n === 'number' && n >= 1 ? [[kind, Math.floor(n)]] : []);
}

/** One of every kind first, then round again, so nobody's favourite is the one left out. */
function outAndAbout(crew: [string, number][]): Folk[] {
  const out: Folk[] = [];
  const stranger = FOLK.find((f) => f.id === NEIGHBOUR);
  for (let round = 0; out.length < FOLK_SHOWN && crew.some(([, n]) => n > round); round++) {
    for (const [kind, n] of crew) {
      const def = FOLK.find((f) => f.id === kind) ?? stranger;
      if (def && n > round && out.length < FOLK_SHOWN) {
        const same = out.filter((f) => f.def === def).length;
        out.push({ def, look: same % def.looks.length });
      }
    }
  }
  return out;
}

/** The whole street, town by town, in the order the house arrows use. Never empty, never writes. */
export function streetOf(save: Save): StreetTown[] {
  const stored = record(save.world) && record(save.world.towns) ? save.world.towns : {};
  const recordOf = (id: string) => Object.hasOwn(stored, id) && record(stored[id]) ? stored[id] : {};
  const houses = listHouses(save);
  const known = TOWNS.map((t) => t.id);
  const ids = [...known, ...Object.keys(stored).filter((id) => !known.includes(id))]
    .filter((id) => houses.some((h) => h.town === id) || crewOf(recordOf(id).villagers).length > 0);
  // before there were towns there was one village, and it became the first town's
  const settlers = crewOf(record(save.home) ? save.home.villagers : null);

  const towns = ids.map((id, i): StreetTown => {
    // the old playroom came before any town, so it stands first and a new house goes on the end
    const here = [...houses.filter((h) => h.key === 'playroom' && h.town === id), ...houses.filter((h) => h.key !== 'playroom' && h.town === id)];
    const { name, look, outside } = homeOf(id) ?? { ...TOWNS[0], name: 'Far Town' };
    const crew = [...crewOf(recordOf(id).villagers), ...(i === 0 ? settlers : [])];
    const forSale = !!homeOf(id) && here.length > 0 && recordOf(id).unlocked !== false;
    return {
      id, name, look, outside, houses: here,
      price: forSale ? HOUSE_PRICES[here.length] ?? null : null,
      people: crew.reduce((sum, [, n]) => sum + n, 0), folk: outAndAbout(crew),
    };
  });
  if (!towns.some((t) => t.people)) towns[0].folk = outAndAbout([[NEIGHBOUR, 1]]);
  return towns;
}

/**
 * One more house at the end of a town's row, furnished. Stored exactly as the old
 * village stored a bought house, so every version that knows houses can open it.
 */
export function buyHouse(save: Save, townId: string): Bought {
  const town = streetOf(save).find((t) => t.id === townId);
  const home = homeOf(townId);
  if (!town || !home || town.price === null) return 'no';
  if (save.emeralds < town.price) return 'poor';
  const lives = currentHouse(save);
  // The free house is only worked out until something in it changes. It has to be
  // stored first, or the new one would take its place.
  const rows = town.houses.filter((h) => h.key !== 'playroom');
  for (const ref of rows) openSlot(save, ref);
  const index = rows.reduce((next, h) => Math.max(next, h.index + 1), 0);
  openSlot(save, { key: `${townId}/${index}`, town: townId, index, name: home.name, look: home.look });
  save.emeralds -= town.price;
  // home is the first house on the list until the save says which, and the new one can come before it
  if (currentHouse(save).key !== lives.key) goToHouse(save, lives);
  return 'ok';
}

/** Every recoloured drawing the street asks for, so the atlas holds them all. */
export const VILLAGE_ART: { id: string; palette: Palette | null }[] = [
  ...FOLK.flatMap((f) => f.looks.map((palette) => ({ id: f.sprite, palette }))),
  ...TOWNS.map((t) => ({ id: t.outside.tree.sprite, palette: t.outside.tree.palette ?? null })),
];

// ---------- fitting the street on a screen ----------
//
// Everything on the street is measured in drawn pixels. `px` is how big one is.

/** A house and its garden, and the bit of green at either end of a town. */
export const LOT = 66, VERGE = 30;

export interface StreetSize {
  px: number;
  /** the height of the street, the grass the houses stand on, and where the road begins */
  high: number; ground: number; road: number;
}

/** A house is always a big thing to tap, and there is always a bit of the next one to see. */
export function streetSize(viewW: number, viewH: number): StreetSize {
  // in sixths, so that a tile is a whole number of screen pixels wide and no seam shows
  const px = Math.floor(Math.max(2, Math.min(7, viewH / 112, viewW / 92)) * 6) / 6;
  const high = Math.ceil(viewH / px);
  const front = Math.max(38, Math.min(66, Math.round(high * 0.3)));
  return { px, high, ground: high - front, road: high - front + 14 };
}

/** Where everything stands, from the left end, and how much green fills up a short street. */
export function streetPlan(towns: StreetTown[], viewW: number, px: number) {
  const width = (t: StreetTown) => VERGE + LOT * (t.houses.length + (t.price === null ? 0 : 1));
  const need = towns.reduce((sum, t) => sum + width(t), VERGE);
  const side = Math.ceil(Math.max(0, viewW / px - need) / 12) * 6;
  const first = VERGE + side, last = VERGE + side;
  let left = 0;
  const rows = towns.map((t, i) => {
    const verge = i === 0 ? first : VERGE;
    const row = { left, verge, wide: width(t) - VERGE + verge + (i === towns.length - 1 ? last : 0) };
    left += row.wide;
    return row;
  });
  return { rows, last, wide: left };
}

/** The board on a plot stands to the left of its middle, so that a phone shows its plus beside the house next door. */
export const BOARD = 26, BOARD_HALF = 21;

/**
 * Where the street opens, in drawn pixels: home in the middle. With a plot next door, as much further along
 * as shows more of its board, while all of the house stays in sight.
 */
export function streetStart(towns: StreetTown[], plan: ReturnType<typeof streetPlan>, key: string, view: number) {
  const t = towns.findIndex((town) => town.houses.some((h) => h.key === key));
  if (t < 0) return 0;
  const n = towns[t].houses.findIndex((h) => h.key === key);
  const lot = plan.rows[t].left + plan.rows[t].verge + LOT * n, middle = lot + (LOT - view) / 2;
  if (towns[t].price === null || n < towns[t].houses.length - 1) return middle;
  const whole = lot + 2, board = lot + LOT + BOARD + BOARD_HALF + 2 - view;
  return Math.max(middle, Math.min(whole, board));
}

/** A villager's own bit of pavement: along the town's houses, spread out, never past its ends. */
export function beat(i: number, of: number, town: StreetTown, verge: number, wide: number) {
  const from = town.houses.length ? verge - 6 : 12;
  const to = town.houses.length ? verge + LOT * town.houses.length - 6 : wide - 12;
  const x = from + (to - from) * (i + 0.5) / of;
  return { x, lo: Math.max(from, x - 40), hi: Math.min(to, x + 40), row: (i * 2) % 3 };
}

/** Where to stroll to next: a few steps either way, `at` being 0 to 1. */
export function nextStop(x: number, lo: number, hi: number, at: number) {
  const to = lo + (hi - lo) * at;
  // too short to be worth a walk: go to the far side instead
  return Math.abs(to - x) >= 8 ? to : x - lo > hi - x ? lo : hi;
}
