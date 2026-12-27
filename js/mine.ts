import type { Save, Thing } from '../types/craftrush.d.ts';
import { record } from './pwa-safety.ts';

export const PICKS = [
  { id: 'wood', name: 'Wood', cost: 0 },
  { id: 'stone', name: 'Stone', cost: 30 },
  { id: 'iron', name: 'Iron', cost: 140 },
  { id: 'gold', name: 'Gold', cost: 340 },
  { id: 'diamond', name: 'Diamond', cost: 620 },
  { id: 'netherite', name: 'Starsteel', cost: 1000 },
];

// These go in the same box as furniture, but never on the emerald shelf.
export const FINDS: Thing[] = [
  { id: 'mine_bloom', name: 'Cave bloom', sprite: 'flowers', cost: 250, size: 22 },
  { id: 'mine_cap', name: 'Giant cap', sprite: 'street_toadstool', cost: 700, size: 42 },
];

const ores = [
  { id: 'coal', name: 'Coal', value: 2 },
  { id: 'copper', name: 'Copper', value: 4 },
  { id: 'iron', name: 'Iron', value: 7 },
];
// The old shaft stored ore counts, including veins not in the new seam.
const prices = { coal: 2, copper: 4, iron: 7, lapis: 12, gold: 20, redstone: 26, diamond: 60, emeraldore: 90, obsidian: 40 };
type Mine = Save['mine'];
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0;
export const depth = (m: Mine) => count(m.depth);
export const coins = (m: Mine) => count(m.mineCoins);
export const tier = (m: Mine) => Math.max(0, PICKS.findIndex((p) => p.id === m.pickaxe));

export function bag(m: Mine) {
  const inv = m.inv;
  if (!record(inv)) return 0;
  return Object.entries(prices).reduce((sum, [id, value]) => sum + count(inv[id]) * value, 0);
}

// Three faces of one seam. Depth fixes the choices even across a reload.
// Each pick brings out one extra piece. Every tenth layer is a triple vein.
export function seam(m: Mine) {
  const d = depth(m), seed = Math.imul(d + 1, 2654435761);
  const amount = (tier(m) + 1) * (d % 10 === 9 ? 3 : 1);
  return [0, 1, 2].map((i) => {
    const roll = (seed >>> (i * 8)) % 10;
    const ore = ores[roll < 5 ? 0 : roll < 8 ? 1 : 2];
    return { ...ore, amount, worth: amount * ore.value };
  });
}

export function dig(m: Mine, at: number) {
  const ore = seam(m)[at];
  if (!ore || (m.depth !== undefined && depth(m) !== m.depth) || !Number.isSafeInteger(depth(m) + 1)) return false;
  const inv = record(m.inv) ? m.inv : {};
  const old = inv[ore.id] ?? 0;
  if (count(old) !== old || !Number.isSafeInteger(bag(m) + ore.worth + coins(m))) return false;
  m.inv = { ...inv, [ore.id]: old + ore.amount };
  m.depth = depth(m) + 1;
  return true;
}

export function sell(m: Mine) {
  const value = bag(m);
  if (!value || !record(m.inv) || !Number.isSafeInteger(coins(m) + value)) return false;
  if (m.mineCoins !== undefined && m.mineCoins !== coins(m)) return false;
  for (const id of Object.keys(prices)) if (count(m.inv[id])) delete m.inv[id];
  m.mineCoins = coins(m) + value;
  return true;
}

export function spend(save: Save, id: string) {
  const m = save.mine, next = PICKS[tier(m) + 1];
  const find = FINDS.find((f) => f.id === id);
  if (find) {
    const n = save.decorOwned[id] ?? 0;
    if (coins(m) < find.cost || count(n) !== n || !Number.isSafeInteger(n + 1)) return false;
    save.decorOwned[id] = n + 1;
    m.mineCoins = coins(m) - find.cost;
  } else {
    if (!next || next.id !== id || coins(m) < next.cost) return false;
    if (m.pickaxe && !PICKS.some((p) => p.id === m.pickaxe)) return false;
    m.pickaxe = next.id;
    m.mineCoins = coins(m) - next.cost;
  }
  return true;
}
