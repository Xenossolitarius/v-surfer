# Components

## `<Surfer>`

The slider root. It harvests `<Item>` children, drives the engine, and renders the container/wrapper/slides.

### Common props

`<Surfer>` forwards ~50 engine params as reactive props. The most common:

| Prop | Type | Description |
| --- | --- | --- |
| `slidesPerView` | `number \| 'auto'` | Slides visible at once. |
| `spaceBetween` | `number` | Gap between slides, in px. |
| `direction` | `'horizontal' \| 'vertical'` | Scroll axis. |
| `loop` | `boolean \| object` | Infinite looping. |
| `centeredSlides` | `boolean` | Center the active slide. |
| `freeMode` | `boolean \| object` | Momentum / free scrolling. |
| `speed` | `number` | Transition duration in ms. |
| `initialSlide` | `number` | Starting index. |
| `slidesPerGroup` | `number` | Slides advanced per swipe. |
| `autoHeight` | `boolean` | Size the wrapper to the active slide. |
| `rtl` | `boolean` | Right-to-left layout. |
| `virtual` | `boolean \| object` | Render only the visible window. |
| `cssMode` | `boolean` | Native CSS scroll-snap mode. |

Unset props fall through to the engine's own defaults — an unspecified prop is omitted from the param payload rather than sent as `undefined`.

Grouped object props are also accepted (`:centered`, `:group`, `:touch`, `:free-mode`, `:virtual`); a flat sibling prop always wins over the same key inside a group object.

### Modules & config

```vue
<Surfer :modules="[NavigationModule, AutoplayModule]" :config="{ autoplay: { delay: 2500 } }">
```

- `:modules` — the array of `*Module` objects to activate. See [Modules](./modules).
- `:config` — per-module options keyed by module name.

### Events

`<Surfer>` emits every core engine event as a Vue event:

```vue
<Surfer @slide-change="onChange" @reach-end="loadMore" />
```

See [Events](./events) for the full list and the programmatic `host.on()` API.

### Named slots

Four positional slots render around the slides, in addition to the default slot:

| Slot | Position |
| --- | --- |
| `container-start` | Inside the container, before the wrapper |
| `wrapper-start` | Inside the wrapper, before the slides |
| `wrapper-end` | Inside the wrapper, after the slides |
| `container-end` | Inside the container, after the wrapper |

```vue
<Surfer>
  <Item v-for="n in 5" :key="n">{{ n }}</Item>
  <template #container-end>
    <div class="custom-overlay" />
  </template>
</Surfer>
```

Module components like `<Navigation />` and `<Pagination />` are just placed in the default slot — `<Surfer>` harvests them as "chrome" automatically.

## `<Item>`

Authors a single slide. `<Item>` renders nothing itself — `<Surfer>` harvests its template and renders it inside a `.v-surfer-slide` element with the engine's per-slide flags.

The slide element is customizable from the `<Item>`: `tag` names it (default `'div'`), and any other attribute — `class`, `style`, `id`, `data-*`, listeners — falls through to it, merged with the engine's own classes and layout styles (which win on conflict). So instead of nesting a card inside the slide, the slide can *be* the card:

```vue
<Item v-for="g in games" :key="g.id" :data="g" tag="li" class="game-card">
  {{ g.title }}
</Item>
<!-- <li class="v-surfer-slide game-card">…</li> — no extra wrapper element -->
```

### Scoped-slot props

The default slot receives the slide's reactive flags:

| Prop | Type | Description |
| --- | --- | --- |
| `index` | `number` | Layout index (loop clones included). |
| `realIndex` | `number` | Original index in the source list. |
| `isActive` | `boolean` | The active slide. |
| `isPrev` / `isNext` | `boolean` | Adjacent to active. |
| `isVisible` | `boolean` | Any part is in view. |
| `isFullyVisible` | `boolean` | Entirely in view. |
| `isNear` | `boolean` | Within `nearRange` slides of the visible ones (default 1). |
| `progress` | `number` | Position relative to the active spot, in slides: `0` there, `1` one behind, `-1` one ahead. |
| `data` | `unknown` | The `:data` prop value, passed through. |

```vue
<Item v-for="g in games" :key="g.id" :data="g" v-slot="{ isActive, data }">
  <GameCard :game="data" :featured="isActive" />
</Item>
```

For the same state via a composable in a deeper component, see [`useSurferSlide()`](./composables#usesurferslide).

#### Lazy media with `isNear`

`isNear` is true for the visible slides and the `nearRange` slides either side of them (`<Surfer :near-range>`, default 1), so a plain `v-if` loads media just before it scrolls into view. Before the container is measured, the slides `slidesPerView` would show count as visible, so server-rendered markup already includes the first images.

```vue
<Item v-for="p in photos" :key="p.id" v-slot="{ isNear }">
  <img v-if="isNear" :src="p.src" :alt="p.alt" />
</Item>
```

`isNear` turns false again when the slide moves away, which unmounts the media: right for video, which should stop. To keep an image once it has loaded, remember it:

```vue
<script setup>
const loaded = reactive(new Set())
</script>

<Item v-for="p in photos" :key="p.id" v-slot="{ isNear }">
  <img v-if="isNear || loaded.has(p.id)" :src="p.src" :alt="p.alt" @load="loaded.add(p.id)" />
</Item>
```

#### Parallax with `progress`

`progress` follows the strip frame by frame, `0` at the active spot, so it can drive any per-slide motion straight from the template:

```vue
<Item v-for="s in scenes" :key="s.id" v-slot="{ progress }">
  <h2 :style="{ transform: `translateX(${progress * 120}px)`, opacity: 1 - Math.abs(progress) }">
    {{ s.title }}
  </h2>
</Item>
```
