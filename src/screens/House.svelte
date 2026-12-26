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
  import { save, nav, commit, go } from '../lib/store.svelte.ts';
  import { Audio } from '../../js/audio.ts';
  import { getSprite } from '../../js/assets.ts';
  import {
    THINGS, addFriend, bringFriendBack, buyThing, currentHouse, dressFriend, friendsAway, friendsIn,
    goToHouse, houseFull, inBox, listHouses, looksFor, moveFriend, moveThing, placeThing, putFriendAway,
    putThingAway, roomLayout, setLook, strangeThings, thingById, thingsIn, villagersWaiting, wardrobe,
    type Friend, type HouseRef, type Part, type PlacedFriend, type PlacedThing,
  } from '../../js/house.ts';
  import { FRIEND_H, FRIEND_W, drawFriend, drawRoom, type Pose } from '../lib/roomart.ts';
  import { dragItem, type DragParams } from '../lib/dragItem.ts';
  import Sprite from '../lib/Sprite.svelte';

  type Tray = 'things' | 'friends' | 'look' | 'houses' | 'dress';

  const houses = $derived(listHouses(save));
  const house = $derived(currentHouse(save, houses));
  const things = $derived(thingsIn(save, house));
  const friends = $derived(friendsIn(save, house));
  const resting = $derived(friendsAway(save));
  const looks = $derived(looksFor(save, house));
  const villagers = $derived(villagersWaiting(save));

  let tray = $state<Tray | null>(null);
  let picked = $state('');                       // a card that has a price, waiting for the green button
  let dressing = $state<PlacedFriend['at']>(0);
  let part = $state<Part>('hat');
  let full = $state(false);                      // they tried to add to a house with no room left
  let dragging = $state(false);
  let overBox = $state(false);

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

  /** Fingers scroll the room by themselves; a mouse needs a hand. */
  function mousePan(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !scene) return;
    const el = scene, from = e.clientX, was = el.scrollLeft;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => { el.scrollLeft = was - (m.clientX - from); };
    const stop = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', stop); el.removeEventListener('pointercancel', stop); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
  }

  const wide = (item: { w: number }) => Math.max(44, item.w);
  const tall = (item: { h: number }) => Math.max(44, item.h);
  const thingSize = (t: PlacedThing) => {
    const h = (t.def?.size ?? 44) * unit;
    const art = getSprite(t.def?.sprite ?? 'room_mystery');
    return { w: h * art.w / art.h, h };
  };
  const friendSize = $derived({ w: FRIEND_W * unit, h: FRIEND_H * unit });

  /** Keep all of an item in the room, so nothing can be pushed out of reach. */
  function fit(size: { w: number; h: number }, x: number, y: number) {
    const half = wide(size) / 2, h = Math.min(tall(size), viewH);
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
    if (putThingAway(save, house, t.at)) { commit(); Audio.sfx('pop'); }
  }
  function rest(at: PlacedFriend['at']) {
    if (!putFriendAway(save, house, at)) return;
    commit(); Audio.sfx('pop');
    if (tray === 'dress') tray = null;   // the list has moved up by one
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
  function open(next: Tray | null) {
    Audio.sfx('click');
    tray = next; picked = ''; full = false;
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
      if (placeThing(save, house, id, at.x, at.y)) { commit(); Audio.sfx('pop'); } else { full = true; Audio.sfx('gate_bad'); }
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
    picked = '';                           // a second quick tap must not buy a second one
  }

  function callFriend(done: boolean) {
    full = !done;
    if (done) commit();
    Audio.sfx(done ? 'powerup' : 'gate_bad');
  }
  const newFriend = (skin: string) => { const at = here(); callFriend(addFriend(save, house, skin, at.x, at.y)); };
  const wakeFriend = (i: number) => { const at = here(); callFriend(bringFriendBack(save, house, i, at.x, at.y)); };

  function dress(id: string) {
    moved(dressing, dressFriend(save, house, dressing, part, id));
    commit(); Audio.sfx('click');
  }

  function visit(ref: HouseRef) {
    goToHouse(save, ref); commit();
    open(null);
    if (scene) scene.scrollLeft = 0;
  }
  const step = (by: number) => visit(houses[(houses.findIndex((h) => h.key === house.key) + by + houses.length) % houses.length]);

  function play() { Audio.sfx('click'); go(nav.playing ? 'pause' : 'menu'); }

  const paint = (l: { wall: string; trim: string; floor: string }) =>
    `background:linear-gradient(${l.wall} 0 56%, ${l.trim} 56% 62%, ${l.floor} 62%)`;
</script>

<div id="house" class="overlay" class:trayOpen={!!tray}>
  <div id="houseView">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div id="houseScene" bind:this={scene} onpointerdown={mousePan}>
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
            role="button" tabindex="0" data-friend={f.skin} aria-label="Friend, tap to dress up"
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
    {#if villagers > 0}
      <div id="houseVillagers">Your villagers are on their way back!</div>
    {/if}
  </div>

  <div id="houseSide">
    {#if !tray}
      <div id="houseTools">
        <button class="houseBtn" id="btnThings" onclick={() => open('things')}><Sprite name="ui_sofa" scale={3} /><span>Things</span></button>
        <button class="houseBtn" id="btnFriends" onclick={() => open('friends')}><Sprite name="ui_person" scale={3} /><span>Friends</span></button>
        <button class="houseBtn" id="btnLook" onclick={() => open('look')}><Sprite name="ui_palette" scale={3} /><span>Paint</span></button>
      </div>
    {:else}
      <div id="houseTray">
        <div id="houseBar">
          {#if tray === 'dress' && dressed}
            <button class="houseBtn" class:sel={part === 'skin'} id="dressSkin" aria-label="Skins" onclick={() => { part = 'skin'; Audio.sfx('click'); }}><Sprite name="ui_person" scale={3} /></button>
            <button class="houseBtn" class:sel={part === 'hat'} id="dressHat" aria-label="Hats" onclick={() => { part = 'hat'; Audio.sfx('click'); }}><Sprite name="hat_party" scale={3} /></button>
            <button class="houseBtn" class:sel={part === 'cape'} id="dressCape" aria-label="Capes" onclick={() => { part = 'cape'; Audio.sfx('click'); }}><Sprite name="cape" scale={3} /></button>
            <button class="houseBtn" id="btnRest" aria-label="Put this friend away" onclick={() => rest(dressing)}><Sprite name="ui_box" scale={3} /></button>
          {:else if full}
            <div class="houseSay" role="status">This house is full. Put something away first.</div>
          {:else if picked && short}
            <div class="houseSay" id="houseShort" role="status"><b>{pickedName}</b><span><span class="em"></span> {short} more to go</span></div>
            <button class="houseBtn play" id="btnHousePlay" onclick={play}><Sprite name="ui_play" scale={3} /><span>Play</span></button>
          {:else if picked}
            <div class="houseSay" role="status"><b>{pickedName}</b></div>
            <button class="houseBtn buy" id="btnHouseBuy" onclick={buy}><span>BUY</span><span class="em"></span><span>{price}</span></button>
          {:else}
            <div class="houseSay">{{ things: 'Pick a thing', friends: 'Who is coming over?', look: 'Paint the room', houses: 'Your houses', dress: '' }[tray]}</div>
          {/if}
          <button class="houseBtn" id="btnTrayClose" aria-label="Close" onclick={() => open(null)}><Sprite name="ui_close" /></button>
        </div>
        <div id="houseCards">
          {#if tray === 'things'}
            {#each strangeThings(save) as id (id)}
              <button class="houseCard have" data-card={id} onclick={() => tapThing(id)}>
                <Sprite name="room_mystery" scale={4} class="cardArt" /><span class="cardName">Mystery</span><span class="cardTag">HAVE {inBox(save, id)}</span>
              </button>
            {/each}
            {#each THINGS as t (t.id)}
              {@const have = inBox(save, t.id)}
              <button class="houseCard" class:have={have > 0} class:sel={picked === t.id} class:poor={!have && save.emeralds < t.cost} data-card={t.id} onclick={() => tapThing(t.id)}>
                <Sprite name={t.sprite} scale={4} class="cardArt" /><span class="cardName">{t.name}</span>
                <span class="cardTag">{#if have}HAVE {have}{:else}<span class="em"></span> {t.cost}{/if}</span>
              </button>
            {/each}
          {:else if tray === 'friends'}
            {#each resting as f (f.at)}
              <button class="houseCard have" data-resting={f.skin} aria-label="Bring this friend back" onclick={() => wakeFriend(f.at)}>
                <canvas class="cardArt" width={FRIEND_W * 2} height={FRIEND_H * 2} use:friendCanvas={{ skin: f.skin, hat: f.hat, cape: f.cape }}></canvas><span class="cardName">Resting</span>
              </button>
            {/each}
            {#each wardrobe(save, 'skin') as s (s.id)}
              <button class="houseCard" data-card={s.id} onclick={() => newFriend(s.id)}>
                <canvas class="cardArt" width={FRIEND_W * 2} height={FRIEND_H * 2} use:friendCanvas={{ skin: s.id, hat: 'none', cape: 'none' }}></canvas><span class="cardName">{s.name}</span>
              </button>
            {/each}
          {:else if tray === 'look'}
            {#each looks as l (l.look.id)}
              <button class="houseCard" class:on={l.on} class:sel={picked === l.look.id} class:poor={!l.owned && save.emeralds < l.cost} data-card={l.look.id} onclick={() => tapLook(l.look.id, l.owned)}>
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
              <button class="houseCard" class:on={dressed[part] === w.id} data-card={w.id} onclick={() => dress(w.id)}>
                <canvas class="cardArt" width={FRIEND_W * 2} height={FRIEND_H * 2} use:friendCanvas={{ skin: dressed.skin, hat: dressed.hat, cape: dressed.cape, [part]: w.id }}></canvas><span class="cardName">{w.name}</span>
              </button>
            {/each}
          {/if}
        </div>
      </div>
    {/if}
    {#if dragging}
      <div id="houseBox" bind:this={boxEl} class:hot={overBox}><Sprite name="ui_box" scale={5} class="boxArt" /><span>PUT AWAY</span></div>
    {/if}
  </div>
</div>
