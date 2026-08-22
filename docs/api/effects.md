# Effects

Transition effects are modules: an `Effect*Module` object plus a component and a stylesheet. They are **mutually exclusive** — activate one at a time — and most assume `slidesPerView: 1`. Options are passed via `<Surfer :config>` keyed by the effect name. None of the effect stylesheets expose CSS custom properties; tune them through their config options.

```vue
<script setup>
import { Surfer, Item, EffectFade, EffectFadeModule } from 'v-surfer'
import 'v-surfer/css'
import 'v-surfer/css/effect-fade'
</script>

<template>
  <Surfer :modules="[EffectFadeModule]" :slides-per-view="1">
    <Item v-for="n in 5" :key="n">Slide {{ n }}</Item>
    <EffectFade />
  </Surfer>
</template>
```

| Effect | Module / component | Config key | Stylesheet |
| --- | --- | --- | --- |
| Fade | `EffectFadeModule` / `<EffectFade>` | `fade` | `v-surfer/css/effect-fade` |
| Flip | `EffectFlipModule` / `<EffectFlip>` | `flip` | `v-surfer/css/effect-flip` |
| Coverflow | `EffectCoverflowModule` / `<EffectCoverflow>` | `coverflow` | `v-surfer/css/effect-coverflow` |
| Creative | `EffectCreativeModule` / `<EffectCreative>` | `creative` | `v-surfer/css/effect-creative` |
| Cube | `EffectCubeModule` / `<EffectCube>` | `cube` | `v-surfer/css/effect-cube` |
| Cards | `EffectCardsModule` / `<EffectCards>` | `cards` | `v-surfer/css/effect-cards` |
| Drum | `EffectDrumModule` / `<EffectDrum>` | `drum` | `v-surfer/css/effect-drum` |
| Deck | `EffectDeckModule` / `<EffectDeck>` | `deck` | `v-surfer/css/effect-deck` |

## Fade

Cross-dissolve between slides.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `crossFade` | `boolean` | `false` | Fade the outgoing slide out as the next fades in (vs. stacking) |

```vue
<Surfer :modules="[EffectFadeModule]" :slides-per-view="1" :config="{ fade: { crossFade: true } }">
  <Item v-for="n in 5" :key="n">{{ n }}</Item>
  <EffectFade />
</Surfer>
```

No CSS custom properties.

## Flip

3D flip between slides.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `slideShadows` | `boolean` | `true` | Render shadows on the flipping faces |
| `limitRotation` | `boolean` | `true` | Clamp rotation to ±90° |

```vue
<Surfer :modules="[EffectFlipModule]" :slides-per-view="1" :config="{ flip: { slideShadows: true } }">
  <Item v-for="n in 5" :key="n">{{ n }}</Item>
  <EffectFlip />
</Surfer>
```

No CSS custom properties.

## Coverflow

3D coverflow with depth and rotation.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `rotate` | `number` | `50` | Rotation of side slides (°) |
| `stretch` | `number` | `0` | Space between slides (px) |
| `depth` | `number` | `100` | Z-axis depth offset (px) |
| `scale` | `number` | `1` | Scale of side slides |
| `modifier` | `number` | `1` | Multiplier applied to the effect |
| `slideShadows` | `boolean` | `true` | Render edge shadows |

```vue
<Surfer
  :modules="[EffectCoverflowModule]"
  :slides-per-view="'auto'"
  :centered-slides="true"
  :config="{ coverflow: { rotate: 50, depth: 100, modifier: 1, slideShadows: true } }"
>
  <Item v-for="n in 7" :key="n">{{ n }}</Item>
  <EffectCoverflow />
</Surfer>
```

No CSS custom properties.

## Creative

Fully custom per-slide transforms for the incoming (`next`) and outgoing (`prev`) slides.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `limitProgress` | `number` | `1` | How many slides ahead/behind receive the transform |
| `shadowPerProgress` | `boolean` | `false` | Scale shadow opacity with progress |
| `progressMultiplier` | `number` | `1` | Multiplier applied to progress |
| `perspective` | `boolean` | `true` | Apply 3D perspective (adds `v-surfer-3d`) |
| `prev` | `object` | `{ translate: [0,0,0], rotate: [0,0,0], opacity: 1, scale: 1 }` | Transform for the outgoing slide |
| `next` | `object` | `{ translate: [0,0,0], rotate: [0,0,0], opacity: 1, scale: 1 }` | Transform for the incoming slide |

`translate` and `rotate` are `[x, y, z]` tuples (translate in px, rotate in °).

```vue
<Surfer
  :modules="[EffectCreativeModule]"
  :slides-per-view="1"
  :config="{
    creative: {
      prev: { translate: ['-20%', 0, -1], opacity: 0 },
      next: { translate: ['100%', 0, 0] },
    },
  }"
>
  <Item v-for="n in 5" :key="n">{{ n }}</Item>
  <EffectCreative />
</Surfer>
```

No CSS custom properties.

## Cube

