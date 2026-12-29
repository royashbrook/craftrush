import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportSave, importSave, loadSave, persistSave } from '../js/config.ts';
import { bag, depth, dig, FINDS, PICKS, seam, sell, spend, tier } from '../js/mine.ts';
import { buyThing, currentHouse, placeThing, putThingAway, thingsIn } from '../js/house.ts';

test('old ore and coins sell once and travel with the rest of the village', () => {
  const old = JSON.parse(readFileSync(new URL('fixtures/real-old-saves/towns-played.json', import.meta.url)));
  Object.assign(old.mine, { dug: ['7,8'], mx: 4, my: 9, mineCoins: 39, inv: { gold: 4, diamond: 5, unknown: 8 } });
  let raw = JSON.stringify(old);
  globalThis.localStorage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  const s = loadSave(), before = JSON.stringify(s);
  assert.equal(depth(s.mine), 14);
  assert.equal(PICKS[tier(s.mine)].id, 'iron');
  assert.equal(bag(s.mine), 419);
  assert.equal(JSON.stringify(s), before);
  assert.ok(sell(s));
  assert.equal(s.emeralds, old.emeralds + 419);
  assert.equal(sell(s), false);
  assert.equal(spend(s, 'diamond'), false);
  assert.ok(spend(s, 'gold'));
  assert.equal(spend(s, 'gold'), false);
  assert.equal(bag(s.mine), 0);
  assert.ok(persistSave(s));
  const moved = importSave(exportSave(loadSave()));
  const { mineCoins, ...rest } = old.mine;
  assert.deepEqual(moved.mine, { ...rest, inv: { unknown: 8 }, pickaxe: 'gold', orePoints: 0 });
  assert.deepEqual({ ...moved, mine: old.mine }, { ...JSON.parse(before), emeralds: old.emeralds + 419 - PICKS[3].cost });
  assert.equal(sell(moved), false);
  assert.ok(dig(moved.mine, 0));
  assert.ok(sell(moved));
  assert.equal(moved.emeralds, old.emeralds + 420 - PICKS[3].cost);
});

test('the same emeralds buy picks and decorations without cashing out old coins', () => {
  const s = { mine: { mineCoins: 1 }, emeralds: 0, decorOwned: {} };
  assert.equal(spend(s, 'stone'), false);
  assert.ok(sell(s));
  assert.equal(s.emeralds, 1);
  assert.ok(spend(s, 'stone'));
  assert.equal(s.emeralds, 0);
  s.emeralds = FINDS[0].cost;
  assert.ok(spend(s, FINDS[0].id));
  assert.equal(s.emeralds, 0);
  assert.equal(spend(s, FINDS[0].id), false);
});

test('sell pays for every ore, including leftovers from the old rate', () => {
  for (const orePoints of [1, 7, 29, 30, 31]) {
    const s = { mine: { orePoints }, emeralds: 5 };
    assert.ok(sell(s));
    assert.equal(bag(s.mine), 0);
    assert.equal(sell(s), false);
    assert.equal(s.emeralds, 5 + orePoints);
  }
});

test('the best pick and triple veins pay their full bag value', () => {
  const s = { mine: { pickaxe: 'netherite' }, emeralds: 0 };
  let total = 0;
  for (let i = 0; i < 240; i++) {
    const row = seam(s.mine).map(o => o.worth);
    total += Math.max(...row);
    assert.ok(dig(s.mine, row.indexOf(Math.max(...row))));
  }
  assert.ok(sell(s));
  assert.equal(s.emeralds, total);
});

test('even the cheapest seam can always pay for the next pick, then the two home finds', () => {
  const s = { mine: {}, emeralds: 0, decorOwned: {} };
  const m = s.mine;
  let earned = 0, spent = 0;
  for (const reward of [...PICKS.slice(1), ...FINDS]) {
    assert.ok(!spend(s, reward.id));
    while (s.emeralds + bag(m) < reward.cost) {
      const row = seam(m);
      const i = row.findIndex((o) => o.worth === Math.min(...row.map((x) => x.worth)));
      const value = bag(m);
      assert.ok(dig(m, i));
      assert.equal(bag(m), value + row[i].worth);
      earned += row[i].worth;
      assert.ok(m.depth <= 100);
    }
    assert.ok(sell(s));
    assert.ok(spend(s, reward.id));
    spent += reward.cost;
    if (reward.id === 'stone') assert.equal(m.depth, 1);
  }
  assert.equal(tier(m), 5);
  const ref = currentHouse(s);
  for (const f of FINDS) {
    assert.equal(buyThing(s, ref, f.id, .3, .5), 'no');
    assert.equal(s.decorOwned[f.id], 1);
    assert.ok(placeThing(s, ref, f.id, .3, .5));
    const last = thingsIn(s, ref).at(-1);
    assert.equal(last.def.name, f.name);
    assert.ok(putThingAway(s, ref, last.at));
    assert.equal(s.decorOwned[f.id], 1);
  }
  assert.equal(s.emeralds, earned - spent);
});

test('invalid moves and unsafe inventory arithmetic never spend the bag', () => {
  const m = { depth: 4, inv: { coal: Number.MAX_SAFE_INTEGER } };
  assert.ok(!dig(m, 3));
  assert.ok(!dig(m, 1));
  assert.ok(!sell({ mine: m, emeralds: 0 }));
  assert.deepEqual(m, { depth: 4, inv: { coal: Number.MAX_SAFE_INTEGER } });
});

test('bad balances cannot burn an old bag or buy anything', () => {
  for (const [emeralds, mineCoins] of [[-1, 32], [NaN, 30], [Number.MAX_SAFE_INTEGER, 60], [10, -5], [10, '20']]) {
    const s = { emeralds, mine: { mineCoins, inv: { gold: 2 } } };
    const before = structuredClone(s);
    assert.equal(sell(s), false);
    if (emeralds < 0 || Number.isNaN(emeralds)) assert.equal(spend(s, 'stone'), false);
    assert.deepEqual(s, before);
  }
});
