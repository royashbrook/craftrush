# Handoff

Everything needed to pick this project up. Read this first, then `README.md`.

## What it is

Craft Rush: a Minecraft-flavoured crowd runner, built for my kids. It is live
at **craftrush.royashbrook.com** and is genuinely played, which is the single
most important fact about it. Two consequences:

- **A save is sacred.** It lives in `localStorage` under `craftrush_save_v1`,
  with daily backups under `craftrush_backups_v1` and the exact save from before
  the last restore under `craftrush_pre_restore_v1`. Nothing may destroy
  one. The only code allowed to clear the live save is the explicit RESET button
  behind a confirm.
- **No ads, ever.** That is the reason the project exists. It is on the About
  page in those words. Do not add analytics, trackers or third party embeds.

The current deployed identity is served at `/release.json` after the house-spec
migration; the release issue [#139](https://github.com/royashbrook/craftrush/issues/139)
holds the exact receipt. The v1.8 core reset
([#104](https://github.com/royashbrook/craftrush/issues/104)) retired the town,
houses, playroom, village, mine, and idle emeralds without rewriting their old
save fields. Bow Blitz and Gate Dash are direct play buttons, with no separate
mode-selection step. `main` is the deployed branch.

**The houses came back** in [#150](https://github.com/royashbrook/craftrush/issues/150),
because players kept asking for them. The reset's goal still holds: the run is the
product. The house is a place to spend emeralds, one tap away, and it earns nothing.

**The village street came back** in [#156](https://github.com/royashbrook/craftrush/issues/156),
because a house alone was not the village they missed. VILLAGE on the menu opens one
street with every house in the save, town by town, and the old villagers walking about.
House in the bar goes straight home. Another house costs emeralds. Villagers earn
nothing and ask for nothing; `home.lastCollect` and their counts are never written. The
world map, hiring and idle income stay out.

**The mine** (#158) opens from the street. Only a dig, sale or purchase changes the
save. The old depth, pick and ore count. The map, energy and timestamp fields stay
untouched. Since #162 the mine uses the same emeralds as the shop. Opening it
does not exchange anything. On sale only, count each old `mine.mineCoins` coin as
one ore point and use the original prices for known `mine.inv` entries. Pay one
emerald per point in the bag (#166), including any `mine.orePoints` left
from the old rate. Clear only the redeemed balances. Nothing changes about
how a run settles.

## The standalone deploy and old-address handoff

This repo builds and deploys the game directly. Pushing to `main` runs
`.github/workflows/deploy-site.yml`: full-history checkout, strict types, unit and
artifact browser tests, verified release identity, then deployment. `wrangler.jsonc`
owns the `craftrush.royashbrook.com` custom domain and serves `build/` as static
assets.

Full history is not optional. Missing history or tags fails release mode; it does
not produce a deployable fallback. [release.md](release.md) owns the version,
fingerprint, concurrent-deploy, notice and native-update contracts.

The companion **`royashbrook/royashbrook.com`** repo no longer builds the game.
Its `/craftrush/` page stays as a first-party save handoff because localStorage
cannot cross origins. The handoff does not retire the historical
`/craftrush/` worker or its caches before the replacement save is verified.
The old installed app is the last rescue copy and must remain reopenable,
including offline. Any later cleanup must never touch another app on the old
origin.

The old handoff must never auto-navigate. On iPhone, following its link from an
installed app opens the new origin in a Safari view, and a later Home Screen
installation gets another isolated storage container. The handoff therefore
requires a portable copy before opening the new home and tells the player to
keep the old icon until the installed replacement shows the right progress. A
fresh installed replacement surfaces `RESTORE COPIED SAVE` on its menu and uses
the existing verified import and rollback path.

Watch the deploy with `gh run list --repo royashbrook/craftrush --limit 1` and
verify the live hostname afterwards, never just the CI status.

## Run it

```sh
npm ci               # Node 22, lockfile install; also installs git hooks
npm run dev          # vite dev server, no service worker
npm test             # node unit and engine-integration tests
npm run test:e2e     # playwright, four browser/device projects, against dev
npm run test:build   # the same suite against the BUILT output. Do not skip this.
npm run art          # rebuild themes + atlas after editing art or theme data
npm run build:dev    # explicit local artifact into build/
npm run build        # strict clean/tagged production build
npm run check        # strict complete-application Svelte + TypeScript check
npm run metrics:balance # reproducible five-cohort balance matrix
```

`?theme=neon` in the browser, or `CRAFTRUSH_THEME=neon` for node, runs the
alternate theme.

## Shape

```
js/            the engine. Canvas only, touches no DOM but the one canvas.
               game, render, levelgen, encounters, combat, boss, crowd,
               config (rules + save schema), theme,
               assets, atlaskey, variants. house is every read and write
               of the houses in a save, village is who stands on the street and
               buying a house. The run never touches those two
src/           the SvelteKit app. One route, one screen stack, no URLs.
  routes/+page.svelte   boots the game, owns the stage and canvas
  App.svelte            top bar, bottom nav, the screen stack
  screens/*.svelte      one per screen
  lib/store.svelte.ts   the save, nav state, the back gesture
  lib/update.ts        bounded update discovery and explicit consent
  service-worker.ts    exact-build precache; old clients retain their modules
themes/<id>/   a theme: data JSON, art/ source PNGs, built atlas
tools/         pack-atlas, pack-themes, build-rescue, png
static/        served verbatim. themes/ and rescue.html are GENERATED here.
tests/         node tests + tests/e2e (playwright)
```

Application modules and Svelte components are strict TypeScript. Tools and tests
may remain JavaScript. Canvas owns rendering, framework-free modules own rules,
and Svelte owns screens and lifetime. [architecture.md](architecture.md) records
the preserved baseline, intentional changes and evidence limits.

## Themes are the big idea

A theme is a folder. Biomes, skins, cosmetics, mobs, the campaign, and the
expeditions are all data. `config.ts` re-exports it so every
call site is untouched, which is what makes a theme swap a folder swap.

The line to hold: **if changing it changes how the game PLAYS it is engine; if
it changes how the game LOOKS or READS it is theme.** `TUNE`, `SPEEDS`,
`CAMERAS`, the economy curves and the save schema are engine. `ENEMY_TYPES` is
theme despite reading like rules, because it is wholly declarative: `kind` is
one of chaser, archer, lobber, exploder or swooper and the engine implements
those.

`themes/neon` exists to prove it: same engine, same drawings, different world.
The whole test suite passes against it. Keep that true.

## Gotchas that cost hours

Every one of these is a real scar. The comments in the code say so too.

**No `viewport-fit=cover`.** With it, iOS pins the 844pt viewport at the top of a
912pt screen and orphans the strip at the bottom, so the nav floats above the
home indicator. Took three wrong fixes to find.

**No top-level await in the browser module graph.** `theme.js` used to fetch its data, which made
it an async module, which under code splitting changes the order chunks
evaluate in. Safari enforces that order differently from Chromium. The router's
first navigation ran before the chunk holding Svelte's helpers had initialised,
and the game died on `Ti is not a function` in production only, on the exact
devices it is played on, while four WebKit setups passed. Theme data is compiled
in now by `tools/pack-themes.mjs`. Do not reintroduce one.

**Test the built output, and test WebKit.** Both e2e projects used to be
Chromium, on a game played on an iPhone, and the suite only ever ran the dev
server. That combination shipped the bug above. `npm run test:build` and the
`safari`/`iphone` projects exist because of it.

**Reactivity is for what a screen draws.** Three separate infinite loops and one
frozen HUD came from getting this wrong. `hudState()` reuses one object per frame
on purpose, so assigning it to `$state` never looks like a change. The retired
world migration also proved why a derived read must not mutate the save. See
`docs/SVELTE_PORT.md` for the historical scars.

**Old houses are read, never repaired.** Saves hold a village in two shapes, some
of them damaged, some with things this version has never heard of. The old
`migrateWorld()` rebuilt and deleted records on every load. `js/house.ts` does the
opposite: looking writes nothing, a change writes only the thing that changed, and
anything unknown gets a stand-in on screen and keeps its stored value.
`tests/fixtures/house-saves.mjs` holds a save of every kind, six of them left by the
old versions themselves, and `tests/house.test.mjs` compares them byte for byte. Add a fixture before you change
how any of it is stored. A house record with no `style` or a hole in a list has
never passed the save schema: the whole save is refused, kept as it is, and sent to
the rescue page. That is unchanged.

**Do not rename the service worker** without leaving a tombstone at the old path.
`static/sw.js` is one: a registration whose script 404s can leave an old worker
alive forever, intercepting fetches and holding a stale cache.

**The origins are split, but cleanup still has boundaries.** On
`craftrush.royashbrook.com`, Craft Rush owns its root service worker and cache
names beginning `craftrush-`. On `royashbrook.com`, the permanent handoff page
owns only the historical `/craftrush/` scope and the same cache prefix. Never
broaden either cleanup path to neighboring origins, registrations, or caches.

**The host canonicalizes some `.html` URLs.** In particular, `rescue.html`
redirects to `/rescue`. A redirected response stored by `cache.addAll` cannot be
passed directly to a Chromium navigation's `respondWith`; use
`replayableCachedResponse` so offline rescue remains navigable.

**The rescue page must have no runtime module graph.** `static/rescue.html` is
generated by `tools/build-rescue.mjs`, which bundles and inlines everything into
one file. Bundling npm code into it is fine, the library becomes part of the
file. What it must never do is import at runtime, because it is the page a
player reaches when the app's modules already failed them. There is a test
asserting it fetches nothing external.

**The installed PWA and the browser have separate storage on iOS.** Same phone,
two different saves. The rescue page says which one you are in, and the QR
transfer exists to move progress between them. An installed app also has no
address bar, which is why `src/app.html` carries an inline watchdog that offers
a way out when the app fails to mount. This also means an origin-migration link
opened in a Safari view cannot seed a later Home Screen installation. Copy the
portable save first and restore it from inside the installed app.

**Cloudflare serves `.html` at the extensionless path.** Link to `./rescue.html`,
not `./rescue`: the bare path 404s on any plain static server including
`vite preview`.

## Conventions

**Every commit must reference an issue** (`Closes #12`, or just `#12`).
`npm install` points git at `.githooks`, and a workflow checks the same rule on
push, since a hook cannot police a commit made through the web UI. File the
issue first, including for small things.

Commit messages are prose that explains WHY. Read a few with
`git log` before writing one. No em dashes anywhere in issues or PR bodies:
there is a hook that rejects them, and it is right to.

Comments explain why, not what. Match the density around you.

## What is open

The researched product roadmap lives in `docs/NEXT.md` and is tracked by issues
#74 through #90. v1.1 delivered settlement safety and post-port cleanup
(#74, #75). v1.2 delivered gameplay agency, boss skill, visible mastery, and the
offline observer sheet (#76, #77, #78, #80). v1.3 delivered the compact
dressing-room shop (#79). v1.4 delivered shared-origin PWA/save hardening (#82).
v1.5 made standard boss fights survive strong arrivals with logarithmic surplus
damage and fixed Gate Dash's star-power discontinuity (#90). v1.6 moved the
production app to its dedicated subdomain, added the safe first-party save
handoff, and replaced event lottery with an eight-beat encounter director. Its
Plains, Forest, and Desert pilot each has a distinct run and boss identity
(#81, #95). v1.7 delivered three progress-timed Golem opportunities, accessible
CALM auto-release, persistent per-chapter records and skill badges, one compact
next target, and restrained impact feedback (#94). It also removed the duplicate
About-page version while keeping the menu as the canonical release display
(#89). v1.7.1 made the old iPhone handoff explicitly recoverable and restored
the always-visible menu wallet (#98, #99, royashbrook/royashbrook.com#9).
v1.7.2 kept semantic version stamping valid after patch release tags (#102).
v1.8 made the runner the whole product: only Play and Shop remained
in primary navigation (the house joined them again in #150, the village in #156), old side-system data
stays transferable, Bow
Blitz requires intentional fire outside CALM, crowd gains have stronger impact,
and every standard boss has at least three damage stages. v1.9 completes #112,
#113, and #114: five deterministic player cohorts now gate the release, gate
mistakes compound predictably, later choices carry follow-through hazards,
Gate Dash bosses require a held attack, and proportional boss hits remain
relevant to large crowds. Exact methods and results live in `docs/BALANCE.md`.
v1.9.1 completes #116: wider gates keep a forced lane read, and their clipped
sign panels and perspective-scaled labels remove the distant floating-text bug.
v1.9.2 through v1.10.1 are the PWA update arc (#118, #120, #126): an in-app
UPDATE READY banner instead of a surprise reload, a bridge so pages from before
the banner still take the update, and update discovery when a suspended Home
Screen app resumes; v1.9.4 and v1.10 kept gate labels readable and simplified
the mobile shell (#122, #124).

- **#100 Durable save recovery beyond one browser container.** Open by design:
  the save lives only in one browser or Home Screen container unless the player
  exports it, and removing the app, replacing the device, or storage eviction
  removes the only copy. The answer today is manual export (file, code, QR,
  the rescue page). Anything better must stay accountless and add no
  collection.
- **#64 Adopt a standard atlas format.** Deliberately deferred. Our manifest
  lacks trim, rotation, animation tags and multi page support that TexturePacker
  and Aseprite exports have. At 512x212 none of that earns its complexity. When
  it does, adopt an existing format rather than growing ours.

Ideas raised but not filed, because they may not be wanted: a save editor (the
rescue page's paste box already does it, and a friendly emerald editor is also a
friendly way for a kid to wipe a campaign), and more original 8 bit music.

## How Roy works

Worth knowing, because it will save friction.

- **Verify, do not assert.** Claiming something works without checking is the
  fastest way to lose trust here, and it has happened. Run it, load it in a
  browser, look at the bytes.
- **Say what you did not do**, and why, rather than quietly narrowing scope.
- He will push back with good technical arguments. When he is right, say so
  plainly and change course. He was right about SvelteKit, right that the build
  should have caught the Safari bug, and right that npm inside a bundle is not a
  runtime dependency.
- Terse prose. No preamble, no flattery, no restating the question.
- He runs a `/caveman` output style and other personal plugins. Those are his
  environment, not project requirements.

## The one rule

If you are about to suggest that someone clear their browser data, stop. That
destroys a save. Send them to
`https://craftrush.royashbrook.com/rescue.html` first, every time.
