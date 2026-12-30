# architecture and house-spec migration

Scope: [#139](https://github.com/royashbrook/craftrush/issues/139). The baseline is
`2aac84666806238febac53f6e701bef8f1e16b2d` (displayed 1.10.6). This document describes
the candidate, not an advance claim that it has shipped. The issue owns the final
exact-head checks and production receipt. Security scanning is a separate pass.

Maturity target: the house **1.0 release floor** for an established offline-capable
game, adopted here as the next **1.11** milestone. Profile: a single-player Canvas
arcade game with a SvelteKit static shell, local saves and optional installation.
No server, multiplayer, account, remote-save service or new rendering engine is
needed for this profile.

## boundaries

SvelteKit supplies one prerendered route, asset paths and the worker's generated
file list. There is no application server. Svelte owns the screen stack, semantic
controls, reactive save/HUD and mount lifetime. Vite bundles strict TypeScript.
Canvas remains the renderer: making each runner a reactive component would add a
second entity representation without solving a measured problem.

`js/game.ts` composes framework-free rule modules with declared `this: Game`
contracts. Theme JSON is compiled once into a typed module, not fetched during
module evaluation. `types/craftrush.d.ts` describes save, theme, entity and event
boundaries. Tests and build tools remain JavaScript. `npm run check` covers the
whole app with strict checking; no unchecked-JS application island remains.

`src/routes/+page.svelte` owns one game, RAF, input/history bindings, resize and
visibility listeners. Unmount destroys the game, removes bindings, cancels RAF,
stops the music scheduler and disposes update work. Audio uses one reusable
AudioContext; short effects end themselves, music uses audio time, not RAF time.
Visibility pauses a running game and clears held actions.

The shell passes fixed **1/60-second ticks** to the unchanged engine. This is the
rate used by the pre-existing balance fixtures. Render cadence does not change the
number of simulation steps. At most three ticks run per frame (50 ms, the previous
catch-up ceiling); excess elapsed time is dropped. Pausing clears partial ticks.
Rendering currently draws the latest state without interpolation. This is not a
claim of improved frame rate or a complete deterministic replay system: inputs
arrive on browser events and some visual effects still use randomness.

## a paused run

A run stays paused for as long as the player looks around: the shop, the house, the street,
the mine and the settings all open over it. While one is paused, the pause screen stands
where the menu does. `go('menu')` in `src/lib/store.svelte.ts` is the one place that says so,
so Play in the bar, the green Play buttons and the back gesture all end on RESUME, and no
screen has to know about it. The back gesture stays on the pause screen instead of closing the
game with the run in it. A new run takes GIVE UP first. Apart from that, only what replaces
the whole save ends a paused run, by loading the game again: a reset, a loaded code or a restored
backup. `tests/e2e/pause-return.spec.mjs` walks every way out and back.

The back gesture is heard through one spare history entry. Back on the idle menu uses it up, so
that the next one can close the game. It is added again as soon as a run starts or another screen
opens, and there is never more than one.

## the house

The house ([#150](https://github.com/royashbrook/craftrush/issues/150)) sits beside
the run and shares only the save and the art. `js/house.ts` owns every read and
write of it and is tested in node. `src/screens/House.svelte` draws it,
`src/lib/roomart.ts` paints the room and the friends, and `src/lib/dragItem.ts`
moves a node and reports where it was dropped. Names, prices and paint are theme
data in `themes/<id>/house.json`.

An old save can hold `world.towns.<id>.houses[]`, the older flat `playmates`,
`decor` and `roomTier`, or both. All of them are listed as houses, and each is
changed where it already is, so an older copy of the game still understands the
save. There is no migration. A town's id never changes, even when its name does.

- **Reading never writes.** The free first house is worked out on the fly and is
  stored the first time something in it changes.
- **Three new keys**, all optional: `lastHouse` is the house they were last in,
  `friendsAway` holds friends who were put away, dressed as they were, and `hadPlayroom`
  says that the old flat playroom was theirs. An emptied playroom looks just like one that
  nobody ever used, so this is stored when they go in to it, leave it or change something in
  it, always together with `lastHouse`. A playroom emptied by the old July versions themselves
  has no such sign. It counts as never used, and its owner has the furnished house. The old
  pointer (`world.town`, `world.house`) is only read, because it also says where a
  friend in `world.carry` is waiting. That friend moves in when first touched.
- **Adding stops** at 100 things and 24 friends in a house, which is under 16 KB of
  the 1 MiB a save may be. A fuller old house still shows everything.
- The room scrolls with the browser's own sideways scrolling. The house is the one
  screen that takes the whole window; the run keeps its portrait column and its
  canvas size. The run's canvas is hidden and not drawn while the house is open,
  and is drawn again before the first frame after leaving it.
- `src/lib/taps.ts` keeps one tap to one thing. When a tap swaps what is under the
  finger, neither that tap's own click nor a second quick tap on the same spot may
  press what has just arrived there. Each ignored tap starts the wait again.
  Call `screenChanged()` wherever a tap does that.
- Fingers have their own tests, `tests/e2e/house.touch.spec.mjs`. They send real
  touches, which only Chromium allows, so WebKit covers taps and mouse drags.

## the village street

The street ([#156](https://github.com/royashbrook/craftrush/issues/156)) is the way in to
the houses. `js/village.ts` works out who and what stands on it, and is tested in node.
`src/screens/Village.svelte` lays it out, `src/lib/streetart.ts` paints it and
`src/lib/stroll.ts` walks one villager. Roofs, trees, colours and villagers' clothes are
theme data in `themes/<id>/house.json`.

- **Two ways in, one tap each.** VILLAGE on the menu is the street, House in the bar is home.
  In the house, Village goes out again, and so does Back for someone who came in by the door.
- **One write.** `buyHouse` adds the house and takes the emeralds, then the save is stored
  once. The free first house is stored just before the new one if it never was, or the new
  one would take its place. The record is the one the old village wrote. If the new house
  would come before the one they live in, which only happens to an old playroom, the same
  write says where they live. Going in to
  another house remembers it in `lastHouse`, as the arrows do; going in to the same one
  writes nothing.
- **Who is out.** Up to eight villagers a town, one of every kind first, and the sign gives the
  real number. A kind this version does not know is drawn as a neighbour. Crews from before
  there were towns belong to the first town. With no villagers at all, one neighbour is
  drawn and nothing is stored.
- **One limit from an older version.** v1.7.2 folds a flat playroom into the first house of the
  first town. A house bought by someone who has only that playroom is that first house, so
  going back to v1.7.2 would show the playroom in its place, without what was put in the new
  house. Every other town house is safe.
- **Where it opens.** Home in the middle. With a plot next door, `streetStart` goes as much
  further along as shows more of its board, while all of the house stays in sight. So a
  new player on an upright phone sees a whole house, and beside it a plus and a price.
- **Whole words.** A price cut off by the side of the screen reads as a smaller one, so
  `src/lib/whole.ts` hides a price or a town's sign while any of it is cut off or behind a
  button. The price starts under the plus, on the side of the board that a phone shows.
- **One finger.** iOS sends a click after two fingers on the same thing, as when a child
  tries to zoom. `src/lib/oneFinger.ts` lets no click on the street count once a second
  finger has joined the first. It is only for the street: in a run, one finger holds and
  another may press.
- **Tiles.** Each house is a small canvas of its own, drawn when the street opens or changes
  and not again. `streetSize` keeps a tile a whole number of screen pixels wide, or thin
  seams show between them.
- **Walking.** The browser's own animations move the villagers. There is no frame loop, nobody
  walks off screen, and with reduced motion nobody walks at all.
- The street uses `src/lib/panByMouse.ts` like the house: fingers scroll it themselves, a mouse
  has to be helped.
- Double tap tests hold the page's clock (`tests/support/held-clock.mjs`), so a busy machine
  cannot change how far apart two taps were.

## preservation and deliberate changes

`tests/runtime-parity.test.mjs` reads the actual old Git objects and compares
executable syntax after type erasure and import-suffix normalization for fifteen
engine modules. Two reviewed differences are written into the test: the bounded
victory fountain, and which drawings `variants` packs now that the house and the
village are back.
A changed-speed mutant proves the comparator sees rule changes.
It does not certify browser paint or timing. The existing engine completion,
five-cohort balance, chapter/mastery and two-mode fixtures remain separate checks.

Intentional exceptions to the mechanical port:

- Asset URLs lose the duplicate slash that made both original built boot/art
  tests fail. The sprites, atlas inputs, theme data and rules are unchanged.
- The fixed shell clock makes 30/60/120-Hz presentations feed the same 60-Hz
  simulation trace. Clock tests cover stall/paused time; real-game traces cover
  steering, fire, position, worth, rewards and mastery for the chosen scenario.
- Settlement writes a daily backup only after persistence explicitly succeeds.
- Persistence refuses corrupt/unreadable storage, stale-tab overwrites and
  unverifiable writes. A visible warning offers export/rescue instead of silently
  claiming success. Unrelated keys and opaque retired progress are preserved.
- Import/reset/clipboard/QR flows report actual results. Rescue cannot interpret
  a failed read as permission to replace the save. Exact pre-restore bytes must
  be written and read back in a separate rollback slot first.
  A successful import/reset retires the outgoing page's save authority before
  reload, including daily backup writes. QR and copy export the same current
  in-memory progress, even when browser storage has refused its latest write.
- Pausing replaces the run HUD with shell chrome, rather than overlapping two
  wallets and the level/version labels. Help remains accessible after first-run
  coaching; install advice is conditional on browser capability and install state.
- The release coordinator and worker adopt the consent/identity/cache-retention
  rules documented in [release.md](release.md). Save keys, manifest identity,
  origin and worker URL do not change.
  The old capability-timeout install helper is removed: the new worker never
  decides to activate merely because no page answered in time. The page still
  answers the deployed worker's V2 messages. Native legacy upgrade and worker
  install/activation tests replace the obsolete timeout-helper unit cases.

## storage limits, not guarantees

The live slot remains `craftrush_save_v1`. The daily list and pre-restore slot
remain independent. Persist checks the last observed raw string immediately
before writing, so an observed stale tab refuses to overwrite a newer save.
LocalStorage is not a transactional compare-and-swap between processes; the code
does not promise atomic arbitration of simultaneous writes. Storage denial,
quota and eviction are browser constraints. Explicit export is still necessary
for a durable copy outside one browser container ([#100](https://github.com/royashbrook/craftrush/issues/100)).

Portable `cr1` codes keep both raw and compressed compatibility. Decoded UTF-8
data is capped at 1 MiB, including retired world data; encoded input has the
corresponding base64 bound. Consumption stops at the first chunk crossing the
limit, cancels the reader and has a five-second deadline. The cap bounds retained
output, not the native decompressor's individual chunk allocation. A 476,862-byte
legacy-world fixture round-trips exactly. Raw JSON export remains available when
a save is too large for QR transport; no save is truncated to fit.

## acceptance evidence

Use [release.md](release.md) for commands. The release issue records exact counts,
build identity and hosted/live outcomes; none are inferred from this checklist.

| area | instrument and limit |
|---|---|
| rules/types | strict Svelte/TS, pinned executable comparator, existing balance and full-run fixtures; not proof of every procedural seed |
| lifecycle/input | built Chromium/WebKit touch, release/cancel, pause, background, rotation, reduced motion and teardown checks |
| data | old/corrupt/blocked/quota/stale fixtures; real settings/reset/import controls; no cloud recovery added |
| updates/offline | native pinned legacy-to-candidate install, consent, second held client, old module hash, retirement, origin denial, rescue/notices; not physical airplane-mode evidence |
| layout/art | existing art/token and viewport tests plus direct visual inspection; no phone screenshot supplied for this candidate yet |
| privacy/rights | runtime notice inventory, exact served bytes and first-party request/cookie checks; not a security scan |
| product | representative real-control playthrough distinct from deterministic completion tests; no new child playtest claimed |

The atlas-format expansion in [#64](https://github.com/royashbrook/craftrush/issues/64)
and cross-container recovery in #100 are separate product decisions, not hidden
unfinished TypeScript work. A separate security scan follows this migration.
