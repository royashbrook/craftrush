<script lang="ts">
  import { save, commit } from '../lib/store.svelte.ts';
  import { oneFinger } from '../lib/oneFinger.ts';
  import { screenChanged } from '../lib/taps.ts';
  import Sprite from '../lib/Sprite.svelte';
  import { Audio } from '../../js/audio.ts';
  import { bag, depth, dig, FINDS, ORE_PER_EMERALD, PICKS, seam, sell, spend, tier } from '../../js/mine.ts';

  const m = $derived(save.mine);
  const level = $derived(tier(m));
  const next = $derived(PICKS[level + 1]);
  const worth = $derived(bag(m));
  const payout = $derived(Math.floor(worth / ORE_PER_EMERALD));
  let lane = $state(1);
  let news = $state('Tap a rock to dig down!');
  function finish(line: string, sound: 'buy' | 'pop') {
    news = commit() ? line : 'Not saved on this device';
    Audio.sfx(sound);
  }
  function swing(at: number) {
    const ore = seam(m)[at];
    if (!dig(m, at)) { news = 'Could not dig here'; return; }
    lane = at;
    finish(ore.name + '! +' + ore.worth + ' ore', 'pop');
  }
  function cashOut() {
    const total = payout;
    if (sell(save)) finish('Sold for ' + total + (total === 1 ? ' emerald!' : ' emeralds!'), 'buy');
    else news = 'Could not sell. Bag kept.';
  }
  function buy(id: string, line: string) {
    if (!spend(save, id)) { news = 'Could not buy that'; return; }
    screenChanged();
    finish(line, 'buy');
  }
</script>

