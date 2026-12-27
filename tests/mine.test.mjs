import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportSave, importSave, loadSave, persistSave } from '../js/config.ts';
import { bag, coins, depth, dig, FINDS, PICKS, seam, sell, spend, tier } from '../js/mine.ts';
import { buyThing, currentHouse, placeThing, putThingAway, thingsIn } from '../js/house.ts';

test('old ore sells once and travels, without spending emeralds or changing a village', () => {
  const old = JSON.parse(readFileSync(new URL('fixtures/real-old-saves/towns-played.json', import.meta.url)));
  Object.assign(old.mine, { dug: ['7,8'], mx: 4, my: 9, inv: { gold: 4, diamond: 5, unknown: 8 } });
  let raw = JSON.stringify(old);
  globalThis.localStorage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  const s = loadSave(), before = JSON.stringify(s);
  assert.equal(depth(s.mine), 14);
  assert.equal(PICKS[tier(s.mine)].id, 'iron');
  assert.equal(seam(s.mine)[0].amount, 3);
  assert.equal(bag(s.mine), 380);
  assert.equal(JSON.stringify(s), before);
  assert.equal(spend(s, 'gold'), false);
  assert.ok(sell(s.mine));
  assert.equal(sell(s.mine), false);
  assert.equal(spend(s, 'diamond'), false);
  assert.ok(spend(s, 'gold'));
  assert.equal(spend(s, 'gold'), false);
  assert.equal(coins(s.mine), 40);
  assert.ok(persistSave(s));
  const moved = importSave(exportSave(loadSave()));
  assert.deepEqual(moved.mine, { ...old.mine, inv: { unknown: 8 }, pickaxe: 'gold', mineCoins: 40 });
  assert.deepEqual({ ...moved, mine: old.mine }, JSON.parse(before));
});

test('even the cheapest seam can always pay for the next pick, then the two home finds', () => {
  const s = { mine: {}, emeralds: 50000, decorOwned: {} };
  const m = s.mine, milestones = [];
  for (const reward of [...PICKS.slice(1), ...FINDS]) {
    assert.ok(!spend(s, reward.id));
    while (coins(m) + bag(m) < reward.cost) {
      const row = seam(m);
      const i = row.findIndex((o) => o.worth === Math.min(...row.map((x) => x.worth)));
      const value = bag(m);
      assert.ok(dig(m, i));
      assert.equal(bag(m), value + row[i].worth);
      assert.ok(m.depth < 300);
    }
    assert.ok(sell(m));
    assert.ok(spend(s, reward.id));
    milestones.push(m.depth);
  }
  assert.deepEqual(milestones.slice(0, 5), [13, 39, 78, 139, 207]);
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
  assert.equal(s.emeralds, 50000);
});

test('invalid moves and unsafe inventory arithmetic never spend the bag', () => {
  const m = { depth: 4, inv: { coal: Number.MAX_SAFE_INTEGER } };
  assert.ok(!dig(m, 3));
  assert.ok(!dig(m, 1));
  assert.ok(!sell(m));
  assert.deepEqual(m, { depth: 4, inv: { coal: Number.MAX_SAFE_INTEGER } });
});
