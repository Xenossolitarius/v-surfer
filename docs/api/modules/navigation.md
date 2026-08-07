# Navigation

Prev / next buttons. Module object `NavigationModule`, component `<Navigation>`, config key `navigation`.

## Usage

```vue
<script setup>
import { Surfer, Item, Navigation, NavigationModule } from 'v-surfer'
import 'v-surfer/css'
import 'v-surfer/css/navigation'
</script>

<template>
  <Surfer :modules="[NavigationModule]" :slides-per-view="1">
    <Item v-for="n in 5" :key="n">Slide {{ n }}</Item>
    <Navigation />
  </Surfer>
</template>
```

## Config parameters

Passed as `<Navigation>` props or via `:config="{ navigation: { … } }"`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | Activate the module |
| `prevText` | `string` | — | Text content of the prev button |
| `nextText` | `string` | — | Text content of the next button |
| `hideOnClick` | `boolean` | `false` | Toggle button visibility on slider click |
| `hiddenClass` | `string` | `'v-surfer-button-hidden'` | Class applied when hidden |

## Component props

| Prop | Type | Default |
| --- | --- | --- |
| `prevText` | `string` | `undefined` |
| `nextText` | `string` | `undefined` |
| `tag` | `string` | `'div'` — root element tag (e.g. `'nav'`) |

Extra attributes on `<Navigation>` (`class`, `aria-*`, …) fall through to the root element next to `v-surfer-navigation`.

## Slots

Both slots are optional and apply per button. With no slot, the default `<button>` (with `prevText` / `nextText`) is rendered. When you provide a slot you supply the whole button element; the component keeps owning the `.v-surfer-navigation` container, the edge-guarded `navigate` handler, and the `hideOnClick` show/hide lifecycle.

| Slot | Slot props | Renders |
| --- | --- | --- |
| `#prev` | `NavigationButtonSlotProps` | The prev button |
| `#next` | `NavigationButtonSlotProps` | The next button |

`NavigationButtonSlotProps`:

| Prop | Type | Description |
| --- | --- | --- |
| `disabled` | `boolean` | `true` at a disabled edge (no slide that way, and not loop/rewind) |
| `navigate` | `() => void` | Navigate in this button's direction. Edge-guarded — a no-op at the disabled edge |
| `buttonClass` | `string[]` | The default button class list (`v-surfer-button-prev`/`-next`, plus `-disabled` at the edge and the hidden class). Spread it to keep the library's styling hooks |

```vue
<template>
  <Surfer :modules="[NavigationModule]" :slides-per-view="1">
    <Item v-for="n in 5" :key="n">Slide {{ n }}</Item>
    <Navigation>
      <template #prev="{ disabled, navigate, buttonClass }">
        <button :class="buttonClass" :disabled="disabled" aria-label="Previous slide" @click="navigate">‹</button>
      </template>
      <template #next="{ disabled, navigate, buttonClass }">
        <button :class="buttonClass" :disabled="disabled" aria-label="Next slide" @click="navigate">›</button>
      </template>
    </Navigation>
  </Surfer>
</template>
```

## Host API

`host.modules.navigation` exposes the module's scoped emitter only (`{ emit }`); navigate via the host methods [`next()` / `prev()` / `goTo()`](/api/host#navigation-methods).

## Events

Delivered via `host.on()` and emitted on the `<Navigation>` component.

| Event | Payload | Fires when |
| --- | --- | --- |
| `navigationNext` | — | The next button activates |
| `navigationPrev` | — | The prev button activates |
| `navigationShow` | — | Buttons become visible (`hideOnClick`) |
| `navigationHide` | — | Buttons become hidden (`hideOnClick`) |

## Markup

```html
<div class="v-surfer-navigation">
  <button class="v-surfer-button-prev" type="button">…</button>
  <button class="v-surfer-button-next" type="button">…</button>
</div>
```

## CSS classes

| Class | Applied to |
| --- | --- |
| `v-surfer-navigation` | Wrapper element |
| `v-surfer-button-prev` / `v-surfer-button-next` | The buttons |
| `v-surfer-button-disabled` | A button at the edge (no loop/rewind) |
| `v-surfer-button-hidden` | Both buttons when hidden (`hideOnClick`) |

## CSS variables

| Variable | Purpose |
| --- | --- |
| `--v-surfer-navigation-color` | Button color |
| `--v-surfer-navigation-size` | Arrow size |
| `--v-surfer-navigation-top-offset` | Vertical position |
| `--v-surfer-navigation-sides-offset` | Horizontal inset |
| `--v-surfer-theme-color` | Inherited accent fallback |

## Example

```vue
<script setup>
import { Surfer, Item, Navigation, NavigationModule } from 'v-surfer'
import 'v-surfer/css'
import 'v-surfer/css/navigation'
</script>

<template>
  <Surfer
    :modules="[NavigationModule]"
    :slides-per-view="1"
    :config="{ navigation: { hideOnClick: true } }"
    style="--v-surfer-navigation-color: #0ca5b0"
  >
    <Item v-for="n in 6" :key="n">Slide {{ n }}</Item>
    <Navigation />
  </Surfer>
</template>
```
