# v-surfer perf ledger

Branch `perf/sweep`, from `bde930f` (css-mode scroll-render fix, kept as part of the baseline).

## Harness (same for every row)

- **SSR**: `scratchpad/ab.mjs` → `ssr-variant.mjs`, one fresh Node process per variant × workload, order rotated per round, 6 rounds; metric = median of per-process medians (ms per `renderToString`), min shown for reference. Noise band ≈ ±5%.
  - `lobby` 10 `<Surfer>` × 14 tiles, cssMode · `lobbyJs` same, no cssMode · `many` 300 × 3 · `long` 1 × 2000. Tile = `a > img + span`.
  - Variants: `base` = the `bde930f` build, frozen in `node_modules/.perf/base`; `cur` = the working tree build.
  - HTML must stay byte-identical to `base` (bytes column).
- **Client**: `node_modules/.perf/bench/client-versions.mjs` (copy of `test/perf/versions.bench.mjs`), headless Chromium, 60 slides; min of 3 passes of median-of-5.
- **Profile**: `node --cpu-prof --cpu-prof-interval 50` on `ssr-variant.mjs <v> many`, inclusive time by function.

## Baseline (row 0)

| metric (ms) | base (`bde930f`) | 1.0.0 | plain flex scroller (floor) |
| --- | --- | --- | --- |
| SSR lobby | 0.791 | 0.735 | 0.136 |
| SSR lobbyJs | 0.781 | 0.731 | 0.135 |
| SSR many (300 × 3) | 13.77 | 12.62 | 0.98 |
| SSR long (1 × 2000) | 6.36 | 6.32 | 2.03 |
| client mount / drag / nav | 16.5 / 35.2 / 21.2 | 16.1 / 44.2 / 25.4 | — |
| client coverflow drag | 93.5 | 165.0 | — |

Cross-version: SSR flat across 1.0.0 → 1.11.1 for one 200-slide `<Surfer>` (±10%); client drag/nav −20% since 1.9.0. Per-`<Surfer>` SSR cost is ~7–8% above 1.0.0 (lobby, many); per-slide is level.

Profile (base, `many`): GC 27% self · Surfer `setup` 35% inclusive, of which `useSurferHost` 22.4% (15.5% self) · `createEngine` 2.1% · `pushSlides` 2.1% · host `on` 1.7%. ≈ 46 µs per `<Surfer>` vs ≈ 3.3 µs per plain rail.

Target (proposed, user to confirm): per-`<Surfer>` SSR cost well below 1.0.0 (lobby, many), per-slide cost down, no client regression, identical markup.

## Iterations

SSR in ms per render (median). Each cell is `before → after (Δ)` from **one** A/B run, where `before` is the `base` build measured in that same run, so the machine state is the same on both sides. Noise band ≈ ±5%.