3D cube rotation.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `slideShadows` | `boolean` | `true` | Render shadows on the cube faces |
| `shadow` | `boolean` | `true` | Render the floor shadow under the cube |
| `shadowOffset` | `number` | `20` | Floor-shadow offset (px) |
| `shadowScale` | `number` | `0.94` | Floor-shadow scale |

```vue
<Surfer :modules="[EffectCubeModule]" :slides-per-view="1" :config="{ cube: { shadow: true, shadowOffset: 20 } }">
  <Item v-for="n in 5" :key="n">{{ n }}</Item>
  <EffectCube />
</Surfer>
```

No CSS custom properties.

## Cards

Stacked-cards effect, swiping the top card away.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `slideShadows` | `boolean` | `true` | Render shadows on stacked cards |
| `rotate` | `boolean` | `true` | Rotate cards in the stack |
| `perSlideRotate` | `number` | `2` | Rotation added per card in the stack (°) |
| `perSlideOffset` | `number` | `8` | Offset added per card in the stack (px) |

```vue
<Surfer :modules="[EffectCardsModule]" :slides-per-view="1" :config="{ cards: { perSlideOffset: 8, perSlideRotate: 2 } }">
  <Item v-for="n in 5" :key="n">{{ n }}</Item>
  <EffectCards />
</Surfer>
```

No CSS custom properties.

## Drum

Slot-machine reel: the slides are faces on a cylinder that rolls as you drag. Works on
both axes — `rotateX` for `direction: 'vertical'`, `rotateY` for horizontal (mirrored
under rtl). Faces half a list away wrap onto the far side of the cylinder, so the drum
closes on itself instead of unrolling; pair it with `loop` for an endless reel.

The reel shows **five faces** — the front one plus two either side — whatever the list
length; the rest are hidden past the quarter turn. Faces beyond the fifth go round the
back rather than widening the gaps between the visible ones.

Unlike the other effects, the drum wants **several slides in view**: at the default step
the cylinder's radius is about 1.5 faces, so it stands a little over three faces tall and
`:slides-per-view="4"` keeps the whole drum inside its window. It forces `centeredSlides`
(the front face is the active slide) and sizes `loopAdditionalSlides` to cover the visible
quarter turn, so a face only ever wraps to the other end of the reel out of sight.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `rotate` | `number \| 'auto'` | `'auto'` | Degrees of drum rotation between adjacent faces; `'auto'` uses 36°, opening out only when too few slides would leave a hole in the arc |
| `tilt` | `number` | `0` | Cants the whole barrel, in degrees: positive lifts the front of the drum and drops the back, negative the other way |
| `overflow` | `'fit' \| 'spill' \| 'clip'` | `'fit'` | What a canted drum does at the window's edge: shrink to stay inside, spill out of the box, or get cut off |
| `radius` | `number \| 'auto'` | `'auto'` | Cylinder radius (px); `'auto'` fits the faces edge-to-edge |
| `opacity` | `number` | `0.5` | Opacity floor at the quarter turn; `1` disables the falloff |
| `hideBackFace` | `boolean` | `true` | Hide the faces on the far side of the drum |
| `body` | `boolean \| 'auto'` | `'auto'` | Paint the barrel behind the faces, so the gaps `spaceBetween` opens show the drum instead of the page; `'auto'` paints it only when there is a gap |
| `slideShadows` | `boolean` | `true` | Darken each face's receding edge |

```vue
<Surfer
  :modules="[EffectDrumModule]"
  direction="vertical"
  :slides-per-view="4"
  :centered-slides="true"
  loop
  :config="{ drum: { rotate: 'auto', opacity: 0.5 } }"
>
  <Item v-for="n in 10" :key="n">{{ n }}</Item>
  <EffectDrum />
</Surfer>
```

`tilt` leans the drum off its axis so you view it from above or below, without changing
which slide is selected or where it sits. It turns the barrel about the axis across the
drum's own rotation axis, pivoting on the centred face: that face stays exactly where it is
and merely tips, while everything further round the circle hangs progressively lower. On a
vertical slider the same lean runs sideways instead. Each face keeps its place on the drum,
so the fade, the stacking order and the shadows are unaffected.

```vue
<Surfer
  :modules="[EffectDrumModule]"
  :slides-per-view="3"
  loop
  :config="{ drum: { tilt: 45 } }"
>
  <Item v-for="n in 10" :key="n">{{ n }}</Item>
  <EffectDrum />
</Surfer>
```

At `tilt: 45` on a 3-up horizontal drum the front face projects about 30% shorter (it is
tipped toward you) and its neighbours hang some 20px lower, the ones beyond them 85px —
the canted circle receding.

Leaning swings the outer faces past the drum's upright bounding box, so `overflow` decides
what happens at the edge. `'fit'`, the default, scales the barrel down by
whatever its own geometry needs: the factor follows in closed form from the radius, the
window's cross size and the container's perspective, so nothing leaves the box. How much
that costs depends on the window's shape — a 300×400 window at `tilt: 55` keeps 69% of full
size, while a wide 850×200 one at `tilt: 45` is down to 22%, because a drum whose radius is
twice the window's height simply cannot lean inside it. If the drum comes out smaller than
you want, reach for a gentler `tilt`, a smaller `radius`, or `'spill'`. `'spill'` keeps the drum full size and opens
the container so the faces show outside it. `'clip'` keeps it full size and lets the window
cut it off.

