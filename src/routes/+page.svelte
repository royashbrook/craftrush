<!--
  The whole game. One page, because the game has no URLs: what you are looking
  at is a screen in a stack, not a route, and the back gesture walks that stack
  from the store rather than from history entries per screen.

  Boot order matters in one non-obvious way. The save is a $state proxy created
  in the store, and the Game is handed THAT proxy rather than a plain object. So
  when a run banks emeralds or finishes a chapter, every screen showing those
  numbers updates on its own.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { pushState } from '$app/navigation';
  import { initAssets, getSprite, assetsReady } from '../../js/assets.ts';
  import { persistSave, THEME_ERROR } from '../../js/config.ts';
  import { finishRunSettlement } from '../../js/settlement.ts';
  import { checkAchievements } from '../../js/achievements.ts';
  import { updateReloadIsSafe } from '../../js/pwa-safety.ts';
  import { startUpdates, type UpdateStatus } from '../lib/update.ts';
  import { consumeMigration, takePendingToast } from '../../js/migrate.ts';
  import { Game } from '../../js/game.ts';
  import { Audio } from '../../js/audio.ts';
  import { simulationClock } from '../../js/clock.ts';
  import { SCREENS, save, nav, toast, commit, togglePause, initHistory } from '../lib/store.svelte.ts';
  import App from '../App.svelte';

  const RES_W = 430; // internal logical width; height derived from viewport aspect

  let canvas = $state<HTMLCanvasElement>();
  let stage = $state<HTMLDivElement>();
  let game = $state<Game | null>(null);
  let failed = $state('');
  let updateState = $state<UpdateStatus>('idle');
  let applyWaitingUpdate = $state(() => {});
  let checkForUpdate = $state(() => {});

  let refit = () => {};
  // The village and the house cover the whole stage, so nothing of the run is seen
  // or drawn behind them. A run that is going always wins.
  const inHouse = $derived(!!SCREENS[nav.screen].wide && (!nav.playing || nav.paused));
  $effect(() => { void inHouse; refit(); });

  function pauseGame(force?: boolean) {
    if (!game) return;
    const open = force ?? !nav.paused;
    game.releaseAction();
    game.paused = open;
    togglePause(open);
  }
  // The pause screen stops the music. However the pause ends, the run gets its own back.
  $effect(() => {
    if (nav.playing && !nav.paused && (game?.state === 'run' || game?.state === 'boss')) Audio.music(game.state);
  });

  onMount(() => {
    let stop = () => {};
    let cancelled = false;
    const updates = startUpdates(
      state => { updateState = state.status; },
      () => updateReloadIsSafe(nav) && persistSave(save),
    );
    applyWaitingUpdate = updates.apply;
    checkForUpdate = () => { void updates.check(); };

    // A save handed over from the game's old address, if there is one. Done here,
    // before assets, because adopting one means reloading: the store builds the
    // save proxy from localStorage once at module load and cannot be re-pointed
    // at a save that arrived after it. A reload is a path this app already walks
    // for updates, so it is the cheap correct answer rather than a new one.
    try {
      const moved = consumeMigration();
      if (moved?.adopted) { location.reload(); return; }
      const pending = moved?.message || takePendingToast();
      if (pending) toast(pending);
    } catch { /* never let the move stop the game from starting */ }

    (async () => {
      // the theme failing is the one error that used to render a blank page,
      // because it happens while modules are still evaluating
      if (THEME_ERROR) throw new Error(THEME_ERROR);
      await initAssets();
      if (cancelled) return;

      Audio.setEnabled(save.sound);
      Audio.setMusic(save.music !== false);
      Audio.setSfx(save.sfx !== false);

      // currency icon: bake the emerald sprite into a CSS var so name and icon agree
      try {
        const em = getSprite('emerald');
        document.documentElement.style.setProperty('--em-icon', `url(${em.frames[0].toDataURL()})`);
      } catch { /* art missing: chips just show the count */ }

      if (!canvas || !stage) throw new Error('The game surface is missing');
      const surface = stage;
      const g = new Game(canvas, save, {
        // hudState() reuses ONE object every frame to stay allocation-free, so
        // assigning that reference would never look like a change and the HUD
        // would render once and freeze. Copy it, nested boss included.
        onHud: (s) => { nav.hud = { ...s, boss: { ...s.boss } }; },
        onRunEnd: (r) => {
          const settled = finishRunSettlement(save, r);
          if (!settled.applied) return;
          nav.playing = false;
          nav.paused = false;
          nav.result = settled.result;
        },
        onTutorial: (k) => { if (k) toast(k); },
        onPause: () => { if (nav.playing) pauseGame(); },
      });

      // back-fill achievements a returning player already earned, silently
      checkAchievements(save);
      persistSave(save);

      game = g;
      const stopHistory = initHistory(pushState, () => pauseGame(true));

      const onVisibility = () => {
        if (document.hidden && (g.state === 'run' || g.state === 'boss') && !g.paused) {
          pauseGame(true);
        }
      };
      document.addEventListener('visibilitychange', onVisibility);

      function fit() {
        const vv = window.visualViewport;
        // The VISUAL viewport is the part actually on screen: it already excludes
        // browser chrome (Safari's toolbar) and tracks it sliding in and out.
        const vw = vv ? vv.width : window.innerWidth;
        const vh = vv ? vv.height : window.innerHeight;
        const phone = vw / vh <= 0.68;
        // The house and the street are wide, so they get the whole screen whichever way it
        // is turned. The run keeps its portrait column and its own resolution.
        surface.classList.toggle('fullscreen', phone || inHouse);
        surface.classList.toggle('inHouse', inHouse);
        if (phone || inHouse) {
          // CSS (100dvh) owns the size here. Pinning to the visual viewport was
          // wrong in an installed PWA: it reports the area INSIDE the safe areas,
          // so the stage stopped short of the bottom and left a band under the nav.
          surface.style.width = ''; surface.style.height = '';
        } else {
          surface.style.width = `${Math.round(vh * 0.58)}px`;
          surface.style.height = `${vh}px`;
        }
        if (inHouse) return; // leaving the house fits the canvas again
        const r = surface.getBoundingClientRect();
        const resH = Math.min(1000, Math.round(RES_W * (r.height / Math.max(1, r.width))));
        g.resize(RES_W, resH);
      }
      fit();
      // sizing a canvas empties it; the frame loop below draws again before the next paint
      refit = fit;
      window.addEventListener('resize', fit);
      window.addEventListener('orientationchange', fit);
      window.visualViewport?.addEventListener('resize', fit);
      window.visualViewport?.addEventListener('scroll', fit); // offsetTop shifts as chrome moves

      // audio needs a user gesture
      const unlock = () => { Audio.unlock(); if (g.state === 'menu' && save.sound) Audio.music('menu'); };
      document.addEventListener('pointerdown', unlock, { once: true });

      // debug/testing handle. assetsReady is here because the e2e suite runs
      // against the BUILT output too, where js/assets.js is bundled and cannot
      // be imported by path.
      window.CR = { game: g, save, nav, commit, togglePause, assetsReady };

      let raf = 0, last = performance.now();
      const clock = simulationClock();
      const frame = (now: number) => {
        const elapsed = (now - last) / 1000;
        last = now;
        clock.advance(elapsed, g.paused || Boolean(window.CR?.paused), dt => g.update(dt));
        if (!inHouse) g.render();
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);

      // Dev deliberately gets no service worker. It is the single biggest source
      // of "I edited it and nothing changed", and vite already serves fresh
      // modules. In production this is registered by hand rather than by
      // SvelteKit, so that rule lives in one visible place.
      stop = () => {
        cancelAnimationFrame(raf);
        refit = () => {};
        g.destroy();
        Audio.stopMusic();
        stopHistory();
        document.removeEventListener('visibilitychange', onVisibility);
        document.removeEventListener('pointerdown', unlock);
        window.removeEventListener('resize', fit);
        window.removeEventListener('orientationchange', fit);
        window.visualViewport?.removeEventListener('resize', fit);
        window.visualViewport?.removeEventListener('scroll', fit);
        if (window.CR?.game === g) delete window.CR;
      };
    })().catch((e) => {
      if (cancelled) return;
      failed = e.message;
      console.error(e);
    });
    return () => {
      cancelled = true;
      stop();
      updates.dispose();
      applyWaitingUpdate = () => {};
    };
  });
</script>

<div id="stage" bind:this={stage}>
  <canvas id="gameCanvas" bind:this={canvas}></canvas>
  {#if game}
    <App {game} {pauseGame} {updateState} {applyWaitingUpdate} {checkForUpdate} />
  {:else}
    <div id="loading">
      {#if failed}
        <div>
          <div id="loadFail">COULD NOT START</div>
          <div class="loadWhy">{failed}</div>
          <!-- A player whose game will not boot still has their save sitting in
               localStorage. Say so, and hand them the one page that cannot break
               the same way, instead of leaving them to clear data and lose it. -->
          <div class="loadHelp">
            Recover or copy this device’s saved data:
            <a href="./rescue.html">rescue page</a>
          </div>
        </div>
      {:else}
        LOADING…
      {/if}
    </div>
  {/if}
</div>
