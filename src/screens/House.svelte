<!--
  Your house: one wide room to push things around in.

  The room fills the screen and scrolls sideways. Three picture buttons open a
  tray of things, friends or paint; the tray takes its own space, so the whole
  room stays in sight while you choose. While something is being dragged, that
  same space turns into the box to put it away in.

  A tap on a card never spends: it picks the card, and the green button buys it.
  What you already own comes out with one tap, because that costs nothing.

  js/house.ts owns every read and write of the save. This file only draws.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { save, nav, commit, go, back } from '../lib/store.svelte.ts';
  import { Audio } from '../../js/audio.ts';
  import { SKINS } from '../../js/config.ts';
  import { getSprite } from '../../js/assets.ts';
  import {
    THINGS, addFriend, bringFriendBack, buyThing, currentHouse, dressFriend, friendsAway, friendsIn,
    goToHouse, houseFull, inBox, listHouses, looksFor, moveFriend, moveThing, placeThing, putFriendAway,
    putThingAway, roomLayout, setLook, strangeThings, thingById, thingsIn, wardrobe,
    type Friend, type HouseRef, type Part, type PlacedFriend, type PlacedThing,
  } from '../../js/house.ts';
  import { FRIEND_H, FRIEND_W, drawFriend, drawRoom, type Pose } from '../lib/roomart.ts';
  import { dragItem, type DragParams } from '../lib/dragItem.ts';
  import { panByMouse } from '../lib/panByMouse.ts';
  import { screenChanged } from '../lib/taps.ts';
  import Sprite from '../lib/Sprite.svelte';

  type Tray = 'things' | 'friends' | 'look' | 'houses' | 'dress';

  const houses = $derived(listHouses(save));
  const house = $derived(currentHouse(save, houses));
  const things = $derived(thingsIn(save, house));
  const friends = $derived(friendsIn(save, house));
  const resting = $derived(friendsAway(save).reverse());   // the last one put away first
  const looks = $derived(looksFor(save, house));

  let tray = $state<Tray | null>(null);
  let picked = $state('');                       // a card that has a price, waiting for the green button
  let dressing = $state<PlacedFriend['at']>(0);
  let part = $state<Part>('hat');
  let full = $state(false);                      // they tried to add to a house with no room left
  let dragging = $state(false);
  let overBox = $state(false);
  let cards = $state<string[]>([]);              // the order of the things on show, set when the tray opens
  let lastAway = '';                             // what was put away last comes first

  const skinName = (id: string) => SKINS.find((s) => s.id === id)?.name ?? 'Friend';
  const dressed = $derived(friends.find((f) => f.at === dressing));
  const price = $derived(tray === 'things' ? thingById(picked)?.cost ?? 0
    : tray === 'look' ? looks.find((l) => l.look.id === picked)?.cost ?? 0 : 0);
  const pickedName = $derived(tray === 'things' ? thingById(picked)?.name : looks.find((l) => l.look.id === picked)?.look.name);
  const short = $derived(Math.max(0, price - save.emeralds));

  // ---------- the room on this screen ----------
  let scene = $state<HTMLElement>();
  let boxEl = $state<HTMLElement>();
  let backdrop = $state<HTMLCanvasElement>();
  let viewW = $state(0);
  let viewH = $state(0);
  const layout = $derived(roomLayout(viewW || 390, viewH || 600));
  const roomW = $derived(layout.roomW);
  const unit = $derived(layout.unit);

  $effect(() => {
    if (!scene) return;
    const el = scene;
    const seen = new ResizeObserver(() => {
      // opening the tray or turning the screen keeps the same spot in the middle
      const middle = viewW ? (el.scrollLeft + viewW / 2) / roomW : 0;
      viewW = el.clientWidth; viewH = el.clientHeight;
      if (middle) void tick().then(() => { el.scrollLeft = middle * roomW - viewW / 2; });
    });
    seen.observe(el);
    return () => seen.disconnect();
  });
  $effect(() => { if (backdrop && viewW && viewH) drawRoom(backdrop, house.look, roomW, viewH, unit); });

  const wide = (item: { w: number }) => Math.max(44, item.w);
  const tall = (item: { h: number }) => Math.max(44, item.h);
  const thingSize = (t: PlacedThing) => {
    const h = (t.def?.size ?? 44) * unit;
    const art = getSprite(t.def?.sprite ?? 'room_mystery');
    return { w: h * art.w / art.h, h };
  };
  const friendSize = $derived({ w: FRIEND_W * unit, h: FRIEND_H * unit });

  /** The house arrows lie over the top of the room. This far down, enough to grab shows below them. */
  const BELOW_SIGN = 98;

  /** Keep all of an item in the room, so nothing can be pushed out of reach. */
  function fit(size: { w: number; h: number }, x: number, y: number) {
    const half = wide(size) / 2, h = Math.min(Math.max(tall(size), BELOW_SIGN), viewH);
    return { x: Math.max(half, Math.min(roomW - half, x)), y: Math.max(h, Math.min(viewH, y)) };
  }

  /** Somewhere on the floor (or the wall) they are looking at right now. */
  function here(onWall = false) {
    const x = ((scene?.scrollLeft ?? 0) + viewW * (0.3 + Math.random() * 0.4)) / roomW;
    return { x, y: onWall ? 0.42 : 0.8 + Math.random() * 0.17 };
  }

  // ---------- picking things up ----------
  const common = (size: { w: number; h: number }, item: { x: number; y: number }): Pick<DragParams, 'x' | 'y' | 'scene' | 'box' | 'fit' | 'start' | 'over' | 'end'> => ({
    ...fit(size, item.x * roomW, item.y * viewH),
    scene, box: () => boxEl, fit: (x, y) => fit(size, x, y),
    start: () => { dragging = true; overBox = false; },
    over: (hot) => { overBox = hot; },
    end: () => { dragging = overBox = false; },
  });

  const thingDrag = (t: PlacedThing): DragParams => ({
    ...common(thingSize(t), t),
    tap: () => Audio.sfx('click'),
    drop: (x, y) => { moveThing(save, house, t.at, x / roomW, y / viewH); commit(); },
    away: () => stow(t),
  });

  const poses = new Map<PlacedFriend['at'], HTMLCanvasElement>();
  const friendDrag = (f: PlacedFriend): DragParams => ({
    ...common(friendSize, f),
    tap: () => openDress(f),
    drop: (x, y) => { moved(f.at, moveFriend(save, house, f.at, x / roomW, y / viewH)); commit(); },
    away: () => rest(f.at),
    pose: (pose) => { const cv = poses.get(f.at); if (cv) drawFriend(cv, f, pose); },
  });
  /** A carried friend gets a place of their own when touched; keep the tray on the same one. */
  function moved(was: PlacedFriend['at'], now: PlacedFriend['at']) { if (dressing === was) dressing = now; }

  function stow(t: PlacedThing) {
    if (!putThingAway(save, house, t.at)) return;
    commit(); Audio.sfx('pop');
    lastAway = t.item;
    sortCards();
    toTop();
  }
  function rest(at: PlacedFriend['at']) {
    if (!putFriendAway(save, house, at)) return;
    commit(); Audio.sfx('pop');
    if (tray === 'dress') { tray = null; screenChanged(); void focusOn('#btnFriends'); }   // the list has moved up by one
    toTop();
  }

  /** What they have comes first, the last thing put away before all of it. Worked out only when the
      tray opens or fills, so a card never moves from under a finger that is tapping it. */
  function sortCards() {
    const ids = [...strangeThings(save), ...THINGS.map((t) => t.id)];
    const rank = (id: string) => inBox(save, id) < 1 ? 2 : id === lastAway ? 0 : 1;
    cards = ids.sort((a, b) => rank(a) - rank(b));
  }
  function toTop() { document.getElementById('houseCards')?.scrollTo(0, 0); }

  /** For keyboards and screen readers: when a button goes away, go somewhere that makes sense. */
  async function focusOn(selector: string) {
    await tick();
    document.querySelector<HTMLElement>(`#house ${selector}`)?.focus({ preventScroll: true });
  }

  function onKey(e: KeyboardEvent, item: PlacedThing | PlacedFriend, drag: DragParams) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step) { const to = drag.fit(drag.x + step[0] * 24, drag.y + step[1] * 24); drag.drop(to.x, to.y); }
    else if (e.key === 'Enter' || e.key === ' ') drag.tap();
    else if (e.key === 'Delete' || e.key === 'Backspace') drag.away();
    else return;
    e.preventDefault();
  }

  function friendCanvas(cv: HTMLCanvasElement, f: Friend & { at?: PlacedFriend['at'] }) {
    let at = f.at;
    const show = (next: typeof f) => {
      if (at !== undefined && poses.get(at) === cv) poses.delete(at);
      at = next.at;
      if (at !== undefined) poses.set(at, cv);
      drawFriend(cv, next);
    };
    show(f);
    return { update: show, destroy() { if (at !== undefined && poses.get(at) === cv) poses.delete(at); } };
  }

  // ---------- the tray ----------
  function open(next: Tray | null, stayOn = '', quiet = false) {
    Audio.sfx('click');
    const was = tray;
    if (next === 'things') sortCards();
    tray = next; picked = ''; full = false;
    if (next !== was && !quiet) screenChanged();
    if (next) void focusOn('#houseTray');
    else if (was) void focusOn(stayOn || { things: '#btnThings', friends: '#btnFriends', look: '#btnLook', houses: '#houseName', dress: `[data-at="${dressing}"]` }[was]);
  }

  /** Escape closes the tray. Caught before the game sees it, where it would end a paused run's pause. */
  function onEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !tray) return;
    e.preventDefault(); e.stopPropagation();
    open(null);
  }

  async function openDress(f: PlacedFriend) {
    dressing = f.at; part = 'hat';
    open('dress');
    await tick();
    await new Promise(requestAnimationFrame);
    if (scene) scene.scrollLeft = f.x * roomW - viewW / 2;   // the room just shrank: keep them in view
  }

  function tapThing(id: string) {
    full = false;
    if (inBox(save, id) > 0) {
      picked = '';
      const at = here(thingById(id)?.spot === 'wall');
      if (placeThing(save, house, id, at.x, at.y)) { commit(); Audio.sfx('pop'); screenChanged(); } else { full = true; Audio.sfx('gate_bad'); }
      return;
    }
    picked = id;
    full = houseFull(save, house, 'things');
    Audio.sfx(full || short ? 'gate_bad' : 'click');
  }

  function tapLook(id: string, owned: boolean) {
    full = false;
    if (owned) { picked = ''; setLook(save, house, id); commit(); Audio.sfx('click'); return; }
    picked = id;
    Audio.sfx(short ? 'gate_bad' : 'click');
  }

  function buy() {
    // worked out again from the save, so a stale button cannot spend
    const at = here(thingById(picked)?.spot === 'wall');
    const result = tray === 'look' ? setLook(save, house, picked, true) : buyThing(save, house, picked, at.x, at.y);
    if (result !== 'ok') { full = result === 'full'; Audio.sfx('gate_bad'); return; }
    commit(); Audio.sfx('buy');
    void focusOn(`[data-card="${picked}"]`);
    picked = '';                           // a second quick tap must not buy a second one
  }

  function callFriend(done: boolean) {
    full = !done;
    if (done) { commit(); screenChanged(); }   // a double tap is one friend, not two
    Audio.sfx(done ? 'powerup' : 'gate_bad');
  }
  const newFriend = (skin: string) => { const at = here(); callFriend(addFriend(save, house, skin, at.x, at.y)); };
  const wakeFriend = (i: number) => { const at = here(); callFriend(bringFriendBack(save, house, i, at.x, at.y)); void focusOn('.houseCard'); };

  function dress(id: string) {
    moved(dressing, dressFriend(save, house, dressing, part, id));
    commit(); Audio.sfx('click');
  }

  function visit(ref: HouseRef, stayOn = '') {
    goToHouse(save, ref); commit();
    open(null, stayOn, !!stayOn);
    if (scene) scene.scrollLeft = 0;
  }
  /** Every tap on an arrow is a step. Closing a tray moves the arrows on a wide screen, and only
      then has the next quick tap landed on something else. */
  async function step(by: number) {
    const arrow = by < 0 ? '#btnHousePrev' : '#btnHouseNext';
    const at = () => document.querySelector(`#house ${arrow}`)?.getBoundingClientRect().left;
    const was = tray ? at() : undefined;
    visit(houses[(houses.findIndex((h) => h.key === house.key) + by + houses.length) % houses.length], arrow);
    await tick();
    if (was !== undefined && Math.abs((at() ?? was) - was) > 24) screenChanged();
  }

  function play() { Audio.sfx('click'); go(nav.playing ? 'pause' : 'menu'); screenChanged(); }

  /** Out of the front door. Back to where they were on the street, if that is where they came from. */
  function outside() {
    Audio.sfx('click');
    if (nav.stack.at(-1) === 'village') back(); else go('village', { push: false });
    screenChanged();
  }

  /** To the shelf that sells this. Pushed, so the shop's Back is one tap home. */
  function toShop(what: Part) {
    Audio.sfx('click');
    nav.shopCategory = what;
    go('shop', { push: true });
    screenChanged();
  }

  const paint = (l: { wall: string; trim: string; floor: string }) =>
    `background:linear-gradient(${l.wall} 0 56%, ${l.trim} 56% 62%, ${l.floor} 62%)`;
