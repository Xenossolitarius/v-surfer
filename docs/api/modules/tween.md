# Tween

Drive a move frame by frame in JS instead of handing it to a CSS transition, so the curve
can be any function — a spring, a bounce that oscillates, anything a cubic-bezier cannot
express. Module object `TweenModule`, component `<Tween>`, config key `tween`. No rendered
chrome, no stylesheet.

**Reach for this last.** A cubic-bezier — including one that overshoots — is expressible
with the [`easing`](/api/parameters) param or the
[timing-function vars](/guide/styling#the-transition-curve), and those stay on the
compositor. This module trades that for arbitrary curves: every frame is a state commit
plus a style write per rendered slide.

## Usage

```vue
<script setup>
import { Surfer, Item, Tween, TweenModule } from 'v-surfer'
import 'v-surfer/css'

// a spring that settles after two small bounces
const spring = (t) => 1 - Math.exp(-6 * t) * Math.cos(9 * t)
</script>

<template>
  <Surfer :modules="[TweenModule]" :speed="700" loop>
    <Item v-for="n in 6" :key="n">Slide {{ n }}</Item>
    <Tween :ease="spring" />
  </Surfer>
</template>
```

## Config parameters

Passed as `<Tween>` props or via `:config="{ tween: { … } }"`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | Drive moves in JS while mounted |
| `ease` | `(t: number) => number` | `easeOutCubic` | Elapsed fraction (`0…1`) → travelled fraction |

`ease` may leave `0…1` on the way — return `1.1` and the strip sails past the slide — but
the landing frame is always the slide itself, whatever the curve says at `t = 1`. A
non-finite return holds position rather than stranding the strip.

The move's own `speed` is the tween's duration, so a per-call `speed` still applies:
`goTo(4, { speed: 1200 })` takes 1200ms along your curve.

## API

`host.modules.tween`:

| Member | Type | Description |
| --- | --- | --- |
| `enabled` | `boolean` | Whether moves are being driven in JS |
| `tweening` | `boolean` | True while frames are in flight |
| `enable()` / `disable()` | `() => void` | Turn frame-driving on or off at runtime |
| `stop()` | `() => void` | Abandon the tween and stay where it got to |

No events: the engine's `transitionStart` / `transitionEnd` already bracket a tween exactly.

## What it covers

It intercepts nothing. The engine commits each move as always — start events, destination,
`animating` — and this takes the *position* over from there. So everything the engine drives
is covered without knowing about it: nav buttons, pagination, keyboard, mousewheel snap,
autoplay, a loop wrap's deferred step, and the settle after a drag.

While `<Tween>` is mounted the renderer writes no CSS duration (`host.transitionOwner` is
claimed), because each frame's position *is* the animation — a duration would interpolate
between frames and lag a step behind. The transition closes when the last frame lands, so
`animating` covers the whole flight and the end events arrive on arrival.

**3D effects follow your curve too.** `fade`, `flip`, `cards`, `creative`, `drum` and `deck`
compute their transforms from each slide's progress, and progress is recomputed every frame
— so a drum rolls along a spring rather than a bezier.

**A drag takes over cleanly.** Touching abandons the tween where it got to and hands the
strip to the finger; a grab mid-tween catches it at the position it had reached, since that
position is real committed state rather than a CSS interpolation.

## What to know before you use it

- **The index tracks the strip.** Like a drag, each frame commits a position, so
  `activeIndex` (and `slideChange`) follow the strip on the way rather than jumping to the
  destination up front. `transitionStart` / `transitionEnd` still bracket the move.
- **Main-thread cost.** A CSS transition runs on the compositor; this runs a commit and a
  style write per frame. Fine for a hero or a handful of cards, worth measuring for a long
  loop buffer on a low-end phone.
- **Reduced motion skips it.** `prefers-reduced-motion` forces `speed: 0`, and a move with
  no duration never becomes a tween.
- **`cssMode` is untouched** — native scroll-snap owns the timing there.