<div class="overlay" id="mine" use:oneFinger>
  <div class="pit">
    <div class="readout">
      <b>{depth(m)} m</b>
      <b class="wallet">Bag: {worth} ore</b>
    </div>
    <div class="shaft" style:--drop={-(depth(m) % 4) * 12 + 'px'}>
      <div class="beam"></div>
      <div class="lanterns"><Sprite name="torch" /><Sprite name="torch" /></div>
      <div class="call" role="status">{news}
        {#if depth(m) % 10 === 9}<strong>Triple vein!</strong>{/if}
      </div>
      <div class="tunnel">
        <div class="miner" style:left={((lane + 0.5) * 100 / 3) + '%'}>
          {#key depth(m)}<div class="swing"><Sprite name="folk_miner" scale={4} /><Sprite name="ui_pickaxe" /></div>{/key}
        </div>
        {#each seam(m) as ore, i}
          <button class="rock {ore.id}" aria-label="Dig {ore.name}, worth {ore.worth} ore" onclick={() => swing(i)}>
            <svg viewBox="0 0 24 18" shape-rendering="crispEdges" aria-hidden="true">
              <path style="fill:var(--rock-dark)" d="M0 8h6v2h4v4H5v2H0zM17 0h2v4h-2v2h-4V4h4zM20 12h4v4h-4z" />
              <path fill="currentColor" d="M4 4h2V2h5v5H9v2H4zM13 9h2V7h5v6h-2v2h-5zM6 12h4v4H6z"/>
              <path fill="white" opacity=".65" d="M4 4h2V2h5v2H6v2H4zM13 9h2V7h5v2h-5v2h-2zM6 12h4v1H6z"/>
            </svg>
            <span>{ore.name} +{ore.worth}</span>
          </button>
        {/each}
      </div>
    </div>
    <div class="tools">
      <div class="tool"><Sprite name="ui_pickaxe" />{PICKS[level].name} pick
        <span>{ORE_PER_EMERALD} ore = 1 emerald</span>
      </div>
      {#if m.mineCoins}
        <div class="exchange">{m.mineCoins} old coins in bag · 1 coin = 1 ore</div>
      {/if}
      <button class="houseBtn buy" id="sellOre" disabled={!payout} onclick={cashOut}>
        {#if payout}
          Sell for <span class="em" aria-hidden="true"></span>{payout}<span class="mmSr"> emeralds</span>
        {:else}
          <Sprite name="ui_bag" />{ORE_PER_EMERALD - worth} ore to go
        {/if}
      </button>
      {#if next}
        <button class="houseBtn play" id="upgrade" disabled={save.emeralds < next.cost}
          onclick={() => buy(next.id, next.name + ' pick equipped!')}>
          {next.name} pick <span class="em" aria-hidden="true"></span>{next.cost}<span class="mmSr"> emeralds</span>
        </button>
      {/if}
      <div class="label">For your house</div>
      {#each FINDS as item}
        <button class="houseBtn" data-find={item.id} disabled={save.emeralds < item.cost}
          onclick={() => buy(item.id, item.name + ' in House → Things')}>
          <Sprite name={item.sprite} />{item.name} <span class="em" aria-hidden="true"></span>{item.cost}<span class="mmSr"> emeralds</span>
        </button>
      {/each}
    </div>
  </div>
</div>

<style>
  #mine { background: var(--pit); padding: 0; container-type: size; }
  .pit { width: min(100%, 520px); height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: auto; font: 900 15px/1.2 var(--font-ui); color: var(--ink); }
  .readout, .lanterns { display: flex; justify-content: space-between; }
  .readout { padding: 10px 16px; background: var(--surface-raised); }
  .wallet, .label { color: var(--gold); }
  .shaft { flex: 1; min-height: 200px; position: relative; display: flex; flex-direction: column; align-items: center;
    background: var(--pit-wall); background-position: 0 0, 0 var(--drop); }
  .shaft::before, .shaft::after { content:''; position: absolute; inset: 0 auto 0 3%; width: 5%;
    background: var(--pit-post); border-inline: 3px solid var(--pit-post-line); }
  .shaft::after { left: auto; right: 3%; }
  .beam { height: 18px; width: 100%; background: var(--pit-beam); border-block: 4px solid var(--pit-beam-edge); box-shadow: var(--pit-beam-shadow); z-index: 1; }
  .lanterns { position: absolute; top: 30px; width: 78%; pointer-events: none; }
  .lanterns :global(canvas) { filter: drop-shadow(0 0 10px var(--pit-lantern)); }
  .call { text-align: center; margin: auto; max-width: 64%; font-size: clamp(13px, 4cqw, 19px); }
  .call strong { display: block; color: var(--gold); }
  @container (min-height: 500px) {
    .lanterns { top: 15%; }
    .lanterns :global(canvas) { width: 36px; height: 36px; }
    .shaft::before { width: 9%; border: 5px solid var(--pit-ladder-line); border-block: none;
      background: var(--pit-ladder); background-position: 0 var(--drop); }
  }
  .tunnel { position: relative; width: 100%; display: flex; z-index: 1; margin-top: clamp(52px, 14cqh, 90px); }
  .miner { position: absolute; bottom: 100%; pointer-events: none; transform: translateX(-50%); transition: left .16s; }
  .swing { animation: dig .22s ease-out; }
  .swing :global(canvas:first-child) { width: auto; height: clamp(48px, 14cqh, 88px); }
  .swing :global(canvas:last-child) { position: absolute; top: 35%; left: 75%; width: 56%; height: auto; }
  @keyframes dig { from { transform: translateY(-15px) rotate(-15deg); } 60% { transform: rotate(12deg); } }
  @media (prefers-reduced-motion: reduce) { .swing { animation: none; } .miner { transition: none; } .shaft { --drop: 0px !important; } }
  .rock { width: 33.333%; border: 2px solid var(--rock-line); background: var(--rock); box-shadow: var(--rock-bevel); padding: 6px 0 10px; cursor: pointer; color: var(--ore-coal); }
  .rock.copper { color: var(--ore-copper); }
  .rock.iron { color: var(--ore-iron); }
  .rock svg { display: block; width: 100%; height: clamp(32px, 10cqh, 104px); }
  .rock span { color: var(--ink); font: 900 13px var(--font-ui); text-shadow: var(--text-shadow-1); }
  .rock:active { background: var(--sign); }
  .tools { display: grid; grid-template-columns: repeat(2, 1fr); align-content: center; gap: 5px; padding: 8px; background: var(--surface-raised); }
  .tool, .label, .exchange, #sellOre:has(+ .label) { grid-column: 1/-1; }
  .tool span { margin-left: auto; font-size: 13px; }
  .exchange { font-size: 13px; }
  .tool, .label { display: flex; align-items: center; gap: 6px; min-height: 24px; }
  .tools button { font-size: 13px; padding: 2px; gap: 4px; }
  .tools button:disabled { background: var(--surface-tile); color: var(--ink-dim); cursor: default; }
  @container (min-width: 540px) and (max-height: 440px) {
    .pit { width: min(100%, 900px); display: grid; grid-template-columns: 1fr min(44%, 350px); grid-template-rows: auto 1fr; }
    .tools { grid-column: 2; grid-row: 1/3; }
    .shaft { min-height: 166px; }
    .call { font-size: 13px; }
  }
</style>
