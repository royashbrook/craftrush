import type { Save, Thing } from '../types/craftrush.d.ts';
import { record } from './pwa-safety.ts';

export const PICKS = [
  { id: 'wood', name: 'Wood', cost: 0 },
  { id: 'stone', name: 'Stone', cost: 1 },
  { id: 'iron', name: 'Iron', cost: 4 },
  { id: 'gold', name: 'Gold', cost: 11 },
  { id: 'diamond', name: 'Diamond', cost: 20 },
  { id: 'netherite', name: 'Starsteel', cost: 33 },
];

// These go in the same box as furniture, but never on the emerald shelf.
export const FINDS: Thing[] = [
  { id: 'mine_bloom', name: 'Cave bloom', sprite: 'flowers', cost: 8, size: 22 },
  { id: 'mine_cap', name: 'Giant cap', sprite: 'street_toadstool', cost: 23, size: 42 },
];

const ores = [
  { id: 'coal', name: 'Coal', value: 1 },
  { id: 'copper', name: 'Copper', value: 2 },
  { id: 'iron', name: 'Iron', value: 3 },
];
// The old shaft stored ore counts, including veins not in the new seam.
const prices = { coal: 2, copper: 4, iron: 7, lapis: 12, gold: 20, redstone: 26, diamond: 60, emeraldore: 90, obsidian: 40 };
type Mine = Save['mine'];
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0;
export const depth = (m: Mine) => count(m.depth);
export const ORE_PER_EMERALD = 30;
export const tier = (m: Mine) => Math.max(0, PICKS.findIndex((p) => p.id === m.pickaxe));

export function bag(m: Mine) {
  const inv = m.inv;
  // No writes on open. Only a sale consumes the legacy balances.
  let total = count(m.mineCoins) + count(m.orePoints);
  if (record(inv)) {
    for (const [id, price] of Object.entries(prices)) total += count(inv[id]) * price;
  }
  return total;
}

// Three faces of one seam. Depth fixes the choices even across a reload.
// Every tenth layer triples the rock. Picks add a flat bonus every two metres.
export function seam(m: Mine) {
  const d = depth(m), seed = Math.imul(d + 1, 2654435761);
  const bonus = d % 2 ? tier(m) : 0;
  return [0, 1, 2].map((i) => {
    const roll = (seed >>> (i * 8)) % 10;
    const ore = ores[roll < 5 ? 0 : roll < 8 ? 1 : 2];
    return { ...ore, worth: ore.value * (d % 10 === 9 ? 3 : 1) + bonus };
  });
}

export function dig(m: Mine, at: number) {
  const ore = seam(m)[at];
  if (!ore || (m.depth !== undefined && depth(m) !== m.depth) || !Number.isSafeInteger(depth(m) + 1)) return false;
  if (m.orePoints !== undefined && count(m.orePoints) !== m.orePoints) return false;
  if (!Number.isSafeInteger(bag(m) + ore.worth)) return false;
  m.orePoints = count(m.orePoints) + ore.worth;
  m.depth = depth(m) + 1;
  return true;
}

export function sell(save: Save) {
  const m = save.mine;
  const value = bag(m);
  const payout = Math.floor(value / ORE_PER_EMERALD);
  if (!payout || !Number.isSafeInteger(value) || count(save.emeralds) !== save.emeralds
    || !Number.isSafeInteger(save.emeralds + payout)) return false;
  if (m.mineCoins !== undefined && m.mineCoins !== count(m.mineCoins)) return false;
  if (m.orePoints !== undefined && count(m.orePoints) !== m.orePoints) return false;
  if (record(m.inv)) {
    for (const id of Object.keys(prices)) if (count(m.inv[id])) delete m.inv[id];
  }
  delete m.mineCoins;
  m.orePoints = value % ORE_PER_EMERALD;
  save.emeralds += payout;
  return true;
}

export function spend(save: Save, id: string) {
  if (count(save.emeralds) !== save.emeralds) return false;
  const m = save.mine, next = PICKS[tier(m) + 1];
  const find = FINDS.find((f) => f.id === id);
  if (find) {
    const n = save.decorOwned[id] ?? 0;
    if (save.emeralds < find.cost || count(n) !== n || !Number.isSafeInteger(n + 1)) return false;
    save.decorOwned[id] = n + 1;
    save.emeralds -= find.cost;
  } else {
    if (!next || next.id !== id || save.emeralds < next.cost) return false;
    if (m.pickaxe && !PICKS.some((p) => p.id === m.pickaxe)) return false;
    m.pickaxe = next.id;
    save.emeralds -= next.cost;
  }
  return true;
}
