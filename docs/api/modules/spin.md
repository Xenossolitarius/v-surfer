# Spin

Turn the strip like a slot wheel: several whole revolutions, then a stop on a symbol you
choose. Module object `SpinModule`, component `<Spin>`, config key `spin`. No rendered
chrome, no stylesheet.

Needs `loop` — that is what makes the strip endless. Without it there is nothing to spin,
so a `spin()` call degrades to the plain move.

## Why it is a module and not a `speed`

No single engine move can span a revolution. [`slideTo`](/api/host) resolves an index
against the snap grid, so an index past the count clamps; under `loop` the translate only
ever spans one strip while the order rotates underneath it; and an effect's angle follows
`slide.progress`, which is bounded to that strip.

So a spin is a **distance**, not a destination: `turns × strip` plus the walk to the target,
driven frame by frame, with the strip rotating under it as it passes. That is the same path
a finger takes when it drags a looped wheel round and round — which is why the
[drum](/api/effects#drum) and [cylinder](/api/effects#cylinder) roll continuously through a
spin without knowing one is happening.

## Usage

```vue
<script setup>
import { ref } from 'vue'
import { Surfer, Item, Spin, SpinModule, EffectDrum, EffectDrumModule } from 'v-surfer'
import 'v-surfer/css'

const host = ref()
const symbols = ['🍒', '🍋', '🔔', '⭐', '🍇', '7️⃣', '🍉', '💎']

async function pull() {
  // the outcome is yours to decide — the wheel just has to land on it
  const win = Math.floor(Math.random() * symbols.length)
  const landed = await host.value.modules.spin.spin({ to: win })
  console.log('stopped on', symbols[landed])
}
</script>

<template>
  <Surfer
    :modules="[EffectDrumModule, SpinModule]"
    direction="vertical"
    :slides-per-view="3"
    loop
    @ready="host = $event"
  >
    <Item v-for="(s, i) in symbols" :key="i">{{ s }}</Item>
    <EffectDrum />
    <Spin :turns="3" :duration="2600" />
  </Surfer>
  <button @click="pull">Spin</button>
</template>
```

Three reels side by side, landing one after another, is three sliders each with its own
`Spin` — stagger their durations and they stop in sequence.

## Config parameters

Passed as `<Spin>` props or via `:config="{ spin: { … } }"`. Every one can also be given
per call, which wins.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `turns` | `number` | `4` | Whole revolutions before the landing walk |
| `duration` | `number` | `2600` | How long the whole spin takes, ms |
| `direction` | `'next' \| 'prev'` | `'next'` | Which way the wheel turns |
| `ease` | `(t: number) => number` | `EASE_SPIN` | Elapsed fraction (`0…1`) → travelled fraction |

`EASE_SPIN` is the integral of a trapezoidal velocity profile — ramp up over the first 12%,
coast, then shed speed across the last 55%. Most of the duration is spent arriving, which is
what reads as a heavy wheel. Any `(t) => number` works instead, as long as it starts at 0 and
ends at 1; it is the same shape of function the [tween module](/api/modules/tween) takes.

## API

`host.modules.spin`:

| Member | Type | Description |
| --- | --- | --- |
| `spin(options?)` | `Promise<number>` | Turn the wheel; resolves with the realIndex it landed on |
| `spinning` | `boolean` | True from the first frame until it lands or is stopped |
| `stop()` | `void` | Give up now and settle on the nearest symbol |

`spin()` options are the config parameters above plus `to` — the realIndex to land on,
defaulting to wherever the wheel already is (so `spin()` alone is a full turn back home).

The promise resolves with where it **actually** stopped, which is the target unless
`stop()` was called or a finger took the wheel. Either way it settles on a whole symbol,
never between two.

```ts
const landed = await host.modules.spin.spin({ to: 7, turns: 5, duration: 4000 })
if (landed !== 7) console.log('the player grabbed it')
```

## Events

| Event | Payload | When |
| --- | --- | --- |
| `spinStart` | `{ to, turns, duration, direction }` | The spin begins |
| `spinEnd` | `{ at }` | It settles — landed, stopped, or taken over |

```ts
host.on('spinEnd', ({ at }) => payout(at))
```

## Interruption

A finger on the wheel wins. `pointerdown` ends the spin where it is and hands the strip to
the gesture, so a player can stop a reel by grabbing it — the promise resolves with whatever
symbol that leaves. Guard against it if the outcome must stand:

```vue
<Surfer :modules="[SpinModule]" loop :allow-touch-move="!spinning">
```

Because a spin is driven frame by frame, its own moves carry no CSS duration, so the
[`easing`](/api/parameters) param and the
[timing-function vars](/guide/styling#the-transition-curve) do not apply to it — `ease` is
the curve. `preventHover` still applies: pass it if the symbols have hover styles you do not
want firing as they fly past.
