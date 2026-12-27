<!--
  The village: one street with every house the player has, and their villagers
  out on the pavement. A finger pans it, a tap on a house goes in.

  At the end of each town's row there is a plot with a price on it. A tap on the
  plot never spends: it opens a bar with the green button that buys.

  js/village.ts works out who and what is on the street. This file only draws.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { save, commit, go } from '../lib/store.svelte.ts';
  import { Audio } from '../../js/audio.ts';
  import { currentHouse, goToHouse, type HouseRef } from '../../js/house.ts';
  import { LOT, STREET, beat, buyHouse, streetOf, streetPlan, streetSize, streetStart, type StreetTown } from '../../js/village.ts';
  import { PLUS, drawFolk, drawTile, type Tile } from '../lib/streetart.ts';
  import { oneFinger } from '../lib/oneFinger.ts';
  import { panByMouse } from '../lib/panByMouse.ts';
  import { stroll } from '../lib/stroll.ts';
  import { screenChanged } from '../lib/taps.ts';
  import { wholeWords } from '../lib/whole.ts';
  import Sprite from '../lib/Sprite.svelte';

  const towns = $derived(streetOf(save));
  let picked = $state('');                 // the town whose plot was tapped
  const plot = $derived(towns.find((t) => t.id === picked && t.price !== null));
  const price = $derived(plot?.price ?? 0);
  const short = $derived(Math.max(0, price - save.emeralds));

  // ---------- the street on this screen ----------
  let scene = $state<HTMLElement>();
  let viewW = $state(0);
  let viewH = $state(0);
  let panned = false;
  const size = $derived(streetSize(viewW, viewH));
  const plan = $derived(streetPlan(towns, viewW, size.px));
  const px = $derived(size.px);

  $effect(() => {
    if (!scene) return;
    const el = scene;
    const seen = new ResizeObserver(() => {
      // it opens at home until they pan. After that, whatever was there stays
      const middle = panned ? (el.scrollLeft + viewW / 2) / (plan.wide * px) : -1;
      viewW = el.clientWidth; viewH = el.clientHeight;
      void tick().then(() => {
        el.scrollLeft = middle < 0 ? streetStart(towns, plan, currentHouse(save).key, viewW / px) * px : middle * plan.wide * px - viewW / 2;
        wholeWords(el);
      });
    });
    seen.observe(el);
    return () => seen.disconnect();
  });
  // a new house moves the plot along, and its price with it
  $effect(() => { void plan; if (scene) wholeWords(scene); });

  const tileOf = (t: StreetTown, i: number, from: number, wide: number, more: Partial<Tile> = {}): Tile => ({
    wide, from: plan.rows[i].left + from, outside: t.outside, street: STREET!, size, treeLeft: false, treeRight: false, ...more,
  });
  function houseTile(t: StreetTown, i: number, h: HouseRef, n: number): Tile {
    const numbered = h.key !== 'playroom' && t.houses.filter((other) => other.key !== 'playroom').length > 1;
    return tileOf(t, i, plan.rows[i].verge + LOT * n, LOT, {
      treeLeft: n > 0, treeRight: n < t.houses.length - 1 || t.price !== null,
      house: { town: t.look, look: h.look, index: n, number: numbered ? String(h.index + 1) : '' },
    });
  }
  function tile(cv: HTMLCanvasElement, t: Tile) {
    drawTile(cv, t);
    let was = JSON.stringify(t);
    return { update(next: Tile) { const now = JSON.stringify(next); if (now !== was) { was = now; drawTile(cv, next); } } };
  }

  // ---------- getting about ----------
  let aim = -1;    // the town an arrow is on its way to, until a finger takes over
  function taken() { aim = -1; panned = true; }
  function step(by: number) {
    Audio.sfx('click');
    if (!scene) return;
    panned = true;
    const here = aim >= 0 ? aim : plan.rows.filter((r) => r.left * px <= scene!.scrollLeft + viewW / 2).length - 1;
    aim = (here + by + towns.length) % towns.length;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const row = plan.rows[aim];
    // the sign and the first house, or the whole town in the middle if it fits
    const left = Math.max(row.left * px, 0) - Math.max(0, viewW - row.wide * px) / 2;
    scene.scrollTo({ left, behavior: calm ? 'auto' : 'smooth' });
  }

  function enter(h: HouseRef) {
    Audio.sfx('click');
    if (currentHouse(save).key !== h.key) { goToHouse(save, h); commit(); }   // going home writes nothing
    go('house', { push: true });
    screenChanged();
  }

  // ---------- another house ----------
  async function focusOn(selector: string) {
    await tick();
    document.querySelector<HTMLElement>(`#village ${selector}`)?.focus({ preventScroll: true });
  }
  function pick(t: StreetTown) {
    picked = t.id;
    Audio.sfx(t.price !== null && save.emeralds < t.price ? 'gate_bad' : 'click');
    screenChanged();                       // the bar comes up under the finger
    void focusOn('#plotBar');
  }
  function close() {
    const was = picked;
    picked = '';
    Audio.sfx('click');
    screenChanged();
    void focusOn(`[data-plot="${was}"]`);
  }
  function buy() {
    const town = picked;
    // worked out again from the save, so a stale button cannot spend
    if (buyHouse(save, town) !== 'ok') { Audio.sfx('gate_bad'); return; }
    commit(); Audio.sfx('buy');
    picked = '';                           // a second quick tap must not buy a second one
    screenChanged();
    void focusOn(`[data-house="${towns.find((t) => t.id === town)?.houses.at(-1)?.key}"]`);
  }
  function play() { Audio.sfx('click'); go('menu'); screenChanged(); }

  function onEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !picked) return;
    e.preventDefault(); e.stopPropagation();
    close();
  }
  const crowd = (n: number) => n > 999 ? '999+' : String(n);
