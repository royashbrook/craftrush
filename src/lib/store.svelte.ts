// The one place UI state lives.
//
// The save is a $state proxy and the SAME object the engine was handed, so when
// a run banks emeralds or finishes a chapter the screens showing those numbers
// update on their own. That is the point of the port: the old code had a
// `refresh` hook that every screen entry had to remember to call, and forgetting
// it was the recurring bug (stale prices after a back, blank tabs). There is
// nothing left to forget.
import { untrack } from 'svelte';
import { loadSave, persistSave } from '../../js/config.ts';
import type { Save, HudState, RunResult } from '../../types/craftrush.js';
import type { ACHIEVEMENTS } from '../../js/achievements.ts';

export type Screen = 'menu' | 'pause' | 'shop' | 'village' | 'mine' | 'house' | 'more' | 'about' | 'goals' | 'settings' | 'help' | 'install';
export type ShopCategory = 'skin' | 'cape' | 'hat' | 'trail' | 'pet';
export type { UpdateStatus as UpdateState } from './update.ts';
type Achievement = (typeof ACHIEVEMENTS)[number];
interface Navigation {
  screen: Screen;
  stack: Screen[];
  playing: boolean;
  paused: boolean;
  toast: string | null;
  result: RunResult | null;
  achPop: Achievement | null;
  hud: HudState | null;
  shopCategory: ShopCategory;
  restoreIntent: boolean;
}
interface ScreenDefinition {
  tab?: 'play' | 'shop' | 'house' | 'settings';
  title: string;
  parent?: Screen;
  /** takes the whole window, bar and all, where the others keep the run's column */
  wide?: boolean;
}

export const save = $state<Save>(loadSave());

/** Write to localStorage. Reads are reactive; saving is deliberate. */
export function commit() {
  return persistSave(save);
}

/**
 * Which screen is showing, and how you got there.
 *
 * `stack` is the trail of screens behind the current one, so BACK works
 * everywhere without any screen knowing who opened it. A tab switch clears it,
 * because a tab is a fresh start rather than a step deeper.
 */
export const nav = $state<Navigation>({
  screen: 'menu',
  stack: [],
  playing: false,     // a run is on: chrome hides, canvas takes the screen
  paused: false,
  toast: null,        // tutorial line, or null
  result: null,       // the run that just ended, or null
  achPop: null,       // achievement just earned, or null
  hud: null,          // the engine pushes run state here every frame
  shopCategory: 'skin', // transient dressing-room tab; never part of the save
  restoreIntent: false, // focus Save & Data when clipboard recovery needs manual paste
});

/** What each screen is: which tab owns it, what the bar says, who it sits under. */
export const SCREENS: Record<Screen, ScreenDefinition> = {
  menu:      { tab: 'play',  title: 'CraftRush' },
  // Pause is a screen, not a flag. That is what lets you step from a paused run
  // into the shop and have BACK bring you back to the pause menu rather than
  // dumping you out of the run.
  pause:     { tab: 'play',  title: 'Paused' },
  shop:      { tab: 'shop',  title: 'Skins & Shop' },
  village:   { tab: 'house', title: 'My Village', wide: true },
  mine:      { tab: 'house', title: 'Mine', parent: 'village', wide: true },
  house:     { tab: 'house', title: 'My House', wide: true },
  more:      { tab: 'settings', title: 'Settings' },
  about:     { tab: 'settings', title: 'About', parent: 'more' },
  goals:     { tab: 'settings', title: 'Goals', parent: 'more' },
  settings:  { tab: 'settings', title: 'Save & Data', parent: 'more' },
  help:      { tab: 'settings', title: 'How to Play', parent: 'more' },
  install:   { tab: 'settings', title: 'Add to Home Screen', parent: 'more' },
};

/**
 * Navigate. `push` remembers where you came from so BACK can return there.
 *
 * A screen with a parent always pushes. Passing `push: true` explicitly forces
 * it even when the target has no parent, which is how stepping from a paused
 * run into the shop still comes back to the pause menu.
 *
 * A paused run has the pause screen where the menu would be. The menu cannot
 * resume a run, and a new one started there would end the paused one unasked.
 */