| # | change | lobby | lobbyJs | many (300 × 3) | long (1 × 2000) | client drag | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | baseline (`bde930f`) | 0.791 | 0.781 | 13.77 | 6.36 | 35.2 | — |
| 1 | one bus tap instead of 47 forwarders | 0.801 → 0.764 (**−4.6%**) | 0.848 → 0.757 (**−10.8%**) | 13.87 → 12.62 (**−9.0%**) | 6.36 → 6.41 (+0.9%, noise) | 35.6 → 35.3 (−1%, noise) | **keep** |
| 1b | same, confirmation run (10 rounds) | 0.867 → 0.829 (**−4.4%**) | — | 15.11 → 13.79 (**−8.7%**) | — | — | confirms 1 |
| 2 | host returns its core object, no `{...core}` copy | 0.756 → 0.686 (**−9.3%**) | — | 13.32 → 10.65 (**−20.0%**) | — | — | **keep** |
| 2b | same, confirmation run (machine loaded: medians ±20–65%) | 0.794 → 0.738 (−7.0%) · min 0.668 → 0.597 (**−10.6%**) | 0.833 → 0.729 (−12.6%) · min 0.646 → 0.616 (−4.6%) | 14.62 → 11.89 (−18.6%) · min 11.05 → 9.06 (**−18.0%**) | 7.30 → 7.49 (noise) · min 5.09 → 4.82 (−5.3%) | — | confirms 2 |
| 3 | host computeds built on first read | 0.673 → 0.684 (+1.6%, noise) | 0.681 → 0.676 (−0.7%, noise) | 10.69 → 10.34 (−3.3%, noise) | 6.23 → 6.35 (+1.9%, noise) | — | **revert** — inside noise once row 2 removed the copy; **defer**: saves 17 `ComputedRefImpl` per `<Surfer>` on the client (memory, mount) — pays with hundreds of `<Surfer>` per page |
| 4 | no `default: undefined` on 30 non-Boolean `<Surfer>` props | 0.668 → 0.666 (−0.2%, noise) | 0.669 → 0.663 (−0.8%, noise) | 10.44 → 10.44 (0.0%) | 6.30 → 6.27 (−0.4%, noise) | — | **revert** — `initProps` cost is the ~70 declared props themselves, not their defaults |
| 5 | `<Surfer>` hands the host one params reader, not 54 getters | 0.683 → 0.636 (**−6.9%**) | 0.673 → 0.628 (**−6.6%**) | 10.64 → 9.63 (**−9.5%**) | 6.38 → 6.50 (+2.0%, noise) | — | **keep** |
| 5b | same, confirmation run | 0.679 → 0.643 (**−5.3%**) | — | 10.80 → 9.24 (**−14.4%**) | — | — | confirms 5 |
| **Σ 1–5** | **cumulative: `base` → row 5** (same run, with 1.0.0 for reference) | 0.787 → 0.639 (**−18.8%**) · 1.0.0: 0.746 | 0.810 → 0.631 (**−22.1%**) · 1.0.0: 0.734 | 14.05 → 9.30 (**−33.8%**) · 1.0.0: 12.84 | 6.40 → 6.54 (+2.1%, noise) · 1.0.0: 6.30 | 35.1 → 35.1 (0%) · nav 21.0 → 21.4 · coverflow 93.9 → 93.5 | per-`<Surfer>` cost now below 1.0.0; per-slide path untouched |
| – | upper bounds for the per-slide path (throwaway patches of row 5's build) | `SlideRoot` → plain element: **−23.6%** · slot run once on the server: −3.7% | — | −18.5% · −6.0% | **−36.9%** · −3.8% | — | routing evidence for 6 |
| 6 | server: a slide whose content holds no component renders the plain element, no `SlideRoot` | 0.628 → 0.482 (**−23.3%**) | 0.658 → 0.480 (**−27.1%**) | 9.14 → 7.73 (**−15.4%**) | 6.45 → 3.81 (**−41.0%**) | 34.9 → 34.8 (0%) · nav 21.2 → 21.2 · coverflow 93.2 → 93.0 | **keep** |
| 6b | same, confirmation run | 0.629 → 0.480 (**−23.7%**) | — | — | 6.25 → 3.73 (**−40.3%**) | — | confirms 6 |
| 6-fix | correction to 6: an `<Item>` attr named like a `SlideRoot` prop (`layout`, `flags`, `slide-ref`, `liveSlide`) keeps the slide on `SlideRoot` | — | — | — | — | — | **fix** — the plain path rendered such an attr, `SlideRoot` swallows it; would have mismatched hydration. Caught by a new test case (failed before, passes after); matrix now 256/256 identical to `base` |
| 7 | server: render reuses setup's slot harvest (slot runs once) | 0.472 → 0.463 (−1.9%, noise) | 0.463 → 0.459 (−0.8%, noise) | 7.76 → 7.27 (−6.4%) | 3.77 → 3.67 (−2.6%, noise) | — | **keep** (edge of noise; see 7b) |
| 7b | same, confirmation run (12 rounds) | 0.473 → 0.470 (−0.7%, noise) | — | 7.76 → 7.37 (**−5.1%**) | 3.86 → 3.65 (**−5.3%**) | — | consistent across both runs; removes one slot run + `getItems` walk per `<Surfer>`, grows with slot size |
| **Σ 1–7** | **cumulative: `base` → row 7** (same run; 1.0.0 and the plain flex scroller for reference) | 0.799 → 0.473 (**−40.8%**) · 1.0.0: 0.738 · floor: 0.134 | 0.803 → 0.472 (**−41.2%**) · 1.0.0: 0.736 · floor: 0.134 | 13.69 → 7.68 (**−43.9%**) · 1.0.0: 12.80 · floor: 1.00 | 6.31 → 3.66 (**−42.0%**) · 1.0.0: 6.38 · floor: 2.02 | flat (rows 5, 6) | lobby 5.9× → 3.5× the floor |

HTML byte-identical to `base` on every workload, every row. From row 2 on, `before` is the previous kept row's build, not `base`. While another process loads the machine, the per-run **min** is the steadier figure and is shown with the median.

### Client (new harness, from row 7)

`node_modules/.perf/bench/client-ab.mjs`, headless Chromium, `NODE_ENV=production` builds, one page per variant, order rotated, 4 passes; ms per scenario = median of 5–7 runs per pass, min across passes. `mount*` / `hydrate*` stop the clock before any rAF (5 lobbies of 10 × 14 per batch); `cssScroll` / `drag` / `nav` are 60-slide self-driven frames. Noise band ≈ ±5%. Behaviour check: `bench/client-equiv.mjs` (live DOM + `useSurferSlide()` values at 82 checkpoints, two builds compared).

| # | change | mountLobby | mountLobbyJs | hydrateLobby | cssScroll | drag | nav | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Σ 1–7 | rows 1–7 together, `base` → row 7 | 3.28 → 3.14 (−4.3%) | 2.86 → 2.62 (**−8.4%**) | 1.32 → 1.24 (**−6.1%**) | 11.3 → 11.1 (−1.8%, noise) | 34.8 → 35.7 (+2.6%, noise) | 21.3 → 21.3 | mount/hydrate gain from rows 1, 2, 5 (per-`<Surfer>` setup); frames flat |
| – | mount forced layout | — | — | — | — | — | — | **defer**: `axisSize` is 38% of a mount batch, but it is the first forced layout of fresh DOM (6.5 ms on the first call, ~0 after; no thrash). Removing it needs slide sizes in the server markup (CSS-sized slides), a markup change. Pays on pages that mount many `<Surfer>` at once on the client |
| – | bounds on row 7 (throwaway patches): no prop defaults · stable per-position ref · both | — | — | — | −5.1% · 0% · −3.4% | −2.0% · −0.9% · −5.8% | −3.4% · −1.0% · −4.9% | routing evidence for 8: these keep all 4 prop writes; the writes are the cost |
| 8 | `SlideRoot` takes only `flags` as a prop; ref, tag, layout style and live-slide reader ride on the vnode under a symbol key | 3.16 → 2.82 (**−10.8%**) | 2.82 → 2.64 (**−6.4%**) | 1.34 → 1.12 (**−16.4%**) | 11.9 → 7.6 (**−36.1%**) | 37.2 → 23.8 (**−36.0%**) | 21.3 → 15.1 (**−29.1%**) | **keep** |
| 8b | same, first run | 2.98 → 2.78 (−6.7%) | 2.68 → 2.44 (−9.0%) | 1.20 → 1.02 (−15.0%) | 11.1 → 7.6 (−31.5%) | 35.9 → 22.8 (−36.5%) | 21.1 → 14.6 (−30.8%) | consistent |
| **Σ 1–8** | **`base` → row 8** (same run as 8) | 3.50 → 2.82 (**−19.4%**) | 3.02 → 2.64 (**−12.6%**) | 1.46 → 1.12 (**−23.3%**) | 11.3 → 7.6 (**−32.7%**) | 35.6 → 23.8 (**−33.1%**) | 21.8 → 15.1 (**−30.7%**) | SSR, row 8 vs 7: within noise (±3%), bytes identical |

### Mechanical pass (rows 9–12): four Sonnet agents, one per file group, each in its own worktree from `2a34a05`

Brief: syntax-level only (re-created objects, spreads, per-call closures, array chains, shapes); behaviour, identity, key order, timing and floats identical; no Vue internals, no API change, no new caches; cold code listed, not edited. Every diff reviewed before applying; nothing needed reverting. Each agent's diff is one row, measured alone against row 8 (`cur8`) on the scenarios its code sits on; Σ is all four together.

Client, % vs row 8 (effect scenarios: 30 slides, 150 moves; `fxDrum` tilted 30°, `fxDrum0` upright):

| # | change (files) | mount css / js | hydrate | cssScroll | drag | nav | fxCoverflow | fxCreative | fxCube | fxDeck | fxDrum / fxDrum0 | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 9 | headless core: snapshot slide objects get explicit keys instead of a mid-literal `...flags` spread (one fast shape for every `ComputedSlide`), one scratch input for `computeSlideFlags`; a loop-invariant hoist in `slide-to` | −3.6% / −5.5% | −3.7% | **−8.1%** | **−7.9%** | **−6.3%** | — | — | — | — | — | **keep** |
| 10 | headless input + effects: `gestureMove` reads the axis directly (no temp `{x,y}`), controller spline without a per-frame closure object + scratch input, creative/drum/cylinder/deck build strings directly (no segment arrays, no neutral-spec object, `drumPitch`/`ringStep` once, fit-scale geometry only when tilted+fit), a11y regexes hoisted | — | — | — | 0.0% | −0.7% | +1.1% | **−7.9%** | 0.0% | −0.4% / −1.6% | −0.3% / −0.8% | **keep** — creative moves; the rest is inside noise on its own (gestures: a few hundred bytes per move; controller has no scenario) |
| 11 | Vue core: container class and wrapper style built without nested spreads, wrapper children not copied when the named slots are empty, `pushSlides` compares before allocating, `newEls` not built on the server, per-slide style looked up by number, `getItems` walk without a closure, params merge without a second copy | −1.4% / −0.8% | **−5.6%** | −4.1% | −0.4% | +1.4% | — | — | — | — | — | **keep** (edge of noise; SSR row below) |
| 12 | Vue modules + effects: shadow class lists split once per slide (not per child per spec), cube shadow classes once per apply, kebab-case regex hoisted, a11y getters and button lookups once per decorate, thumbs Map built directly | — | — | — | — | — | −0.4% | +0.9% | **−7.5%** | +0.4% | −3.9% / — | **keep** — cube and drum move |
| **Σ 9–12** | all four, run 1 | −4.3% / +2.3% | **−13.0%** | **−8.1%** | **−9.2%** | **−6.3%** | −2.2% | **−10.9%** | **−9.7%** | −4.9% | −4.8% / — | |
| Σ 9–12b | confirmation run (with `base`) | **−9.9%** / −3.1% | **−11.1%** | **−11.7%** | **−9.1%** | **−6.0%** | −0.7% | **−10.8%** | **−6.4%** | **−6.5%** | −3.0% / — | consistent |
| Σ 9–12c | third run | — | — | — | **−7.8%** | **−5.8%** | — | — | — | −2.7% | — / −3.7% | consistent; `fxCylinder` flat in a 6-pass rerun (−0.5%; a first 4-pass run read +15.6%, noise on a 290 ms layout-bound scenario) |
| **Σ 1–12** | **`base` → now** (run b) | **−17.1%** / **−12.0%** | **−44.2%** | **−42.9%** | **−40.7%** | **−34.3%** | **−16.7%** | **−22.3%** | **−20.7%** | **−12.7%** | **−8.3%** / — | |

SSR, % vs row 8 (6 rounds; noise ±5%; bytes identical on every workload):

| # | lobby | lobbyJs | many | long |
| --- | --- | --- | --- | --- |
| 9 | −3.7% | −3.4% | −3.0% | −2.2% |
| 11 | −3.7% | −2.7% | −0.5% | −2.6% |
| Σ 9–12 | −5.4% | −4.3% | −3.9% | −2.6% |

Verified on the combined tree: 1612 tests; typecheck, lint, format clean; server matrix 256/256 identical to `base` (prod and dev); `bench/client-equiv.mjs` now also drives 13 effect configurations and a11y + navigation + pagination, and logs every raw value written through `el.style` (44,775 writes): 258/258 checkpoints identical to row 8. Mutation-checked: a value change in the cylinder transform shows in 24 checkpoints, a whitespace-only change in the creative translate string in the raw-write log (the DOM alone normalizes it away).

Not made (agents' candidates), each a **defer** for you to call:

| candidate | what it would save | why not made |
| --- | --- | --- |
| `busEmit`'s `[...listeners]` | one array copy per bus event (`touchMove`, `sliderMove`: per move) | needs a snapshot cached across calls, keeping "removed mid-emit still fires" |
| `diffEvents` → `state.snapIndex` | two O(snapGrid) scans per commit; pays with long snap grids | changes `diffEvents` for hand-built states (its tests build them) |
| `getRotateFix()` | one identity closure per slide per frame (coverflow, creative, flip, cube) | probably already elided by V8 once inlined; unmeasured |
| `computeProgress` result, `gestureEnv()` / `slideCtx()` objects | one object per commit / per move | signature change or a cross-call cache |

### Watchers (rows 13–14), picked from the defer table by you

`dragPagination` / `dragTween`: the 60-slide drag with that module and its component mounted. % vs the mechanical-pass build (`m-all`).

| # | change | drag | dragPagination | dragTween | verdict |
| --- | --- | --- | --- | --- | --- |
| 13 | `pagination.ts`: the structural watch takes `[type, () => bullets.length]` as two sources, not one getter returning a fresh array | −2.2% | 0.0% | — | **keep: a bug fix.** The fresh array differed on every snapshot, so `paginationRender` fired on every commit (every drag frame, every slide change) where it means "the bullet DOM was rebuilt" (type or count changed, as in Swiper). New test: two `goTo`s emit `paginationUpdate` but no `paginationRender` (failed before: 2 renders). No measurable cost in the harness because nothing listens there; a consumer's handler on that event stops running per frame |
| 14 | `tween.ts`: the move watch takes its 4 values as 4 sources, not one getter returning a fresh array | — | — | −0.8% | **keep (your call), inside noise.** The callback ran on every snapshot and returned early unless a move had started; now it runs when one of the four changes. Equivalent: the tween's own `setTranslate` commits a different tuple (duration 0) in the same flush, so two acting runs on one tuple cannot happen. Tween unit + browser suites pass |
| – | `<Surfer>` params watch (`ENGINE_KEYS.map`) | — | — | — | **not made; correction to the defer table.** It is cold: Vue's prop update only triggers on a changed value, so it re-runs on a real prop change, never per frame, and the server skips non-immediate watchers. A multi-source rewrite would cost more (≈50 getter closures per instance; Vue still builds an array per run) |

1613 tests (one new), typecheck clean.

### Hotspots at `f8990b5` (after rows 1–14)

CDP profiles of `client-ab` scenarios (40 runs each; samples attributed to bundle modules by esbuild's module comments, `scratchpad/prof-origin.py`) and `node --cpu-prof` of SSR. Shares are of busy CPU.

| scenario | where the time goes | v-surfer's own JS |
| --- | --- | --- |
| drag, 60 slides (≈80 µs/frame) | Vue 69%: re-patching all 60 `SlideRoot`s every frame. The component-update machinery alone (`updateProps`, `setFullProps`, the one reactive `set` for `flags`, `updateComponentPreRender`) is ≈29% self; vnode creation + `patchElement` ≈20%. Slot content (app code) 6.6%, native/layout 5.6%, GC 2% | ≈15%: `<Surfer>` render 15% incl., `SlideRoot` render 10% incl., engine `commit` 2.2%, pointer path 2.8% |
| cssScroll | same shape as drag, plus the per-slide callback at **9.2% self**: `reportProgressRead` swaps each slide's `progress` to a getter with `Object.defineProperty` on every css-mode render until a slot reads it (accessor transition + closure + descriptor per slide). Also ≈1% of mount and hydrate (the lobby is css mode) | 25% |
| nav (loop) | as drag; 17% is the harness's forced reflow (loop reorders DOM) | 14% |
| mount / hydrate | mount: 40% is `axisSize`, the first forced layout of fresh DOM (deferred above; the harness's own reflow would pay it otherwise). hydrate: 48% is the harness parsing `innerHTML` | ≈5% (`<Surfer>` setup, `createHost`) |
| fxDrum / fxCoverflow | `buildCtx` shows 45% / 17% **self**, but it is the frame's style recalc of the 3D-transformed slides and shadows, forced by its `clientWidth` / `getComputedStyle` reads. **Bound: caching those reads saves nothing** (expB1: −0.0…+5.9%, noise); the recalc moves to the next reader | apply loop 11% / 6.5%, `put` 7.7% / 12%, per-slide shadow DOM queries (`querySelector[All]`, `contains`, `ensureShadow`) ≈7% / 17% |
| SSR many (300 × 3) | GC 33%; `<Surfer>` setup 21.7% incl. (`createHost` 13.3%, `createEngine` 3.3%); `initProps` 11.9% (the ~70 declared props: public API); render 7.6% | ≈18% self |
| SSR long (1 × 2000) | Vue's serializer: `ssrRenderAttrs` 10.6%, `renderElementVNode` 7%, escaping ≈5%; GC 21% | ≈10% self; 3.6 ms vs the 2.0 ms plain-scroller floor |

Candidates, ranked by evidence:

| candidate | evidence | risk |
| --- | --- | --- |
| css mode: build the progress getter without `defineProperty` (e.g. in the flags literal, same key order, same enumerable/configurable) | 9.2% self in cssScroll; ≈1% of mount/hydrate | low → **row 15: reverted**, bound deferred |
| `SlideRoot` takes `flags` through `SLIDE_DATA` too; a shallowRef it owns, set before render, feeds `useSurferSlide()` | the last reactive `set` per slide per frame (8.9% of drag) plus part of `setFullProps` | low–medium → **row 16b: kept** (drag −12%), `67378db` |
| effects: keep each slide's shadow elements instead of querying them every frame | ≈7% (drum) / 17% (coverflow) in DOM queries | medium (cross-call cache; must follow slides being replaced) → row 18 removed the duplicate pass first, **row 20: kept** |
| skip re-patching slides whose drawn inputs did not change on a frame | ≈70% of a drag frame is Vue re-patching 60 slides when usually only the wrapper transform and an unread `progress` changed | high (changes when a slide's slot re-runs) |
| SSR per-`<Surfer>` allocation (`createHost`: 17 computeds, scopes) | GC 33% of `many` | medium; row 3 (lazy computeds) measured inside noise → row 19: bounds inside noise, deferred |

Drag profile (row 7): 83% is Vue patching the 60 `SlideRoot` instances: `updateComponentPreRender`/`updateProps` 45.6%, `setFullProps` 39%, reactive `set` 22.7% (4 prop writes × 60 slides per frame, ≈124 ns each: a proxy `set` trap with the proxy as receiver takes V8's slow path). `SlideRoot` render 10%, `<Surfer>` render 10%, engine commit 2.9%. Led to row 8.

Drag profile (row 8), same 40 runs: 1571 → 1068 ms. `updateProps` 23.5% (`setFullProps` 15.2%, the one remaining `flags` write 9.1%) · `SlideRoot` render 15.9% · `<Surfer>` render 9.1% · engine commit 4.5%.

### Rows 15–16: the first two hotspot candidates, picked by you

% vs `f8990b5` (`q-pt`), `client-ab` min of medians. Run-level drift on this machine: the same build's mount/hydrate moves ±7% between runs, so those two were re-run (12–20 passes, 3–5 runs) and are given as the range.

| # | change | cssScroll | drag | nav | dragPag. / dragTween | mount (css · js) | hydrate | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 | css mode: the `progress` getter written in the flags literal, not swapped in by `Object.defineProperty` | −1.5% | 0.0% | — | — | 0.0% | −1.9% | **revert: inside noise.** The getter is still an accessor. Microbench (60 objects × 20k, ns per object): `defineProperty` 224 · getter in the literal 191 · one shared getter with the value in hidden symbol slots 179 · shared getter + `WeakMap` 298 · plain data 10. Every accessor costs ≈170 ns more than a plain value, and the best form saves ≈2 µs per 60-slide render |
| – | bound: no accessor at all (`progress` as plain data, expM4) | −6.2% | — | — | — | +2.2% · — | — | **defer.** This is the most the getter can cost: ≈11 µs per css-mode render at 60 slides (one render per slide boundary), paid only until a slot reads `progress`. Getting it means dropping the read detection (`drawnState` would have to assume a slot reads `progress`, i.e. render every scroll), which is a behaviour change |
| 16a | `flags` through `SLIDE_DATA`; `SlideRoot` keeps them in a `shallowRef` made in setup, set in `onBeforeUpdate` | −7.5% | −8.2% | −6.8% | −6.7% / −8.7% | −2.2…0.0% · −2.4…+0.8% | **+4.3…+8.7%** (5 runs) | **replaced by 16b**: the ref + hook per slide, made in setup (≈700 per hydrate batch), cost more than hydration saves |
| 16b | same channel; the ref is made by the `useSurferSlide()` computed's first read, and `SlideRoot`'s render refreshes it if it exists | **−9.0%** | **−12.0%** | **−8.4%** | **−9.4% / −11.2%** | −2.9…0.0% · median 0.0% (9 readings, −3.3…+7.6) | −4.3…0.0% | **keep.** Effects −0.4…−3.5%; fxCylinder −0.2 / −0.5% on recheck (+6.3% once in the full run). SSR (`ab.mjs`, 2 runs): lobby +0.4%, lobbyJs −2.2%, many 0.0 / +3.1%, long +1.8 / +0.6%, all inside their ±5–25% spread; bytes identical |

Verification of 16b: 1613 tests; with the render refresh removed, 2 fail (`use-surfer` "updates the flags when the active slide changes", `item-flags` "reaches descendants through useSurferSlide() too"); server matrix 256/256 identical to `base`; `client-equiv` 276/276 checkpoints (DOM plus `useSurferSlide()` probe values) and 45,693 raw style writes identical to `f8990b5`; no Vue dev warnings (none at HEAD either).

### Hotspots at `67378db` (after row 16b, committed)

| scenario | where the time goes | next lever |
| --- | --- | --- |
| drag, 60 slides (872 ms busy / 40 runs, was 1068 after row 8) | Vue runtime-core 51.5%. The per-`SlideRoot` update machinery is still ≈20% self (`updateProps` 8.7%, `updateComponentPreRender` 6.4%, `setFullProps` 5.3%) though no prop is written any more: it is the cost of updating 60 components per frame at all. `patchElement` 7.2%, vnode creation (`h`, `createBaseVNode`, `_createVNode`) ≈9%. Reactivity is down to 3.7%. v-surfer's own JS 19.6% (`<Surfer>` render 18.4% incl.) | skip updating the slides whose inputs did not change. High risk: today every `<Surfer>` render re-runs every slide's slot; skipping gives Vue's compiled-slot semantics (re-run on the slot's own reactive reads only), so a slot that closes over non-reactive parent values would go stale |
| fxCoverflow | v-surfer 63.8%: the per-slide shadow lookups are ≈18% (`ensureShadow` 5.8%, `contains` 5.3%, `querySelector` 4.7%, `querySelectorAll` 2.6%); `buildCtx` 17.6% self is the forced style recalc (bound expB1: caching its reads saves nothing); `put` 12.8% writes the styles | keep each slide's shadow elements across frames instead of querying them. Medium risk: the cache must follow slides being replaced or reordered (loop, virtual) |

### Row 17: bound for skipping unchanged slides (your pick), at `67378db`

Throwaway build `expS2` (source restored, never committed): `<Surfer>`'s render hands back a slide's previous vnode, marked like a `v-memo` vnode so Vue skips it outright, when everything the slide draws is unchanged: class, `data-*`, layout style, tag, attrs, `data`, and every flag but `progress`. It ignores `progress` and the slot function's identity, which a real implementation would have to handle (below). A first attempt (`expS1`, `$stable` slots compared on `class` only) also skipped layout changes; slides lost their width, 269/276 checkpoints differed, and its numbers (coverflow −72%, drum −88%) are void.

Validation, `client-equiv` vs `67378db` with the probe's `progress` stripped: 273/276 identical, 45,693 raw style writes identical. The 3 diffs are `slidesPerView: 'auto'` checkpoints where the probe prints the stale progress as text, which changes the slide's measured width.

| # | bound | drag | dragTween | dragPag. | cssScroll | nav | effects | hydrate | mount (css · js) | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 17 | skip unchanged slides (expS2) | **−65.6%** | **−66.1%** | **−51.9%** | **−51.7%** | −15.7% | −13…−16% (drum −4.5%, cylinder −1.1%) | −19.6% | −5.9% · −9.1% | **defer: a semantics decision, yours.** |

Why it is a decision, not an iteration: today every `<Surfer>` render re-runs every slide's slot. Skipping a slide means its slot re-runs only on its own reactive reads. Vue's compiler already draws that line for components (checked on compiler-dom 3.5.47):
- `<Item v-for="c in cards">{{ c.title }}</Item>` → `_: 2` (dynamic: the slot reads the loop variable `c`, which may be a fresh non-reactive object). Vue re-renders such a child on every parent render. Skipping it would show stale content.
- `<Item v-for="c in cards" :data="c" v-slot="{ data }">{{ data.title }}</Item>` → `_: 1` (stable). So is a slot that reads only slot props and component state.
- `<Item …><Card :card="c" :active="f.isActive" /></Item>` → `_: 2`.
- `h()` slots carry no flag (Vue always updates those unless marked `$stable`).

A faithful version skips only stable (`_: 1` / `$stable`) slots, and also needs:
- per-slide `progress`-read detection in JS mode (an accessor only on the slides that do render);
- live `progress` for `useSurferSlide()` in JS mode, as css mode has;
- a shallow attrs compare.

The bound is therefore reached only by users whose `<Item>` slots don't touch the loop variable. Others gain nothing, and the default behaviour stays as it is.

### Row 18: effects stop re-running the per-slide pass on unchanged inputs

Routing: the post-16b profile of fxCoverflow showed the effect's two watchers at 38.0% and 33.6% inclusive, each running the full `apply()`. `<Surfer>` hands `slideEls` a new array after every render, so the `slideEls` watcher re-ran the pass for every commit, almost always on the same elements. `put` then wrote nothing (its cache), so the work was the per-slide computation and the shadow lookups, done twice. That is a bigger lever than caching the shadow elements (the candidate from the hotspot table), so it went first.

| # | change | fxCoverflow | fxCreative | fxDrum / fxDrum0 | fxDeck | fxCube | fxCylinder | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 18a | `base.ts`: the `slideEls` watcher skips `apply()` when every input equals the last run's | −0.8% | +1.1% | +0.2% / +0.3% | +1.7% | +0.5% | −0.1% | **replaced**: in the harness the next commit lands before the echo's flush (it fires the next move from the `nextTick` continuation), so the echo ran with the new state and the state watcher then ran it again. Debug counters on one drag: 150 echoes failed on `state`, 1 skipped |
| 18b | same check in `apply()` itself, for both watchers: whichever runs second on the same inputs is skipped | −23.9% | −28.6% | −17.8% / −18.7% | −11.7% | +1.0% | −0.7% | config watcher made in setup: the server would run it (Vue keeps sync watchers in SSR) |
| 18c | 18b, with the config watcher made on mount | **−21.5%** | **−29.4%** | **−18.2% / −17.3%** | **−10.3%** | −0.5% | −1.5% | **keep** |

What `apply()` compares: the engine snapshot, the measured context (container and cross size, perspective, gap, axis, rtl, css mode), the elements one by one, `transitionOwner`, and a config version that a deep `flush: 'sync'` watcher on the effect's `host.config` entry bumps on any change, nested included. From equal inputs it would compute equal styles, which `put` would not write, and find the shadows it made itself. `buildCtx()` still runs on a skipped call: its reads force the style recalc, which bound expB1 showed only moves to the next reader.

Not changed:
- **`cube.ts`.** It writes without the `put` cache, and its second run is not always redundant. Mounting it switches on `virtualTranslate`; `<Surfer>`'s next render then drops `transform` from the wrapper style, clearing the cube's wrapper transform. No state change follows, so only the `slideEls` re-run restores it.
- **`<Surfer>` itself**, which could stop handing `slideEls` an unchanged array. That would also drop the second a11y `decorate()` and `autoHeight` run per commit. But `slideEls` is public on `ModuleHost`, and a custom module watching it would then stop firing after each render. **defer**, your call.

Verification:
- 1615 tests, two of them new in `effect-style-writes.test.ts`: one per-slide shadow pass per commit (fails on `67378db`'s `base.ts`), and a config change made in place without a new snapshot still lands on the next render (passes on `67378db`, fails with the config stamp removed).
- `client-equiv` vs `67378db`: 276/276 checkpoints and 45,693 raw style writes identical, across 13 effect configs.
- Server matrix 256/256 identical to `base`.

### Row 19: SSR allocation per `<Surfer>`, re-examined (your pick)

Profiled at row 18's tree. CPU, `many` (300 × 3): GC 29.0%; `setFullProps` + `initProps` 12.9% (Surfer's ~70 declared props); Vue's string renderer ≈10%; `createEngine` 3.2% self; `createHost` 3.0% self.

Allocation, sampled through the inspector with collected objects included (20 renders, 425 MB, ≈70 KB per `<Surfer>`), inclusive shares:

| where | share | what |
| --- | --- | --- |
| `<Surfer>` setup | 56.6% | everything below |
| `createHost` | 32.9% | the `scope.run` closure 15.8% (17 computeds, the ≈70-key API object with ≈30 closures, module setups), `createEngine` 11.9% (10.3% its own closures and state), shallowRefs |
| `doWatch` from setup | 9.0% | the 12 watchers that do nothing on the server: Vue copies their options and builds a stub handle for each, and the call site has already made their closures |
| `setFullProps` | 8.6% | the props object (≈70 declared keys) |

Bounds (throwaway, source restored; server HTML 256/256 identical for both):

| # | bound | lobby | lobbyJs | many | long | verdict |
| --- | --- | --- | --- | --- | --- | --- |
| 19 | ssrB1: skip creating the 13 watchers that are no-ops on the server (12 in `<Surfer>`, `watch(resolveParams)` in `createHost`) | −5.0, −4.4, −0.4% | −2.4, −1.2% | +0.4% | +1.8% | **inside noise** (spreads ±4–15%) |
| – | ssrB2: ssrB1 plus deleting `createHost`'s computeds outright | −4.8, −3.8, −2.2% | −1.6, −1.2% | −3.9% | +0.7% | **inside noise**: the ceiling for lazy computeds (row 3 again) |

Verdict: **no iteration.** Even deleting the cheap-to-remove allocation moves the server render by less than its noise. What is left needs a change you would have to approve, so these are defer rows:
- **The props object.** About 70 declared props are public API. Folding the engine params into one object prop would shrink it, but it is a breaking API change.
- **A server-only light path.** It would compute the snapshot with pure functions, with no engine closures, no host API object and no computeds. But modules and child components inject the host during SSR (pagination renders its bullets from it), so a light host has to keep their contract. That is an architecture change with high risk, and its gain is bounded by the ≈33% allocation share of `createHost` (GC is 29% of CPU).

### Row 20: effects keep each slide's shadow elements (candidate #1 from the hotspot table)

Routing: after row 18, fxCoverflow's busy time over 40 runs was 1001 ms, down from 1276. The per-slide shadow lookups were still ≈11–16% of it: `ensureShadow` 3.7%, `querySelector` 3.0%, `contains` 2.6%, `querySelectorAll` 1.8%, plus the removal-check callbacks.

Change, in `base.ts`: a `WeakMap` from each slide to its shadows, holding the spec class names (as a key) and the element found or made for each spec. While a slide's spec list is unchanged and each element is still a child of that slide, the two subtree queries are skipped and those elements are used. Otherwise the code takes the old path (remove shadows that match no spec, find or make each one) and stores the result. Only this module makes the shadows, and Vue leaves nodes it did not create in place, so the old lookup would find the same elements. A match nested deeper than a direct child fails the check and always takes the old path.

| # | change | fxCoverflow | fxCreative | fxDrum / fxDrum0 | fxDeck | fxCylinder | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | shadow elements kept per slide (vs row 18's tree, `r18c`) | **−22.3%** | **−14.0%** | **−10.5% / −11.2%** | **−7.5%** | −3.2% | **keep** |
| Σ18+20 | vs `67378db` | −39.8% | −39.3% | −27.1% / −28.5% | −22.2% | −1.8% | **replaced by 20b** (you: no behaviour change at all) |
| 20b | 18 + 20 made exact: a `MutationObserver` per slide (below) decides both the skip and the kept shadows; vs `67378db` | **−38.8%** | **−38.4%** | **−27.7% / −27.4%** | **−19.8%** | −2.4% | **keep.** Cube −0.5% / 0.0% and mountLobbyJs +0.8% / +0.8% on a 12-pass recheck (+3.6% / +5.0% in the full run). Every other scenario within ±2.2% |

Rows 18 and 20 each differed from `67378db` in one case: something outside the effect changing a slide's DOM between two effect runs. Examples are an element with a `v-surfer-slide-shadow` class added in the content (the old full lookup removes it on every run) and a shadow removed from outside (the old run makes it again). Row 18's skipped run or row 20's kept shadows would miss that until the inputs changed.

20b closes it. A `MutationObserver` on each slide records added and removed nodes and `class` changes anywhere in its subtree, which is all `apply()` reads there. The effect's own writes are styles, which it does not watch; the nodes it adds or removes itself are dropped at the end of each run. A slide with any recorded change loses its kept shadows and is looked up in full, and a run after any change is never skipped. Records are taken both by the observer's callback and by `takeRecords()` at the start of `apply()`, so none are lost between runs. Without `MutationObserver` nothing is reused. The observer is made on mount and disconnected on unmount. So 20b's reuse only happens where the full run would have changed nothing.

Verification (rows 18 + 20 together):
- CI set: lint, format, typecheck, build; unit + ssr + types 1499/1499; browser 117/117.
- `client-equiv` vs `67378db`: 276/276 checkpoints and 45,693 raw style writes identical (13 effect configs, shadows included).
- Server matrix 256/256 identical to `base`.
- 20b: CI set again (unit + ssr + types 1500/1500, browser 117/117), `client-equiv` 276/276 + 45,693 raw writes identical, server matrix 256/256.
- `effect-style-writes.test.ts` now has 4 new tests. The fourth, added for 20b: a stray `v-surfer-slide-shadow-*` element appended inside a slide is still cleared on the next commit. It passes on `67378db` and fails on row 20 without the observer.
- The first 3 new tests:
  - **One pass per commit.** A probe effect built with `defineEffectModule` counts its `slideStyle` calls. This replaces row 18's first version, which counted shadow queries; with this row a drag makes none.
  - **Config change in place.** It still lands on the next render without a new snapshot.
  - **Shadows across frames.** Each slide keeps the same shadow elements, and one removed from outside is made again on the next commit.
- Mutation checks:
  - `67378db`'s `base.ts` fails only the pass count, and passes every behaviour test.
  - Removing the config stamp fails the config test.
  - Removing the observer's invalidation fails both shadow tests.

Not done: cylinder sits at ≈280 ms per scenario with nothing from rows 18–20 moving it. Its cost is elsewhere and has not been profiled yet.

### Row 21: SSR per-`<Surfer>` cost, investigated further (your pick: "investigate 3")

Measured on row 20b's tree (`r20b`). No source change in this row; every number below comes from a throwaway bundle copy.

**Where the time goes.** Floors, server ms per render (8 rounds):

| variant | lobby | many (300 × 3) | kept alive at render end, per rail |
| --- | --- | --- | --- |
| plain flex scroller | 0.132 | 0.99 | 8.6 KB |
| a component that declares `<Surfer>`'s 77 props and renders a div (`comp70`) | 0.198 | 2.41 | 14.2 KB |
| `<Surfer>` with no slides (`empty`) | 0.245 | 5.36 | 33.2 KB |
| `<Surfer>` (`r20b`) | 0.446 | 7.05 | 43.2 KB |

The 77 declared props cost about 5 µs per instance in Vue's `initProps` / `setFullProps`. That is public API (row 4 already tried the safe part). The rest is setup, and GC dominates it.

**GC is the lever, and it is a pinning problem, not an allocation problem.** In the lobby workload, GC takes 0.097 ms of a 0.448 ms render (22%), against 0.014 ms for `comp70`. Each scavenge costs 2.4 ms (comp70: 0.27 ms) and promotes 94–99% of what it sees, 436 KB per render on average. A lobby render keeps only about 0.4 KB alive per rail once it is done. So `<Surfer>`s from renders that finished long ago are being kept alive through scavenges until the next full GC.

The mechanism, verified with micro-tests in plain Node (`scratchpad/eph.mjs`, `litgc.mjs`, `pretenure.mjs`, `watchbis.mjs`). A scavenge treats every pointer from an old-generation object into the young generation as live, and V8 puts some objects straight into the old generation:
- **Per-instance accessors.** `{ get x() {…} }` or `defineProperty(o, 'x', { get })` with a fresh getter allocates an `AccessorPair` in old space. The getter's closure, and its whole scope, is then pinned: 130 MB promoted vs 0.1 MB for the same object with a data property.
- **A function literal assigned to a property.** `o.f = () => …` is pretenured by V8's parser (old space, 0/40 sampled young). `o.f = (0, () => …)` stays young with the same `name`. Vue's `doWatch` does this for `baseWatchOptions.call/scheduler/augmentJob` and `effect.onStop`, and those closures capture the component instance. So every watcher that actually runs during SSR (a `watchEffect`, or `immediate`) pins its component.
- **WeakMap values.** A scavenge keeps the value of every entry in a long-lived WeakMap, even when the key is dead (178 MB promoted in the micro-test). WeakSet-like use (primitive value) does not pin.

**The roots in `<Surfer>`, found by bisecting the setup with early returns.** Metric: bytes per rail per render still alive after two young-generation GCs (`scratchpad/pin.mjs`). comp70 is 3.3 KB; `r20b` is 57 KB.

| root | where | alone removed | all four removed |
| --- | --- | --- | --- |
| the two reduced-motion watchers (`watchEffect` + `watch(…, { immediate })`), the only `<Surfer>` watchers that run on the server | `surfer.ts` setup | 54.7 KB (no change) | **4.0 KB** |
| `busTaps` WeakMap: host → tap closure over `createHost`'s scope | `module-host.ts` | — | |
| host getters `params` / `width` / `height` (per-instance AccessorPairs) | `createHost` | — | |
| engine getters `state` / `params` / `hasPendingWrap` | `createEngine` | — | |

Each root alone pins the same graph: host → engine → bus listeners → `<Surfer>`'s `forward` → the component instance → every slide. Putting any one back re-pins 50–67 KB per rail. `reactive(config)` is not a root (4.1 KB with it).

**Bound (`wF`): all four removed** (bundle patch: server-only watcher path, shared getters, no `busTaps`). 10 rounds; HTML identical in all four workloads:

| # | change | lobby | lobbyJs | many | long | verdict |
| --- | --- | --- | --- | --- | --- | --- |
| 21 | bound: the four pinning roots removed | 0.451 → 0.334 (**−25.9%**) | 0.451 → 0.335 (**−25.7%**) | +0.7% (noise) | +4.0% (noise) | **defer: needs your call on how to implement it** (options below) |
| 21a | the watcher root alone | −1.9% | −2.7% | −1.1% | +3.7% | noise: alone it unpins nothing |
| – | host and engine kept in V8 fast mode (`ssrF`: shared getters only) | −1.5% | −2.5% | −3.3% | +0.5% | noise, server and client (mountLobbyJs −3.3% on a 12-pass recheck) |

Lobby GC drops to 0.020 ms per render (from 0.097), promotion to 29 KB per render (from 436), scavenge pause to 0.29 ms (from 2.40). `many` and `long` don't move: there the `<Surfer>`s are legitimately alive during the one big render. On a real server the promoted garbage also costs every other request, through extra full GCs; this harness does not show that.

**How each root could be removed, and what changes:**
1. **Watchers.** In a server render (`inject(ssrContextKey, null)`, the context `renderToString` / the stream renderers provide), run the two bodies once instead of creating watchers that Vue stops right after their first run. The client keeps the watchers exactly as now. Server end state is the same (`host.reducedMotion`, the `paramOverrides` object). **No behaviour change.**
2. **`busTaps`.** `tapHostBus` is internal (only `<Surfer>` calls it). The host `<Surfer>` builds itself could hand its tap straight to `<Surfer>` instead of registering it in the WeakMap. A `:host` from `useSurferHost` keeps the WeakMap path as today, and still pins as today. **No behaviour change.**
3. **Host getters, and 4. engine getters.** Two ways:
   - (a) **Small-scope getters.** Build the getters in a module-level helper, so their closures hold only a small cell, not the host or engine scope. The engine keeps `params` and `pendingFinal` in that cell: 5 assignment sites. Key order, descriptors, getter `name`s, per-instance identity and `this`-independence stay the same; the object is built literal head + `defineProperty` + `Object.assign` tail. What changes:
     - the getters' `Function#toString` text;
     - `host.params` reads the engine's params cell instead of looking up `engine.params`, so it differs only if someone redefines `engine.params` on the engine object.
   - (b) **Shared getters** (what the bound used). Simpler, but observable: one getter function for all hosts; it reads `this`, so a `reactive(host)` wrapper changes what gets tracked; and the engine needs a hidden symbol-keyed slot (`Reflect.ownKeys(engine)` shows it).
   - Not available: a WeakMap for the engine internals would pin again (see above).

Not measured yet: the real cost of 3a/4a (cells pin a few hundred bytes, not the instance); the client (instances are long-lived there, so no change is expected); and modules: `api.enable = () => …` in tween, keyboard, mousewheel, step-through and spin is the pretenured pattern, so a `<Surfer>` using them on the server is pinned through the module's scope too. `(0, () => …)` would fix that with the same function `name`.

### Rows 21b–21c: the four pinning roots removed, with helper-made getters (your pick)

Source change, uncommitted, on `9a9d7b5`. No behaviour change: same keys, order, descriptors and getter names on the host and engine (checked by a script over both builds, 97 lines identical).
- **Watchers.** In a server render (`inject(ssrContextKey, null)`), `<Surfer>` runs the two bodies once and creates no watcher. The client keeps both watchers.
- **`busTaps`.** The host `<Surfer>` builds for itself (internal `buildHost`) hands its bus tap straight back. `useSurferHost` still registers in the WeakMap.
- **Host and engine getters.** These are made in module-level helpers (`hostObject`, `engineObject`) whose closures hold only what they read:
  - the engine getters read a small `live` record (`state`, `params`, `pendingFinal`), updated at its 6 write sites;
  - `host.params` calls the engine's own `params` getter.

| # | change | pin, KB/rail lobby · many | SSR lobby | lobbyJs | many | long | hydrateLobby | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 21b | first build (`r21`): head literal + `defineProperties` + `Object.assign` tail | 57 → 7.9 · 19 → 2.8 | −22.0% | −20.9% | +3.7% (noise) | −2.4% | 0.92 → 1.02 (**+10.9%**, 16 passes) | revert: the three-step build cost ~3 µs per `<Surfer>` on the client (engine 1,440 → 1,860 ns, host 6,100 → 7,600 ns per creation) |
| 21c | the same, each object made by one literal `{ ...head, get x() {…}, ...tail }` in the helper (`r21b`) | 57 → **7.8** · 19 → **2.9** | 0.452 → 0.330 (**−27.0%**) | 0.450 → 0.334 (**−25.8%**) | −5.8% (±23%, noise) | −1.0% | 0.92 → 0.92 (16 passes) | **keep** (awaiting your commit) |

Ten SSR rounds; pin measured with `NODE_ENV=production`. Vue's dev build keeps about 74 KB per rail itself, which hides all of this. Creation, ns per object: engine 1,365 → 990 (−27%), host ~5,970 → 5,690. Client A/B, 8 passes, all 15 scenarios within ±2% except mountLobbyJs −7.0% (−3.3% at 16 passes).

Verified on 21c:
- `pnpm validate`;
- unit + ssr + types 1509/1509 (9 new), browser 117/117;
- server matrix 256/256 identical to `base`;
- `client-equiv` r20b vs r21b: 276/276 checkpoints and 45,693 raw style writes identical, 0 errors;
- server HTML byte-identical in all four SSR workloads.

New tests, each also run against `9a9d7b5`'s source, where they pass too:
- `engine-accessors.test.ts`: place and descriptors; `state` equals the store's snapshot inside its listeners; `params` across `setParams` and breakpoints; `hasPendingWrap` across a loop wrap, its deferred final, and a flushing nav;
- `host-accessors.test.ts`: place and descriptors; `params` is the engine's; `width` and `height` read the container;
- `reduced-motion.ssr.test.ts`: the host's state after a server render.

Observable differences (all accepted with "helper getters"):
- the getters' `Function#toString` text;
- `host.params` no longer looks up `engine.params`, so it differs only if someone redefines `engine.params` on the engine object;
- a `:host` that is another `<Surfer>`'s self-built host is not in `busTaps`, so it gets the `onEachCoreEvent` forwarders (same emit order, more listeners).

Left for later (defer): `api.enable = () => …` in the tween, keyboard, mousewheel, step-through and spin modules is the pretenured pattern, so a `<Surfer>` using one of them is still pinned on the server through that module's scope. `(0, () => …)` would fix it with the same function `name`. Not measured.

### Routing evidence (throwaway patches of the built bundle, never kept)

Upper bound = the gain if the piece were deleted outright (behaviour not preserved), to rank suspects by leverage.

| removed | lobby | many (300 × 3) | led to |
| --- | --- | --- | --- |
| 47 core-event forwarders | −7.9% | −11.1% | row 1 |
| 17 host computeds | −2.4% | −4.9% | next suspect |
| params watcher | +1.2% | −0.5% | nothing there |

### What each row changed

- **1** · target: 47 `host.on()` forwarders per `<Surfer>` (`surfer.ts` setup), each called on every bus emit. Rung S2. Change: one raw tap on the bus (`tapHostBus`, internal, a `WeakMap` keyed by the host `useSurferHost` returns) in the same listener slot, so the emit order is unchanged; filtered by a module-level `Set` of core event names. A `:host` not built by `useSurferHost` still gets one `on()` per name.

- **2** · target: `useSurferHost` returned `{ ...core, get params(), get width(), get height(), config, … }`, a second ~75-key object built by spreading the first; the spread runs the three getters and then redefines them as accessors on the copy. Rung S3/S4. Change: `config`, `modules` and `dispose` go on the core object, which is returned as is. Same key order, same accessors; modules and callers now hold one object instead of two equal ones (nothing compared them by identity).
- **3** · target: 17 `computed` refs made per host and read by nobody in `<Surfer>`/`<Item>` (the upper bound on `base` was −2.4% / −4.9%). Change tried: own accessors that build each ref on first read. Reverted; the source is back to row 2 (the built `dist/vue.mjs` is byte-identical to row 2's).
- **4** · target: Vue's `initProps` (12% of SSR CPU after row 2). Every declared prop with a `default` is resolved per instance; `default: undefined` on a non-Boolean prop is a no-op (absent is undefined either way, and Vue's types treat it as optional either way). Removed from 30 props. No movement: the cost is the number of declared props (Vue fills each absent one into the props object), which is public API. Reverted; the build is byte-identical to row 2.
- **5** · target: `<Surfer>` setup built 54 getter closures (one per param prop) into an object, spread it into a second one for `useSurferHost`, which rest-destructured it into a third and called every getter through `toValue` on each params read. Rung S3. Change: `useSurferHost` is now a thin wrapper over an internal `createHost(resolveBase, modules, config)`; `<Surfer>` passes one function that reads its param props directly (module-level `PARAM_KEYS`, same keys in the same order, undefined still left out). The params watcher tracks the same props. `useSurferHost`'s public signature is unchanged.
- **6** · target: `SlideRoot`, one component instance per content slide (≈1.2 µs per slide on the server), there only so `useSurferSlide()` has a per-slide `provide`. Only a component inside the slide can inject it. Rung S2/A3. Change: on the server only, `<Surfer>` runs the slot itself (once, as before); content with no component in it (elements, text, comments, fragments) renders as the element `SlideRoot` would render, through the same `plainSlide` helper the no-content slides already used. Content with a component keeps `SlideRoot`, handed the already-rendered content. The client is unchanged and hydrates `SlideRoot` onto the server's element. The slot runs in the same render context either way (Vue wraps `SlideRoot`'s slot with `<Surfer>`'s instance). Verified: 224/224 server HTML cases byte-identical to `base` (14 slot contents × 8 `<Surfer>` configs × raw/`withCtx` slots, prod and dev); new tests `slide-plain.ssr.test.ts` (plain vs `SlideRoot` markup across configs and `<Item>` attrs, `useSurferSlide()` on the server) and `slide-plain-hydration.test.ts` (real server output hydrates with no mismatch, same nodes, live slots), each mutation-checked.
- **7** · target: on the server the default slot ran twice per `<Surfer>`: once in setup to seed the engine, again in render. Rung A3. Change: the render takes setup's harvest over on the server (those vnodes were never rendered; this is their one use) and drops it after the first render; the client harvests in render as before. 224/224 server HTML cases byte-identical to `base`. Upper bound measured on row 5's build: −3.7% / −6.0% / −3.8%.

- **8** · target: the 4 reactive prop writes per `SlideRoot` per `<Surfer>` render (`flags`, `slideRef`, `tag`, `layout`, plus `liveSlide` in css mode), each a proxy `set` trap, plus the default resolve for 3 of them. Rung S3/F1. Change: `<Surfer>` passes `flags` as the one prop and the rest as a `SlideRootData` record on the vnode's props under a symbol key (`SLIDE_DATA`); Vue walks raw props with `for...in`, which skips symbols, so the record is never a prop or an attr. `SlideRoot` reads it from `instance.vnode.props`; it still updates on every `<Surfer>` render (new `flags`, non-stable slots), so it always reads the current record. The four names stay declared, untyped and unread, so an `<Item>` attr by one of those names is still swallowed (the server plain path's `SLIDE_ROOT_PROPS` is unchanged). Two dev-only side effects, both fewer warnings: such an attr no longer draws a type warning, and a stray `liveSlide` attr in JS mode is no longer called by `useSurferSlide()`. Verified: 1612 tests; server matrix 256/256 identical to `base` (prod and dev); new browser check `bench/client-equiv.mjs`: live DOM plus `useSurferSlide()` values identical to row 7 at 82/82 checkpoints (drag, release, `next()`, css scroll, loop, vertical, auto, `li` tag, shadowing attrs, a reactive slot change), and it flags 11/82 with the slide ref removed.

- **16** · target: the last reactive prop write per `SlideRoot` per `<Surfer>` render, `flags` (9.1% of a drag frame after row 8, plus its share of `setFullProps`). Rung S3/F1. Change: `flags` joins the `SLIDE_DATA` record; `SlideRoot` declares `flags` untyped and unread, like the other four, so an `<Item flags>` attr is still swallowed (before, ours overwrote it; neither reaches the DOM). `SlideRoot` still updates on every `<Surfer>` render, because its slots are not compiled-stable. `useSurferSlide()`'s computed reads the drawn flags from a `shallowRef` that the computed itself makes on its first read; `SlideRoot`'s render writes each new record into it before running the slot. A slide nobody calls `useSurferSlide()` in carries no ref and does no write. Timing for consumers: the new flags used to land in `updateProps` and now land at the start of `SlideRoot`'s render. Probed on Vue 3.5.47 (throwaway test, HEAD vs 16b). The DOM, the values each slot and child sees, and the order of slot runs are identical. No extra render either: a slot that reads its slide's value (through a child's exposed ref) re-queues `SlideRoot`, because recursion is on during render, but Vue checks dirtiness before re-running and the slot already read the new value (1 slot run per slide on both). Two differences are observable, both only by reaching into a slide in unusual ways: (1) a `flush: 'sync'` watcher on a `useSurferSlide()` value runs its callback inside `SlideRoot`'s render, so `getCurrentInstance()` there returns the slide (HEAD: `null`), and so do `inject` / `useAttrs` / `h` called there; (2) a `@vnode-before-update` hook on `<Item>` (forwarded to `SlideRoot`'s vnode), if it reads a slide's value through a template ref, sees the previous flags (HEAD: the new ones). 16a has (1) too (hooks run with the slide as current instance) but not (2). 16a (ref + `onBeforeUpdate` in setup) is the same change with the per-slide setup cost that regressed hydrate.

### Notes

- The client `mount` scenario awaits a `requestAnimationFrame`, so it sits at one frame (~16.5 ms) for every version and cannot show a mount gain. It needs a mount metric that stops the clock before the rAF.

## Status 2026-12-21: where the sweep stands

`perf/sweep` at `6734117` (rows 1–21c), and the same merged with `fix/virtual-auto-size` (`44bcc33`, virtual fixes; one import conflict in `surfer.ts`, trivial). vs the v1.11.1 release build.

SSR (`ab.mjs`, 6 rounds, ms per render, median of medians; HTML byte-identical in all four builds):

| workload | v1.11.1 | sweep | merged |
| --- | --- | --- | --- |
| lobby (10 × 14, css) | 0.757 | 0.324 (−57.2%) | 0.325 (−57.0%) |
| lobbyJs (10 × 14) | 0.763 | 0.330 (−56.8%) | 0.327 (−57.1%) |
| many (300 × 3) | 13.30 | 6.61 (−50.3%) | 6.74 (−49.3%) |
| long (1 × 2000) | 6.13 | 3.56 (−41.9%) | 3.51 (−42.8%) |

Retained after render (`pin.mjs lobby`, KB per rail surviving minor GC): v1.11.1 120.9 · sweep 7.8 · merged 7.8. The fix branch's `liveTranslate` closure does not pin.

Client (`client-ab.mjs`, 4 passes, ms, min of per-pass medians):

| scenario | v1.11.1 | sweep | merged |
| --- | --- | --- | --- |
| mountLobby | 2.94 | 2.66 (−9.5%) | 2.62 (−10.9%) |
| mountLobbyJs | 2.78 | 2.32 (−16.5%) | 2.42 (−12.9%) |
| hydrateLobby | 1.28 | 1.00 (−21.9%) | 1.02 (−20.3%) |
| cssScroll | 13.8 | 6.0 (−56.5%) | 6.0 (−56.5%) |
| drag | 34.6 | 18.3 (−47.1%) | 18.4 (−46.8%) |
| nav | 21.0 | 11.9 (−43.3%) | 12.1 (−42.4%) |
| dragPagination | 39.7 | 23.0 (−42.1%) | 23.2 (−41.6%) |
| dragTween | 34.7 | 18.2 (−47.6%) | 18.3 (−47.3%) |
| fxCoverflow | 29.4 | 14.7 (−50.0%) | 14.9 (−49.3%) |
| fxCreative | 25.1 | 11.6 (−53.8%) | 11.7 (−53.4%) |
| fxCube | 25.9 | 20.6 (−20.5%) | 20.5 (−20.8%) |
| fxDeck | 28.8 | 19.6 (−31.9%) | 19.6 (−31.9%) |
| fxDrum | 68.1 | 45.3 (−33.5%) | 45.2 (−33.6%) |
| fxCylinder | 291.5 | 277.2 (−4.9%) | 283.1 (−2.9%) |

Rejected: row 17 (skip unchanged slides: drag −66% further), a semantics change; not shipped (decided 2026-12-21). Still deferred: mount forced layout (`axisSize`, needs CSS-sized server markup), row 3 (17 host computeds, pays with hundreds of `<Surfer>` per page).

## Checks after v1.12.0 (2026-12-21)

Same harness as the status section. SSR `many` also on `ssr-gc.mjs`: 60 samples per process, each after a forced full GC, 8 alternating processes per variant. The plain `ab.mjs` read +25–31% on `many` for v1.12.1 with equal minimums (4.52 vs 4.57 ms) and a ±38–87% spread: a major GC landing in one build's samples, gone once GC was controlled.

| change | SSR lobby / lobbyJs / long | SSR many (GC controlled) | client, 15 scenarios | own path | verdict |
| --- | --- | --- | --- | --- | --- |
| v1.12.1 loop far-jump fix (vs published 1.12.0) | −0.9% / +1.1% / −0.5%, HTML identical | 6.32 → 6.04 ms (min 5.83 → 5.77) | all within ±2.5% | `slideToLoop` sweep, 12 `'auto'` slides: 0.254 → 0.271 ms per 288 calls (+6.7%, ≈60 ns a call, the view check); 12 numeric / 200 / 2000 `'auto'` slides within ±1%; 1000 engines created within noise | keep: once per click, not per frame |
| rtl `snapIndex` fix (vs published 1.12.1) | +1.1% / −0.9% / +0.7%, HTML identical | 6.33 → 6.27 ms (min 5.88 → 5.91) | all within ±2.4% | `snapIndexChange` compares the snapshot's `snapIndex` instead of scanning the snap grid twice per commit; build 538 B smaller | keep |
