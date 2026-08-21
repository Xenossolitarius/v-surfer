# Step-through

Walk a multi-slide jump one slide at a time instead of sliding straight to the target, so a
stacked effect shuffles through the cards in between rather than teleporting. Module object
`StepThroughModule`, component `<StepThrough>`, config key `stepThrough`. No rendered chrome,
no stylesheet.

## Usage

```vue
<script setup>
import { Surfer, Item, StepThrough, StepThroughModule, EffectDeck, EffectDeckModule } from 'v-surfer'
import 'v-surfer/css'
import 'v-surfer/css/effect-deck'
</script>

<template>
  <Surfer
    :modules="[StepThroughModule, EffectDeckModule]"
    :slides-per-view="1.25"
    loop
  >
    <Item v-for="n in 6" :key="n">Slide {{ n }}</Item>
    <EffectDeck />
    <StepThrough />
  </Surfer>
</template>
```

## Config parameters

Passed as `<StepThrough>` props or via `:config="{ stepThrough: { … } }"`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | Walk multi-slide jumps while mounted |
| `speed` | `number` | the slider's `speed` | Speed of each hop, in ms |
| `maxSteps` | `number` | `0` | Longest walk worth taking; a longer jump goes straight there. `0` is no limit |

## Component props

Same names and defaults as the config table above.

## Events

| Event | Payload | When |
| --- | --- | --- |
| `walkStart` | `number` | A walk began; the payload is how many hops it will take |
| `walkEnd` | — | The walk reached its target, was abandoned, or was interrupted |

## API

`host.modules.stepThrough`:

| Member | Type | Description |
| --- | --- | --- |
| `enabled` | `boolean` | Whether jumps are being walked |
| `walking` | `boolean` | True while a walk is in flight |
| `enable()` / `disable()` | `() => void` | Turn walking on or off at runtime |
| `stop()` | `() => void` | Abandon the walk and stay where it got to |

## What it covers

While mounted it wraps `slideTo` and `slideToLoop` on the engine, so **every** caller walks
without knowing anything about it: pagination, a11y, the host's own `goTo`, and your own
calls. A jump has to be caught on the way *in* — by the time a snapshot lands, the move has
already been committed — which is why this is a wrapper rather than a watcher. The originals
are restored when the component unmounts.

Left alone deliberately:

- **`slideNext` / `slidePrev`** are single hops already, so navigation buttons, keyboard,
  mousewheel and autoplay behave exactly as before.
- **A speed-0 move** goes straight through, so `slideReset` and any jump you asked to be
  instant never crawls.
- **Dragging** abandons the walk in flight rather than fighting the finger.

Each hop is taken with `slideNext`/`slidePrev` rather than `slideTo`, because those are the
only pair that can cross the join under `loop` — hopping backward past the first slide has no
index to name. Under `loop` the walk also takes the **short way round**, so a card two behind
is reached with two backward hops instead of `total - 2` forward ones. A tie — the card
exactly opposite — always turns forward, since choosing by anything but a fixed rule reads as
a glitch.