export function go(screen: Screen, { push }: { push?: boolean } = {}) {
  if (screen === 'menu' && nav.playing && nav.paused) screen = 'pause';
  if (screen === nav.screen) return;
  const def = SCREENS[screen] || {};
  if (push === true || (push !== false && def.parent)) nav.stack = [...nav.stack, nav.screen];
  else nav.stack = [];
  nav.screen = screen;
}

export function back() {
  if (nav.stack.length) {
    const prev = nav.stack[nav.stack.length - 1];
    nav.stack = nav.stack.slice(0, -1);
    nav.screen = prev;
    return true;
  }
  const parent = (SCREENS[nav.screen] || {}).parent;
  if (parent) { nav.screen = parent; return true; }
  return false;
}

export const canGoBack = () => nav.stack.length > 0 || !!(SCREENS[nav.screen] || {}).parent;

/** Show a tutorial line. Passing null clears it. */
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string | null) {
  clearTimeout(toastTimer);
  nav.toast = text;
  if (text) toastTimer = setTimeout(() => { nav.toast = null; }, 3500);
}

/**
 * Open or close the pause menu.
 *
 * Pausing remembers which screen you were on so resuming puts you back, and
 * stepping from a paused run into the shop leaves the run suspended underneath.
 */
let beforePause: Screen = 'menu';
export function togglePause(force?: boolean) {
  const open = force ?? !nav.paused;
  if (open) {
    if (!nav.paused) beforePause = nav.screen;
    nav.paused = true;
    nav.screen = 'pause';
    nav.stack = [];
  } else {
    nav.paused = false;
    nav.screen = beforePause;
    nav.stack = [];   // Escape can end the pause from the shop: no step back to the pause screen is left for after the run
  }
}

/**
 * Make the system back gesture walk the screen stack.
 *
 * On Android an installed PWA gets a real back button, and without this it
 * closes the game instead of stepping up a screen, which is a horrible surprise
 * mid-play. Rather than mirror the whole stack into history, we keep exactly one
 * spare entry armed: a back gesture pops it, we handle it and re-arm. When there
 * is nothing left to go back to we do NOT re-arm, so the next back really does
 * leave the app, which is what someone at the menu expects.
 *
 * That uses the spare entry up, so it is armed again as soon as there is something to
 * come back to: a run, or any screen but the menu. Otherwise the next back would close
 * the game with the run in it. There is never more than the one.
 */
export function initHistory(pushState: (url: string, state: { cr: boolean }) => void, pauseRun = () => togglePause(true)) {
  if (typeof window === 'undefined') return () => {};
  // SvelteKit owns the history stack, so the shallow-routing pushState from
  // $app/navigation is passed in rather than calling history.pushState directly,
  // which the router warns about and would eventually fight us over.
  // Keep a migration fragment if the pre-boot inbox write failed. That fragment
  // is the only remaining copy on this origin, and an ordinary shallow-history
  // arm must not consume it before a reload can retry.
  let armed = false;
  const arm = () => {
    if (armed) return;
    armed = true;
    pushState(window.location.hash || '', { cr: true });
  };
  arm();
  // Browsers may skip an entry that no tap led to. An effect runs before the tap that
  // caused it is over, so this one is added in time.
  const stopArming = $effect.root(() => {
    $effect(() => { if (nav.playing || nav.screen !== 'menu') untrack(arm); });
  });
  const onPopState = () => {
    armed = false;
    // mid-run, back means "wait, stop" rather than "go somewhere"
    if (nav.playing && !nav.paused) { pauseRun(); arm(); return; }
    if (back()) { arm(); return; }
    if (nav.screen !== 'menu') { go('menu', { push: false }); arm(); return; }   // or stay on the pause screen
    // at the menu with nothing behind it: let the gesture close the app
  };
  window.addEventListener('popstate', onPopState);
  return () => { stopArming(); window.removeEventListener('popstate', onPopState); };
}
