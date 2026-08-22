# Styling

## Stylesheets

v-surfer ships CSS as separate, opt-in entry points. Always import the core sheet; add a feature sheet for each module that needs one.

```ts
import 'v-surfer/css'              // core layout (required)
import 'v-surfer/css/navigation'   // per-feature chrome
import 'v-surfer/css/pagination'
import 'v-surfer/css/effect-fade'
```

| Entry | Covers |
| --- | --- |
| `v-surfer/css` | Everything (core + all chrome + effects) |
| `v-surfer/css/core` | Core layout only |
| `v-surfer/css/navigation` | Prev / next buttons |
| `v-surfer/css/pagination` | Bullets / fraction / progress |
| `v-surfer/css/scrollbar` | Scrollbar |
| `v-surfer/css/a11y` | Screen-reader-only helpers |
| `v-surfer/css/free-mode` | Free-mode cursor |
| `v-surfer/css/effect-{fade,flip,coverflow,creative,cube,cards}` | Per effect |

`v-surfer/css` is the everything-bundle; importing it alone is enough if you don't care about granularity.

## Class names

Elements carry `v-surfer-`-prefixed classes you can target:

- `.v-surfer` — the container (with `.v-surfer-horizontal` / `.v-surfer-vertical`, `.v-surfer-rtl`, etc.)
- `.v-surfer-wrapper` — the flex track
- `.v-surfer-slide` — each slide, plus state classes `.v-surfer-slide-active`, `-prev`, `-next`, `-visible`, `-fully-visible`
- motion state on the container: `.v-surfer-dragging` (a gesture is actually moving the strip — a tap that never moved does not count) and `.v-surfer-animating` (a transition is in flight: autoplay, nav, `goTo`)
- `.v-surfer-button-prev` / `.v-surfer-button-next`, `.v-surfer-pagination`, `.v-surfer-scrollbar`, …

CSS custom properties use the `--v-surfer-` prefix. Each feature exposes its own — for example navigation and pagination:

```css
.v-surfer {
  --v-surfer-navigation-color: #007aff;
  --v-surfer-navigation-size: 28px;
  --v-surfer-pagination-color: #007aff;
  --v-surfer-pagination-bullet-size: 10px;
}
```

Override them on the container (or any ancestor) to theme a slider without touching the shipped stylesheets.

## Hover while the strip moves

A `:hover` rule on something inside a slide fires whenever that slide passes under a
stationary cursor — mid-drag, and on every autoplay step. `preventHover` turns it off for
exactly as long as the strip is moving:

```vue
<Surfer prevent-hover>            <!-- both halves -->
<Surfer :prevent-hover="{ animating: false }" />   <!-- only while dragging -->
```

It works by making the slides ignore pointer input while
[`.v-surfer-no-hover`](#class-names) is on the container, so it covers CSS `:hover`,
`mouseenter` handlers and native tooltips alike, whatever the slide's content is. Hover
comes back when the strip has actually **stopped** — a release hands over to the snap
transition, and that is still motion.

A press that never moved is left alone: hit-testing happens at pointer-down, so culling
there would stop a button inside a slide from ever seeing its click. `cssMode` scrolls
natively and has no drag or transition state, so nothing is suppressed there.

To keep the hover but style it differently while moving, skip the prop and guard your own
rule with the state classes instead:

```css
.v-surfer:not(.v-surfer-dragging) .card:hover { transform: scale(1.04); }
```

## The transition curve

Two vars set the curve every engine-driven move follows:

```css
.v-surfer {
  /* a plain strip: slide, coverflow */
  --v-surfer-wrapper-transition-timing-function: cubic-bezier(0.05, 0.9, 0.1, 1);
  /* the effects that park the wrapper and move the slides: fade, flip, cards,
     creative, drum, deck */
  --v-surfer-slide-transition-timing-function: cubic-bezier(0.05, 0.9, 0.1, 1);
}
```

Either takes any CSS timing function, overshoot included — a bezier whose control points
leave `0…1` sails past the slide and settles back on it.

Prefer these when the curve is part of the design. Reach for the [`easing`](/api/parameters)
param when it has to change at runtime or differ per move (`goTo(4, { easing: 'linear' })`);
it writes the same property inline, so it wins over both vars. Neither can express a spring
or a curve that oscillates — that needs the [tween module](/api/modules/tween), which drives
frames in JS instead.