</script>

<svelte:window onkeydowncapture={onEscape} />

{#snippet shopCard(what: Part)}
  <button class="houseCard shop" data-shop={what} onclick={() => toShop(what)}>
    <Sprite name={{ skin: 'ui_person', hat: 'hat_wizard', cape: 'cape' }[what]} scale={4} class="cardArt" />
    <span class="cardName">{{ skin: 'More friends', hat: 'More hats', cape: 'More capes' }[what]}</span><span class="cardTag">SHOP</span>
  </button>
{/snippet}

<div id="house" class="overlay">
  <div id="houseView">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div id="houseScene" bind:this={scene} onpointerdown={panByMouse}>
      <div class="houseRoom" style="width:{roomW}px">
        <canvas bind:this={backdrop} class="houseBackdrop" aria-hidden="true"></canvas>
        {#each things as t (t.at)}
          {@const size = thingSize(t)}
          {@const drag = thingDrag(t)}
          <div
            class="houseItem" role="button" tabindex="0" data-thing={t.item}
            aria-label={t.def?.name ?? 'Mystery thing'}
            style="left:{drag.x}px;top:{drag.y}px;width:{wide(size)}px;height:{tall(size)}px;z-index:{t.def?.spot === 'under' ? 1 : 2 + Math.round(t.y * 1000)}"
            use:dragItem={drag} onkeydown={(e) => onKey(e, t, drag)}
          ><Sprite name={t.def?.sprite ?? 'room_mystery'} scale={4} class="houseArt" style="width:{size.w}px;height:{size.h}px" /></div>
        {/each}
        {#each friends as f (f.at)}
          {@const drag = friendDrag(f)}
          <div
            class="houseItem friend" class:chosen={tray === 'dress' && f.at === dressing}
            role="button" tabindex="0" data-friend={f.skin} data-at={f.at} aria-label="{skinName(f.skin)}, tap to dress up"
            style="left:{drag.x}px;top:{drag.y}px;width:{wide(friendSize)}px;height:{tall(friendSize)}px;z-index:{2 + Math.round(f.y * 1000)}"
            use:dragItem={drag} onkeydown={(e) => onKey(e, f, drag)}
          ><canvas class="houseArt" width={FRIEND_W * 3} height={FRIEND_H * 3} style="width:{friendSize.w}px;height:{friendSize.h}px" use:friendCanvas={f}></canvas></div>
        {/each}
      </div>
    </div>

    <div id="houseSign">
      {#if houses.length > 1}
        <button class="houseBtn" id="btnHousePrev" aria-label="Previous house" onclick={() => step(-1)}><Sprite name="ui_back" /></button>
        <button class="houseBtn" id="houseName" onclick={() => open(tray === 'houses' ? null : 'houses')}>
          <Sprite name="ui_house" /><span>{house.name}</span>
        </button>
        <button class="houseBtn next" id="btnHouseNext" aria-label="Next house" onclick={() => step(1)}><Sprite name="ui_back" /></button>
      {:else}
        <span class="houseBtn plain" id="houseName"><Sprite name="ui_house" /><span>{house.name}</span></span>
      {/if}
    </div>
  </div>

  <div id="houseSide">
    {#if !tray}
      <div id="houseTools">
        <button class="houseBtn" id="btnOutside" onclick={outside}><Sprite name="ui_village" scale={3} /><span>Village</span></button>
        <button class="houseBtn" id="btnThings" onclick={() => open('things')}><Sprite name="ui_sofa" scale={3} /><span>Things</span></button>
        <button class="houseBtn" id="btnFriends" onclick={() => open('friends')}><Sprite name="ui_person" scale={3} /><span>Friends</span></button>
        <button class="houseBtn" id="btnLook" onclick={() => open('look')}><Sprite name="ui_palette" scale={3} /><span>Paint</span></button>
      </div>
    {:else}
      <div id="houseTray" role="group" tabindex="-1" aria-label={{ things: 'Things', friends: 'Friends', look: 'Paint', houses: 'Your houses', dress: `Dress ${dressed ? skinName(dressed.skin) : ''}` }[tray]}>
        <div id="houseBar">
          {#if tray === 'dress' && dressed}
            <button class="houseBtn" class:sel={part === 'skin'} id="dressSkin" aria-pressed={part === 'skin'} aria-label="Skins" onclick={() => { part = 'skin'; Audio.sfx('click'); }}><Sprite name="ui_person" scale={3} /></button>
            <button class="houseBtn" class:sel={part === 'hat'} id="dressHat" aria-pressed={part === 'hat'} aria-label="Hats" onclick={() => { part = 'hat'; Audio.sfx('click'); }}><Sprite name="hat_party" scale={3} /></button>
            <button class="houseBtn" class:sel={part === 'cape'} id="dressCape" aria-pressed={part === 'cape'} aria-label="Capes" onclick={() => { part = 'cape'; Audio.sfx('click'); }}><Sprite name="cape" scale={3} /></button>
            <button class="houseBtn" id="btnRest" aria-label="Put this friend away" onclick={() => rest(dressing)}><Sprite name="ui_box" scale={3} /></button>
          {:else}
            <!-- one box that stays and changes its words, or a screen reader would not say them -->
            <div class="houseSay" role="status">
              {#if full}This house is full. Put something away first.
              {:else if picked && short}<b>{pickedName}</b><span id="houseShort"><span class="em"></span> {short} more to go</span>
              {:else if picked}<b>{pickedName}</b><span class="mmSr">picked, costs {price} emeralds</span>
              {:else}{{ things: 'Pick a thing', friends: 'Who is coming over?', look: 'Paint the room', houses: 'Your houses', dress: '' }[tray]}{/if}
            </div>
            {#if picked && !full && short}
              <button class="houseBtn play" id="btnHousePlay" onclick={play}><Sprite name="ui_play" scale={3} /><span>Play</span></button>
            {:else if picked && !full}
              <button class="houseBtn buy" id="btnHouseBuy" onclick={buy}><span>BUY</span><span class="em"></span><span>{price}</span></button>
            {/if}
          {/if}
          <button class="houseBtn" id="btnTrayClose" aria-label="Close" onclick={() => open(null)}><Sprite name="ui_close" /></button>
        </div>
        <div id="houseCards">
          {#if tray === 'things'}
            {#each cards as id (id)}
              {@const t = thingById(id)}
              {@const have = inBox(save, id)}
              {#if have || (t && THINGS.includes(t))}
                <button class="houseCard" class:have={have > 0} class:sel={picked === id} class:poor={!have && save.emeralds < (t?.cost ?? 0)} aria-pressed={picked === id} data-card={id} onclick={() => tapThing(id)}>
                  <Sprite name={t?.sprite ?? 'room_mystery'} scale={4} class="cardArt" /><span class="cardName">{t?.name ?? 'Mystery'}</span>
                  <span class="cardTag">{#if have}HAVE {have}{:else}<span class="em"></span> {t?.cost}{/if}</span>
                </button>
              {/if}
            {/each}
          {:else if tray === 'friends'}
            {#each resting as f (f.at)}
              <button class="houseCard have" data-resting={f.skin} aria-label="Resting: {skinName(f.skin)}. Bring back" onclick={() => wakeFriend(f.at)}>
                <canvas class="cardArt" width={FRIEND_W * 2} height={FRIEND_H * 2} use:friendCanvas={{ skin: f.skin, hat: f.hat, cape: f.cape }}></canvas><span class="cardName">Resting</span>
              </button>
            {/each}
            {#each wardrobe(save, 'skin') as s (s.id)}
              <button class="houseCard" data-card={s.id} onclick={() => newFriend(s.id)}>
                <canvas class="cardArt" width={FRIEND_W * 2} height={FRIEND_H * 2} use:friendCanvas={{ skin: s.id, hat: 'none', cape: 'none' }}></canvas><span class="cardName">{s.name}</span>
              </button>
            {/each}
            {@render shopCard('skin')}
          {:else if tray === 'look'}
            {#each looks as l (l.look.id)}
              <button class="houseCard" class:on={l.on} class:sel={picked === l.look.id} class:poor={!l.owned && save.emeralds < l.cost} aria-pressed={l.on || picked === l.look.id} data-card={l.look.id} onclick={() => tapLook(l.look.id, l.owned)}>
                <span class="cardPaint" style={paint(l.look)}></span><span class="cardName">{l.look.name}</span>
                <span class="cardTag">{#if l.on}ON{:else if l.owned}YOURS{:else}<span class="em"></span> {l.cost}{/if}</span>
              </button>
            {/each}
          {:else if tray === 'houses'}
            {#each houses as h (h.key)}
              <button class="houseCard" class:on={h.key === house.key} data-house={h.key} onclick={() => visit(h)}>
                <span class="cardPaint" style={paint(h.look)}><Sprite name="ui_house" scale={3} /></span><span class="cardName">{h.name}</span>
              </button>
            {/each}
          {:else if dressed}
            {#each wardrobe(save, part) as w (w.id)}
              <button class="houseCard" class:on={dressed[part] === w.id} aria-pressed={dressed[part] === w.id} data-card={w.id} onclick={() => dress(w.id)}>
                <canvas class="cardArt" width={FRIEND_W * 2} height={FRIEND_H * 2} use:friendCanvas={{ skin: dressed.skin, hat: dressed.hat, cape: dressed.cape, [part]: w.id }}></canvas><span class="cardName">{w.name}</span>
              </button>
            {/each}
            {@render shopCard(part)}
          {/if}
        </div>
      </div>
    {/if}
    {#if dragging}
      <div id="houseBox" bind:this={boxEl} class:hot={overBox}><Sprite name="ui_box" scale={5} class="boxArt" /><span>PUT AWAY</span></div>
    {/if}
  </div>
</div>
