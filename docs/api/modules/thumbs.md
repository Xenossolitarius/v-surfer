# Thumbs

Use another slider as this one's thumbnail strip. Module object `ThumbsModule`, component `<Thumbs>`, config key `thumbs`. No rendered chrome.

`<Thumbs>` goes in the **main** slider and points at the thumbs slider:

- a click on a thumb moves the main slider to that slide;
- the thumb(s) matching the main slider's active slide get `v-surfer-slide-thumb-active`, and the thumbs container gets `v-surfer-thumbs`;
- when the active thumb is out of view, the thumbs slider scrolls to it.

Thumbs are matched to slides by real index, so either slider may `loop`.

## Usage

```vue
<script setup>
import { shallowRef } from 'vue'
import { Surfer, Item, Thumbs, ThumbsModule } from 'v-surfer'
import 'v-surfer/css'

const thumbs = shallowRef()
</script>

<template>
  <Surfer :modules="[ThumbsModule]" :slides-per-view="1">
    <Item v-for="p in photos" :key="p.id"><img :src="p.src" :alt="p.alt" /></Item>
    <Thumbs :surfer="thumbs" />
  </Surfer>

  <Surfer :slides-per-view="5" :space-between="8" :on-ready="(h) => (thumbs = h)">
    <Item v-for="p in photos" :key="p.id"><img :src="p.thumb" alt="" /></Item>
  </Surfer>
</template>

<style>
.v-surfer-thumbs .v-surfer-slide { opacity: 0.5; cursor: pointer; }
.v-surfer-thumbs .v-surfer-slide-thumb-active { opacity: 1; }
</style>
```

The thumbs slider may also be built with [`useSurferHost()`](/api/composables#usesurferhost) and passed to its `<Surfer :host>`; then it exists before either slider mounts. A host that arrives later, like the `onReady` one above, is picked up when it does.

A thumb is clicked with a native `click`, so a `<button>` inside a thumb works from the keyboard as well. The click a browser fires at the end of a drag across the thumbs is ignored.

## Config parameters

Passed as `<Thumbs>` props or via `:config="{ thumbs: { … } }"`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `surfer` | `ModuleHost \| null` | — | The thumbs slider's host |
| `slideThumbActiveClass` | `string` | `'v-surfer-slide-thumb-active'` | Class on the active thumb(s) |
| `thumbsContainerClass` | `string` | `'v-surfer-thumbs'` | Class on the thumbs slider's container |
| `multipleActiveThumbs` | `boolean` | `true` | When the main slider shows several slides at once (`slidesPerView` > 1, not centered), mark a thumb for each |
| `autoScrollOffset` | `number` | `0` | Scroll the thumbs this many slides past the active thumb, in the direction of travel. Ignored when the thumbs slider loops |

## Slots

No slots.

## Related

To make any slider jump to a slide when it is tapped, without a second slider, use the `<Surfer>` prop [`slideToClickedSlide`](/api/components#behavioral-props).