An upright drum (`tilt: 0`) emits no scaling and no lean at all, so it is unaffected by any
of this.

Opening the container is not something a stylesheet can do — the container's `overflow` is
written inline by `<Surfer>`, so `'spill'` goes through the effect descriptor's `overflow`
hook instead. An open window is still not a scroll container, so it cannot be scrolled out
of view by a focused control.

`hideBackFace` culls the far side of the cylinder, which is what makes the reel read as
solid. Turn it off and you see the far faces through any gap `spaceBetween` opens — showing
their backs, mirrored, as a real drum's inside would.

The far side can never fill those gaps, though. A sight line through a gap at angle `a`
leaves the cylinder at `180 − a`, and `sin a = sin(180 − a)`, so whatever sits opposite
projects to exactly the same place as the face beside the gap — at the default 36° step,
opposite a gap is always another gap. That is what `body` is for: it paints the barrel
itself, one panel per face, each overhanging half the gap at either end so neighbours meet
in the middle of it. `'auto'` (the default) paints it exactly when `spaceBetween` has
opened a gap, so a drum whose faces touch emits nothing extra. It closes the gaps *between*
faces — a short list with no `loop` does not reach all the way round, and stays open where
no face sits.

The faces wrap over the slide count, which leaves a seam at the very back where the last
face jumps to the other end. That jump is never animated — it would sweep the slide the
long way round, straight across the front of the reel — so the crossing face arrives
instantly, exactly as it already does mid-drag. Every face the viewer can see still glides.

`rotate: 'auto'` is 36° — the step at which ten faces close the cylinder exactly, and the
step the reel keeps for any longer list, wrapping the surplus faces onto the hidden back.
It opens the step out only when the list is too short to reach the ±90° silhouette, which
would let you see straight through the drum: four slides give one face per side, so they go
to 60° (`1.5 × 60 = 90`). What it deliberately does *not* do is spread the faces to
`360 / slideCount` to close the cylinder — that gives a *short* list a *wider* step, which
pushes its neighbours out of sight and leaves three faces showing instead of five. Pass a
number for full control; a step too small for the list leaves a wedge you can see through.

| Property | Default | Description |
| --- | --- | --- |
| `--v-surfer-drum-body-color` | `#1c1c22` | The barrel's surface, behind the faces |

## Deck

A fanned stack of cards: every slide sits on the centre of the window, spread sideways and
pushed back a step at a time. Nothing rotates and, by default, nothing is scaled — the
container's `perspective` is what shrinks the cards as they recede, which is what keeps a
deck reading as one stack seen face-on rather than a carousel curving away.

The deck wants **cards narrower than the window**, or the front one covers the whole stack:
`:slides-per-view="1.25"` leaves each card at 80% of the window, which is the proportion the
design this came from uses. It forces `centeredSlides` (the front card is the active slide)
and sizes `loopAdditionalSlides` to keep the stack populated either side.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `spread` | `number \| string` | `'12%'` | How far each step fans out along the axis. A number is px; a string is any CSS length, so `'12%'` is a share of the card's own width and holds as it resizes |
| `depth` | `number` | `150` | How far each step recedes from the viewer, in px |
| `limit` | `number \| 'auto'` | `'auto'` | How many cards deep the stack goes each side; `'auto'` is half the list |
| `scale` | `number` | `1` | Size of the deepest card, as a fraction. `1` leaves the shrinking to the perspective |
| `opacity` | `number` | `1` | Opacity of the deepest card. `1` disables the falloff |
| `shuffle` | `boolean` | `true` | Send the arriving card behind the stack for the length of the move |
| `slideShadows` | `boolean` | `true` | Darken each card by how deep in the stack it sits |

```vue
<Surfer
  :modules="[EffectDeckModule]"
  :slides-per-view="1.25"
  loop
  :config="{ deck: { spread: '12%', depth: 150 } }"
>
  <Item v-for="n in 6" :key="n">{{ n }}</Item>
  <EffectDeck />
</Surfer>
```

`shuffle` is the animation, and it is the reason this effect exists rather than being a
`creative` preset. The card being promoted to the front travels **behind** the stack and
takes the top only once it lands; painted in front from the start of the move, it cuts
straight through every card it passes. It is derived from the move itself, so there is no
timing to configure and nothing to keep in sync with `speed`. Turn it off and the paint
order follows depth at all times.

The fan is a closed ring, like the drum's cylinder: the card half a list away sits at the
far edge of the stack rather than trailing off one side, and `limit` pins anything deeper
so a long list piles up at the back instead of marching out of the window. A card changing
sides at the seam is not animated across the fan — see the drum's note on the same seam.

Pair it with [`stepThrough`](./modules/step-through.md) to make a jump of several cards
shuffle through the ones in between instead of sliding straight there.

No CSS custom properties.
