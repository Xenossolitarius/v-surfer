# Prefers-reduced-motion awareness — design

## Summary

Make v-surfer aware of the user's OS `prefers-reduced-motion` setting. When the
user has "reduce motion" enabled, v-surfer **snaps slide/effect transitions
instantly** and **stops autoplay auto-advancing**, by default. The behavior is
toggleable and defaults to on.

## Goals

- Respect `prefers-reduced-motion: reduce` out of the box (default on).
- Suppress **both** motion sources: slide/effect transitions **and** autoplay.
- Be defeatable at runtime via a prop (so a static CSS `@media` query alone is
  insufficient — a prop cannot un-apply a media query).
- SSR-safe (no `matchMedia` on the server).
- Expose the resolved state as a read-only reactive ref for consumers. No event.

## Non-goals

- No tunable "reduced" duration — reduced motion means **instant** (0ms), not a
  shorter animation.
- No per-effect opt-out granularity (e.g. "keep fades, snap slides"). All
  transitions snap uniformly.
- No public event surface (`reducedMotionChange` etc.). Read-only ref only.

## Public API

| Surface | Type / default | Meaning |
|---|---|---|
| `<Surfer :reduced-motion>` | `Boolean`, default `true` | Master switch. When `true` and the OS prefers reduced motion, transitions snap and (unless overridden) autoplay stops. DOM/behavior prop — sits with `grabCursor` / `resizeObserver`, **not** an engine param. |
| `<SurferAutoplay :respect-reduced-motion>` | `Boolean`, default `true` | Escape hatch. When `false`, autoplay keeps running under reduced motion (transitions still snap). |
| `host.reducedMotion` | `ShallowRef<boolean>` (read-only) | Resolved state = `reducedMotion prop && OS prefers reduced motion`. Exposed on the host like `enabled`. Consumers read via `useSurfer()`. |

## Mechanism

Transition suppression uses **two complementary mechanisms**:

### Primary — reactive param override `speed: 0`

When the resolved state is active, `Surfer` sets `host.paramOverrides.value =
{ ...host.paramOverrides.value, speed: 0 }` (and removes the `speed` key when
inactive). The existing `paramOverrides` machinery (`module-host.ts`) merges
last over base params, so the engine resolves `speed = 0`.

This is engine-consistent end to end:

- `isTransition = speed > 0 && moved` (`engine.ts:357`) → with `speed: 0` the
  engine **never sets `animating`**, so loop mode does not block rapid
  navigation (`engine.ts:628`, `:664`).
- `state.transitionDuration` becomes `0`, so the wrapper renders
  `transitionDuration: 0ms` (`surfer.ts:739`) and every effect applies `0ms`
  (`effects/base.ts:148`, `effects/cube.ts`, …) with no per-effect changes.
- Autoplay's transition wait (`td = host.engine.state.transitionDuration`,
  `modules/autoplay.ts:150`) is `0`, keeping its timing correct.
- Free-mode momentum duration derives from `speed`, so momentum also becomes
  instant — intended (gliding is motion).

The primary override only affects the resolved `params.speed`. It cannot reach a
**per-call** speed passed explicitly by a module or app
(`goTo(i, { speed: 500 })`, `<SurferNavigation :speed>`, keyboard `:speed`).

### Safety net — CSS class `.v-surfer-reduced-motion`

`Surfer` adds a `v-surfer-reduced-motion` class to the container (at the existing
class-assembly site, `surfer.ts:699`) whenever `host.reducedMotion` is true. A
class-scoped rule in `core.css` forces `transition-duration: 0ms !important` on
the wrapper, slides, and effect elements (3D shadows, cube faces/shadow). This
overrides any inline duration — including an explicit per-call speed — so the
**visual "no motion" contract holds regardless of where the duration came from**.

The class is gated by JS (not a media query), so the `reduced-motion` prop can
disable it.

### Autoplay

`SurferAutoplay` reads `host.reducedMotion` and its own `respectReducedMotion`
prop. Effective run condition:

```
shouldRun = enabled && !(respectReducedMotion && host.reducedMotion.value)
```

When suppressed, autoplay **stops** (does not auto-advance) rather than pausing.
If the OS setting flips off at runtime (and `enabled`), autoplay begins again.
The existing `enabled` watch is extended to this combined condition.

## Components & data flow

1. **`usePrefersReducedMotion()`** — new composable in `src/vue/`. Returns
   `ShallowRef<boolean>`. Server: `false`. Client: on mount, reads
   `window.matchMedia('(prefers-reduced-motion: reduce)').matches`, subscribes to
   `change`, and unsubscribes on unmount.
2. **`useSurferHost` / `CoreHost`** — add `reducedMotion: shallowRef(false)`,
   exposed on the returned host object (mirrors `enabled`).
3. **`Surfer.setup`** —
   - `reduced-motion` prop (`Boolean`, default `true`).
   - `const prefers = usePrefersReducedMotion()`.
   - `const active = computed(() => props.reducedMotion && prefers.value)`.
   - `watchEffect` writes `host.reducedMotion.value = active.value`.
   - `watchEffect` sets/clears `paramOverrides.speed` (managing only the `speed`
     key so it does not clobber `changeDirection`'s `direction` override).
   - Render conditionally pushes `'v-surfer-reduced-motion'` into the container
     class list at `surfer.ts:699`.
4. **`SurferAutoplay`** — `respect-reduced-motion` prop (`Boolean`, default
   `true`); combined `shouldRun` watch drives begin/end.
5. **`core.css`** — class-scoped `!important` safety-net rule.

## Known limitations (documented, not fixed)

- If `respectReducedMotion` is `false` **and** the app is in loop mode with an
  explicit non-default per-call speed, the engine's `animating` timer can briefly
  lag the instant visual (the CSS net zeroes the visual, but the engine still
  counts `speed` ms). Narrow, invisible, and the app opted into that speed.
- Free-mode momentum becomes instant under reduced motion (intended).

## Testing

- **Unit (happy-dom):**
  - `usePrefersReducedMotion` is reactive to `matchMedia` `change` and returns
    `false` under SSR / when `matchMedia` is absent.
  - `Surfer` adds `v-surfer-reduced-motion` and sets `paramOverrides.speed = 0`
    when active; adds neither when `reduced-motion=false`; clears the override
    when the media query turns off.
  - `SurferAutoplay` does not start when suppressed; starts when
    `respect-reduced-motion=false`; resumes when the query flips off.
- **Browser (Chromium, Vitest browser mode):** emulate
  `prefers-reduced-motion: reduce`; assert an instant snap (no transition
  duration) on slide change.
- **SSR (node `renderToString`):** output stays stable; no `matchMedia` access on
  the server.

## Documentation

- Document `reduced-motion` on the `<Surfer>` API page and
  `respect-reduced-motion` on the autoplay page, including the default-on
  behavior and the `host.reducedMotion` read-only ref.
