# Loop & Few Slides

Loop mode does **not** clone slides. It rotates the real ones: as you approach an edge, slides from the far end are physically re-parked on the near end and the translate is compensated, so every slide stays a single live component instance — state, events, and reactivity intact.

That model has one hard rule.

## The minimum-slides rule

Loop rotation needs enough real slides to fill the viewport **and** a rotation buffer at the same time:

```
slides ≥ ceil(slidesPerView) + buffer
buffer = max(slidesPerGroup, ceil(visible count))   // 'auto' mode
       + loop.additionalSlides
```

Below that minimum, loop rotation is disabled — the surfer clamps at the edges like a non-loop slider — and a console warning explains the numbers.

::: warning `loop.additionalSlides` raises the minimum
The buffer draws from your **real** slides; `additionalSlides` does not create any. Every extra buffer slide *increases* the number of slides loop mode needs. If you're below the minimum, adding `additionalSlides` moves you further away from it, never closer.
:::

Example: three `277px` slides in a `360px` viewport (`slides-per-view="auto"`, ~2 visible) need at least `2 + 2 = 4` slides to loop — and `2 + 5 = 7` with `additionalSlides: 3`.

## Fixing it

Three options, cheapest first.

### 1. Add more slides

If the design allows it, just render more distinct slides past the minimum.

### 2. `rewind` instead of loop

One line, pagination stays correct:

```vue
<Surfer rewind :slides-per-view="'auto'" :space-between="12">
```

`slideNext` from the last slide animates back to the first (and vice versa). The trade-off: the wrap is a visible backward sweep across the whole strip, not a seamless continuation.

### 3. Duplicate the slides yourself

For a true seamless loop, render your slide list `k` times so the total clears the minimum. Duplicates made with `v-for` are real component instances, so nothing breaks — but two things need care: **keys** and **pagination**.

```vue
<script setup>
const SLIDES = [
  { id: 'bonus', /* … */ },
  { id: 'games', /* … */ },
  { id: 'welcome', /* … */ },
]
// 3 distinct slides, ~2 visible → minimum 4: render the list twice (6 real slides).
const LOOPED = [...SLIDES, ...SLIDES].map((s, i) => ({ ...s, key: `${s.id}-${i}` }))
</script>

<template>
  <Surfer :modules="[PaginationModule]" loop slides-per-view="auto" :space-between="12">
    <Item v-for="s in LOOPED" :key="s.key" :data="s" />
    <Pagination>
      <!-- 6 real slides, 3 logical dots: render index < N, map active via realIndex % N -->
      <template #bullet="{ index, realIndex, goTo }">
        <button
          v-if="index < SLIDES.length"
          type="button"
          :class="['dot', { active: realIndex % SLIDES.length === index }]"
          @click="goTo(nearestCopy(index, realIndex))"
        />
      </template>
    </Pagination>
  </Surfer>
</template>
```

The `#bullet` slot's `realIndex` prop is the active **real** slide index; `realIndex % SLIDES.length` folds the copies onto one logical dot.

`goTo(index)` would always jump to the *first* copy — from the second copy that animates the long way around. Pick the nearest copy instead:

```ts
// Candidates are index, index + N, index + 2N, …; loop rotation preserves the
// circular order of real indexes, so plain circular distance picks the true
// nearest copy.
function nearestCopy(index: number, realIndex: number): number {
  const total = LOOPED.length
  let best = index
  let bestDist = Infinity
  for (let c = index; c < total; c += SLIDES.length) {
    const d = Math.abs(c - realIndex)
    const dist = Math.min(d, total - d)
    if (dist < bestDist) {
      bestDist = dist
      best = c
    }
  }
  return best
}
```

Duplication's inherent costs: screen readers encounter each slide's content twice, and stateful slide content (videos, form inputs) lives independently in each copy. For display/marketing carousels neither usually matters.