</script>

<svelte:window onkeydowncapture={onEscape} />

<div id="village" class="overlay" use:oneFinger>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    id="street" bind:this={scene} onpointerdown={(e) => { taken(); panByMouse(e); }} onwheel={taken}
    onscroll={(e) => wholeWords(e.currentTarget)}
    style="--px:{px};--road:{size.road};--high:{size.high};background:linear-gradient({STREET!.sky[0]}, {STREET!.sky[1]} {size.ground * px}px)"
  >
    {#if viewW}<!-- drawn once, when its size is known -->
    <div class="streetRow" style="width:{plan.wide * px}px">
      {#each towns as t, i (t.id)}
        {@const row = plan.rows[i]}
        <section class="town" data-town={t.id} aria-label={t.name} style="width:{row.wide * px}px">
          <canvas class="tile" style="width:{row.verge * px}px" aria-hidden="true" use:tile={tileOf(t, i, 0, row.verge)}></canvas>
          {#each t.houses as h, n (h.key)}
            <div class="tileBox" style="width:{LOT * px}px">
              <canvas class="tile" aria-hidden="true" use:tile={houseTile(t, i, h, n)}></canvas>
              <button class="lot" data-house={h.key} aria-label={h.name} style="top:{Math.max(0, size.ground - 66) * px}px;bottom:{(size.high - size.ground - 12) * px}px" onclick={() => enter(h)}></button>
            </div>
          {/each}
          {#if t.price !== null}
            <div class="tileBox" style="width:{LOT * px}px">
              <canvas class="tile" aria-hidden="true" use:tile={tileOf(t, i, row.verge + LOT * t.houses.length, LOT, { plot: true, treeLeft: true })}></canvas>
              <button class="lot plot" data-plot={t.id} aria-label="A new house in {t.name}, {t.price} emeralds" style="top:{Math.max(0, size.ground - 50) * px}px;bottom:{(size.high - size.ground - 12) * px}px" onclick={() => pick(t)}>
                <span class="plotPrice" style="left:{PLUS * px}px;color:{STREET!.ink}"><span class="em"></span> {t.price}</span>
              </button>
            </div>
          {/if}
          {#if i === towns.length - 1}
            <canvas class="tile" style="width:{plan.last * px}px" aria-hidden="true" use:tile={tileOf(t, i, row.wide - plan.last, plan.last)}></canvas>
          {/if}
          {#each t.folk as f, n (n)}
            {@const at = beat(n, t.folk.length, t, row.verge, row.wide)}
            <button
              class="folk" data-folk={f.def.id} aria-label="{f.def.name}, say hello"
              data-row={at.row}
              use:stroll={{ x: at.x, lo: at.lo, hi: at.hi, px }} onclick={() => Audio.sfx('pop')}
            ><span class="folkBody"><canvas use:drawFolk={f}></canvas></span></button>
          {/each}
          <div class="townSignRow"><div class="townSign" class:far={towns.length > 1} style="max-width:{viewW - (towns.length > 1 ? 204 : 100)}px">
            <span class="townName">{t.name}</span>
            {#if t.people}<span class="townPeople" aria-label="{t.people} villagers"><Sprite name="ui_person" />{crowd(t.people)}</span>{/if}
          </div></div>
        </section>
      {/each}
    </div>
    {/if}
  </div>

  {#if towns.length > 1}
    <button class="houseBtn townStep" id="btnTownPrev" aria-label="Previous town" onclick={() => step(-1)}><Sprite name="ui_back" /></button>
    <button class="houseBtn townStep next" id="btnTownNext" aria-label="Next town" onclick={() => step(1)}><Sprite name="ui_back" /></button>
  {/if}

  <button id="btnMine" class="houseBtn" class:far={towns.length > 1} onclick={() => { go('mine', { push: true }); screenChanged(); }}>
    <Sprite name="ui_pickaxe" /> Mine
  </button>

  {#if plot}
    <div id="plotBar" role="group" tabindex="-1" aria-label="A new house in {plot.name}">
      <div class="houseSay" role="status">
        <b>New house</b>
        {#if short}<span id="plotShort"><span class="em"></span> {short} more to go</span>{:else}<span class="plotNote">with furniture</span>{/if}
      </div>
      {#if short}
        <button class="houseBtn play" id="btnPlotPlay" onclick={play}><Sprite name="ui_play" scale={3} /><span>Play</span></button>
      {:else}
        <button class="houseBtn buy" id="btnPlotBuy" onclick={buy}><span>BUY</span><span class="em"></span><span>{price}</span></button>
      {/if}
      <button class="houseBtn" id="btnPlotClose" aria-label="Close" onclick={close}><Sprite name="ui_close" /></button>
    </div>
  {/if}
</div>
