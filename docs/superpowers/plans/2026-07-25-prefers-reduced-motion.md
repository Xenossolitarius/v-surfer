# Prefers-reduced-motion Awareness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make v-surfer respect the OS `prefers-reduced-motion` setting by default — snapping slide/effect transitions instantly and stopping autoplay — with a toggle that defaults on.

**Architecture:** A reactive composable (`usePrefersReducedMotion`) detects the media query (SSR-safe). `<Surfer>` resolves `reducedMotion prop && OS-prefers` into a `host.reducedMotion` ref, which (a) drives a reactive engine param override `speed: 0` — the primary, engine-consistent mechanism — and (b) toggles a `v-surfer-reduced-motion` container class whose CSS forces `transition-duration: 0ms !important` as a safety net for explicit per-call speeds. `<SurferAutoplay>` reads `host.reducedMotion` and stops auto-advancing unless its `respectReducedMotion` escape hatch is off.

**Tech Stack:** Vue 3 (`defineComponent`, composables), TypeScript, Vitest 4 (happy-dom unit env), `@vue/test-utils`, CSS.

## Global Constraints

- **Design spec:** `docs/superpowers/specs/2026-07-25-prefers-reduced-motion-design.md` — the authority for behavior.
- **SSR-safe:** No `matchMedia` access on the server; initial client render must match the server render (no `v-surfer-reduced-motion` class until after mount) to avoid hydration mismatch.
- **Defaults on:** `reducedMotion` (Surfer) and `respectReducedMotion` (autoplay) both default `true`.
- **No public event** for reduced-motion state; expose only the read-only `host.reducedMotion` ref.
- **Prop convention:** DOM/behavior props on `<Surfer>` are declared with an explicit `default` (e.g. `grabCursor` default `false`, `resizeObserver` default `true`) — NOT the `default: undefined` engine-param convention. `reducedMotion` is a behavior prop, default `true`.
- **Run unit tests:** `pnpm exec vitest run --project unit <path>` (happy-dom). The `unit` project already loads `test/setup/dom-shims.ts` (shims `matchMedia` to `matches: false`).
- **Lint/format gate:** `pnpm exec oxlint` and `pnpm exec oxfmt` must pass (the repo's `pnpm check`).

---

### Task 1: `usePrefersReducedMotion` composable

**Files:**
- Create: `src/vue/use-prefers-reduced-motion.ts`
- Test: `test/vue/use-prefers-reduced-motion.test.ts`

**Interfaces:**
- Consumes: nothing (leaf).
- Produces: `usePrefersReducedMotion(): ShallowRef<boolean>` — reactive `prefers-reduced-motion: reduce` state. `false` on the server and on the initial client render; updated after mount and kept in sync via the media query's `change` event. Must be called from within a component `setup()` (uses `onMounted`/`onBeforeUnmount`).

- [ ] **Step 1: Write the failing test**

Create `test/vue/use-prefers-reduced-motion.test.ts`:

```ts
import { describe, it, expect, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { usePrefersReducedMotion } from '../../src/vue/use-prefers-reduced-motion';

// Install a controllable matchMedia BEFORE mounting; returns a setter that flips
// `matches` and fires the registered `change` listeners, plus a restore fn.
function installMatchMedia(matches: boolean) {
  const listeners = new Set<() => void>();
  const mql = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
    addListener: (cb: () => void) => listeners.add(cb),
    removeListener: (cb: () => void) => listeners.delete(cb),
    dispatchEvent: () => false,
  };
  const original = window.matchMedia;
  window.matchMedia = (() => mql) as typeof window.matchMedia;
  return {
    set(v: boolean) {
      mql.matches = v;
      listeners.forEach((cb) => cb());
    },
    restore() {
      window.matchMedia = original;
    },
  };
}

// Render the composable's value into the DOM so the test observes it via text().
// (Do NOT expose the ref and read wrapper.vm.prefers.value — @vue/test-utils
// auto-unwraps an exposed ref on wrapper.vm, making `.value` undefined.)
const Probe = defineComponent({
  setup() {
    const prefers = usePrefersReducedMotion();
    return () => h('div', prefers.value ? 'reduce' : 'no-preference');
  },
});

let mm: ReturnType<typeof installMatchMedia> | undefined;
afterEach(() => mm?.restore());

describe('usePrefersReducedMotion', () => {
  it('reflects the initial matchMedia value after mount', async () => {
    mm = installMatchMedia(true);
    const wrapper = mount(Probe);
    await flushPromises();
    expect(wrapper.text()).toBe('reduce');
    wrapper.unmount();
  });

  it('reacts to a media query change event', async () => {
    mm = installMatchMedia(false);
    const wrapper = mount(Probe);
    await flushPromises();
    expect(wrapper.text()).toBe('no-preference');
    mm.set(true);
    await flushPromises();
    expect(wrapper.text()).toBe('reduce');
    wrapper.unmount();
  });

  it('stays false when matchMedia is unavailable', async () => {
    const original = window.matchMedia;
    // @ts-expect-error deliberately remove for the unsupported path
    delete window.matchMedia;
    const wrapper = mount(Probe);
    await flushPromises();
    expect(wrapper.text()).toBe('no-preference');
    wrapper.unmount();
    window.matchMedia = original;
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run --project unit test/vue/use-prefers-reduced-motion.test.ts`
Expected: FAIL — cannot resolve `../../src/vue/use-prefers-reduced-motion` (module does not exist).

- [ ] **Step 3: Write minimal implementation**

Create `src/vue/use-prefers-reduced-motion.ts`:

```ts
import { shallowRef, onMounted, onBeforeUnmount, type ShallowRef } from 'vue';

const QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Reactive `prefers-reduced-motion: reduce` state. SSR-safe: `false` on the
 * server and on the initial client render (so hydration matches the server
 * output), then updated to the real value after mount and kept in sync via the
 * media query's `change` event. Must be called from a component `setup()`.
 */
export function usePrefersReducedMotion(): ShallowRef<boolean> {
  const prefers = shallowRef(false);
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return prefers;
  }
  const mql = window.matchMedia(QUERY);
  const update = (): void => {
    prefers.value = mql.matches;
  };
  onMounted(() => {
    update();
    mql.addEventListener('change', update);
  });
  onBeforeUnmount(() => mql.removeEventListener('change', update));
  return prefers;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run --project unit test/vue/use-prefers-reduced-motion.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/vue/use-prefers-reduced-motion.ts test/vue/use-prefers-reduced-motion.test.ts
git commit -m "feat: add usePrefersReducedMotion composable"
```

---

### Task 2: Expose `reducedMotion` ref on the host

**Files:**
- Modify: `src/vue/module-host.ts` (add field to `CoreHost` interface; create + expose the ref in `useSurferHost`)
- Test: `test/vue/reduced-motion.test.ts` (new)

**Interfaces:**
- Consumes: nothing.
- Produces: `host.reducedMotion: ShallowRef<boolean>` — read-only resolved reduced-motion state, part of `CoreHost`. Defaults `false`; written by `<Surfer>` (Task 3). Read by `<SurferAutoplay>` (Task 5) and consumers via `useSurfer()`.

- [ ] **Step 1: Write the failing test**

Create `test/vue/reduced-motion.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { useSurferHost } from '../../src/vue/module-host';

describe('host.reducedMotion', () => {
  it('exposes a reactive boolean ref defaulting to false', () => {
    const host = useSurferHost();
    expect(host.reducedMotion.value).toBe(false);
    host.reducedMotion.value = true;
    expect(host.reducedMotion.value).toBe(true);
    host.dispose();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run --project unit test/vue/reduced-motion.test.ts`
Expected: FAIL — `host.reducedMotion` is `undefined` (`Cannot read properties of undefined (reading 'value')`).

- [ ] **Step 3: Add the field to the `CoreHost` interface**

In `src/vue/module-host.ts`, find the `enabled` documentation + field in the `CoreHost` interface:

```ts
  /** Interaction gate (frozen `surfer.enabled`). While false, drags do not start. */
  enabled: ShallowRef<boolean>;
  enable(): void;
  disable(): void;
```

Replace with (adds `reducedMotion` right after `disable()`):

```ts
  /** Interaction gate (frozen `surfer.enabled`). While false, drags do not start. */
  enabled: ShallowRef<boolean>;
  enable(): void;
  disable(): void;
  /**
   * Resolved `prefers-reduced-motion` state (Surfer's `reducedMotion` prop AND the
   * OS media query). Read-only for consumers; written by <Surfer>. When true, the
   * kit snaps transitions (via a `speed: 0` param override) and autoplay stops.
   */
  reducedMotion: ShallowRef<boolean>;
```

- [ ] **Step 4: Create + expose the ref in `useSurferHost`**

In `src/vue/module-host.ts`, find where `enabled` is created (near `paramOverrides`):

```ts
  const paramOverrides = shallowRef<Partial<EngineParamsInput>>({});
  const enabled = shallowRef(true);
```

Replace with:

```ts
  const paramOverrides = shallowRef<Partial<EngineParamsInput>>({});
  const enabled = shallowRef(true);
  const reducedMotion = shallowRef(false);
```

Then find the `enabled` wiring inside the `c: CoreHost` object literal:

```ts
      enabled,
      enable: () => {
        enabled.value = true;
      },
      disable: () => {
        enabled.value = false;
      },
```

Replace with (adds `reducedMotion,` after `disable`):

```ts
      enabled,
      enable: () => {
        enabled.value = true;
      },
      disable: () => {
        enabled.value = false;
      },
      reducedMotion,
```

(No change to the final `return { ...core, ... }` is needed — `reducedMotion` flows through the `...core` spread.)

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm exec vitest run --project unit test/vue/reduced-motion.test.ts`
Expected: PASS (1 test).

- [ ] **Step 6: Commit**

```bash
git add src/vue/module-host.ts test/vue/reduced-motion.test.ts
git commit -m "feat: expose read-only reducedMotion ref on the host"
```

---

### Task 3: `<Surfer>` wiring — prop, class, param override

**Files:**
- Modify: `src/vue/surfer.ts` (imports; add `reducedMotion` prop; detection + wiring in setup; render class)
- Test: `test/vue/reduced-motion.test.ts` (append)
- Test: `test/vue/reduced-motion.ssr.test.ts` (new — hydration safety)

**Interfaces:**
- Consumes: `usePrefersReducedMotion()` (Task 1); `host.reducedMotion`, `host.paramOverrides` (Task 2 + existing).
- Produces: `<Surfer reducedMotion?: boolean>` (default `true`). When resolved-active: container gets the `v-surfer-reduced-motion` class, `host.reducedMotion.value === true`, and `host.params.speed === 0`.

- [ ] **Step 1: Write the failing test (append to `test/vue/reduced-motion.test.ts`)**

Append these imports at the top of `test/vue/reduced-motion.test.ts` (keep the existing `useSurferHost` import):

```ts
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';
```

Then append this helper + describe block to the same file:

```ts
function installMatchMedia(matches: boolean) {
  const listeners = new Set<() => void>();
  const mql = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
    addListener: (cb: () => void) => listeners.add(cb),
    removeListener: (cb: () => void) => listeners.delete(cb),
    dispatchEvent: () => false,
  };
  const original = window.matchMedia;
  window.matchMedia = (() => mql) as typeof window.matchMedia;
  return {
    set(v: boolean) {
      mql.matches = v;
      listeners.forEach((cb) => cb());
    },
    restore() {
      window.matchMedia = original;
    },
  };
}

function mountSurfer(props: Record<string, unknown>) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      speed: 300,
      onReady: (h2: ModuleHost) => (host = h2),
      ...props,
    },
    slots: { default: () => Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })) },
  });
  return { wrapper, host: () => host! };
}

describe('<Surfer> reducedMotion', () => {
  it('adds the class and forces speed:0 when the OS prefers reduced motion', async () => {
    const mm = installMatchMedia(true);
    const { wrapper, host } = mountSurfer({});
    await flushPromises();
    expect(wrapper.classes()).toContain('v-surfer-reduced-motion');
    expect(host().reducedMotion.value).toBe(true);
    expect(host().params.speed).toBe(0);
    wrapper.unmount();
    mm.restore();
  });

  it('does nothing when the OS does not prefer reduced motion', async () => {
    const mm = installMatchMedia(false);
    const { wrapper, host } = mountSurfer({});
    await flushPromises();
    expect(wrapper.classes()).not.toContain('v-surfer-reduced-motion');
    expect(host().reducedMotion.value).toBe(false);
    expect(host().params.speed).toBe(300);
    wrapper.unmount();
    mm.restore();
  });

  it('honors reducedMotion=false even when the OS prefers reduced motion', async () => {
    const mm = installMatchMedia(true);
    const { wrapper, host } = mountSurfer({ reducedMotion: false });
    await flushPromises();
    expect(wrapper.classes()).not.toContain('v-surfer-reduced-motion');
    expect(host().reducedMotion.value).toBe(false);
    expect(host().params.speed).toBe(300);
    wrapper.unmount();
    mm.restore();
  });

  it('reacts when the media query flips off at runtime', async () => {
    const mm = installMatchMedia(true);
    const { wrapper, host } = mountSurfer({});
    await flushPromises();
    expect(host().params.speed).toBe(0);
    mm.set(false);
    await flushPromises();
    expect(wrapper.classes()).not.toContain('v-surfer-reduced-motion');
    expect(host().params.speed).toBe(300);
    wrapper.unmount();
    mm.restore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run --project unit test/vue/reduced-motion.test.ts`
Expected: FAIL — no `v-surfer-reduced-motion` class; `host().params.speed` stays `300` (wiring not implemented).

- [ ] **Step 3: Update imports in `src/vue/surfer.ts`**

Find the Vue import block at the top:

```ts
import {
  h,
  watch,
  defineComponent,
  onMounted,
  onUpdated,
  onBeforeUnmount,
  nextTick,
  provide,
  type PropType,
  type VNode,
} from 'vue';
```

Replace with (adds `computed`, `watchEffect`):

```ts
import {
  h,
  watch,
  watchEffect,
  computed,
  defineComponent,
  onMounted,
  onUpdated,
  onBeforeUnmount,
  nextTick,
  provide,
  type PropType,
  type VNode,
} from 'vue';
```

Then add the composable import after the existing `core-events` import. Find:

```ts
import { CORE_EVENT_NAMES } from './core-events';
```

Replace with:

```ts
import { CORE_EVENT_NAMES } from './core-events';
import { usePrefersReducedMotion } from './use-prefers-reduced-motion';
```

- [ ] **Step 4: Declare the `reducedMotion` prop**

In `src/vue/surfer.ts`, find the `grabCursor` prop declaration:

```ts
    grabCursor: { type: Boolean, default: false },
```

Replace with:

```ts
    grabCursor: { type: Boolean, default: false },
    // When true (default), snap transitions and stop autoplay while the OS
    // signals prefers-reduced-motion. Toggles the v-surfer-reduced-motion class
    // and a speed:0 engine param override. A behavior prop, not an engine param.
    reducedMotion: { type: Boolean, default: true },
```

- [ ] **Step 5: Wire detection + override in setup**

In `src/vue/surfer.ts`, find the end of the host destructure in `setup`:

```ts
    const {
      engine,
      state,
      containerEl,
      wrapperEl,
      slideEls,
      virtualTranslate,
      effectClasses,
      coreEmit,
      enabled,
    } = host;
```

Immediately AFTER that block, insert:

```ts

    // Prefers-reduced-motion: resolved state = the reducedMotion prop AND the OS
    // media query. Mirrored onto the host (read-only for consumers + modules), and
    // driving a reactive `speed: 0` param override so the engine itself snaps every
    // transition (never entering `animating`); the v-surfer-reduced-motion class
    // (added in render) is the CSS safety net for explicit per-call speeds.
    const prefersReducedMotion = usePrefersReducedMotion();
    const reducedMotionActive = computed(() => props.reducedMotion && prefersReducedMotion.value);
    watchEffect(() => {
      host.reducedMotion.value = reducedMotionActive.value;
    });
    watch(
      reducedMotionActive,
      (active) => {
        const overrides = { ...host.paramOverrides.value };
        if (active) overrides.speed = 0;
        else delete overrides.speed;
        host.paramOverrides.value = overrides;
      },
      { immediate: true },
    );
```

- [ ] **Step 6: Add the class in render**

In `src/vue/surfer.ts`, find the container class assembly in the render function:

```ts
          class: [...surferContainerClassNames(state.value), ...effectClasses.value],
```

Replace with:

```ts
          class: [
            ...surferContainerClassNames(state.value),
            ...(reducedMotionActive.value ? ['v-surfer-reduced-motion'] : []),
            ...effectClasses.value,
          ],
```

- [ ] **Step 7: Run test to verify it passes**

Run: `pnpm exec vitest run --project unit test/vue/reduced-motion.test.ts`
Expected: PASS (host ref test + 4 Surfer tests = 5 total).

- [ ] **Step 8: Write the SSR hydration-safety test**

Create `test/vue/reduced-motion.ssr.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';

describe('reducedMotion SSR', () => {
  it('renders without matchMedia and emits no reduced-motion class on the server', async () => {
    const app = createSSRApp({
      render: () =>
        h(
          Surfer,
          { slidesPerView: 1 },
          { default: () => Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })) },
        ),
    });
    const html = await renderToString(app);
    expect(html).toContain('v-surfer');
    expect(html).not.toContain('v-surfer-reduced-motion');
  });
});
```

- [ ] **Step 9: Run the SSR test to verify it passes**

Run: `pnpm exec vitest run --project ssr test/vue/reduced-motion.ssr.test.ts`
Expected: PASS (1 test). No `matchMedia` reference errors (the composable's `typeof window === 'undefined'` guard handles node).

- [ ] **Step 10: Commit**

```bash
git add src/vue/surfer.ts test/vue/reduced-motion.test.ts test/vue/reduced-motion.ssr.test.ts
git commit -m "feat: Surfer respects prefers-reduced-motion (class + speed:0 override)"
```

---

### Task 3b: Effect `paramOverrides` merge-safety

**Added mid-execution** after the Task 3 review found that effect modules
wholesale-replace `host.paramOverrides` (a single shared ref also written by
reduced-motion's `speed:0` and `changeDirection`'s `direction`), silently dropping
the reduced-motion override whenever any effect is active. The CSS net still
guarantees no visual motion, but the engine-consistency benefit is lost.

**Files:** create `src/vue/effects/effect-overrides.ts` + `test/vue/effects/effect-overrides.test.ts`; modify `src/vue/effects/base.ts` and `src/vue/effects/cube.ts`; create `test/vue/reduced-motion-effects.test.ts`.

**Fix:** effects track the keys they own and merge over foreign keys on publish
(`applyEffectOverrides`) and strip only their own keys on unmount
(`clearEffectOverrides`), instead of replacing the whole map / resetting to `{}`.

Full brief with exact code: `.superpowers/sdd/task-3b-brief.md`.

---

### Task 4: CSS safety-net rule in `core.css`

**Files:**
- Modify: `src/vue/styles/core.css`
- Test: `test/vue/styles-content.test.ts` (append an `it`)

**Interfaces:**
- Consumes: the `v-surfer-reduced-motion` container class (Task 3).
- Produces: a class-scoped `transition-duration: 0ms !important` rule covering the wrapper, slides, and effect shadow/cube elements.

- [ ] **Step 1: Write the failing test (append to `test/vue/styles-content.test.ts`)**

In `test/vue/styles-content.test.ts`, inside the existing `describe('core.css — re-homed + pruned', ...)` block, add this `it` after the existing ones:

```ts
  it('includes the reduced-motion transition-suppression rule', () => {
    const c = css();
    expect(c).toContain('.v-surfer-reduced-motion');
    // The rule must zero the duration with !important so it beats inline styles.
    const idx = c.indexOf('.v-surfer-reduced-motion');
    expect(c.slice(idx)).toContain('transition-duration: 0ms !important');
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run --project unit test/vue/styles-content.test.ts`
Expected: FAIL — `core.css` does not contain `.v-surfer-reduced-motion`.

- [ ] **Step 3: Add the CSS rule**

In `src/vue/styles/core.css`, find the end of the auto-height block:

```css
/* Auto Height */
.v-surfer-autoheight,
.v-surfer-autoheight .v-surfer-slide {
  height: auto;
}
.v-surfer-autoheight .v-surfer-wrapper {
  align-items: flex-start;
  transition-property: transform, height;
}
```

Immediately AFTER that block, insert:

```css
/* Reduced motion: snap every transition instantly. JS gates this via the
   v-surfer-reduced-motion class (so the reducedMotion prop can disable it) and
   also forces speed:0 on the engine; this rule is the safety net that neutralizes
   any explicit per-call speed a module or app passes. !important beats the inline
   transition-duration the wrapper and effects apply. */
.v-surfer-reduced-motion,
.v-surfer-reduced-motion .v-surfer-wrapper,
.v-surfer-reduced-motion .v-surfer-slide,
.v-surfer-reduced-motion .v-surfer-slide-shadow,
.v-surfer-reduced-motion .v-surfer-slide-shadow-left,
.v-surfer-reduced-motion .v-surfer-slide-shadow-right,
.v-surfer-reduced-motion .v-surfer-slide-shadow-top,
.v-surfer-reduced-motion .v-surfer-slide-shadow-bottom,
.v-surfer-reduced-motion .v-surfer-cube-shadow {
  transition-duration: 0ms !important;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run --project unit test/vue/styles-content.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/vue/styles/core.css test/vue/styles-content.test.ts
git commit -m "feat: add reduced-motion CSS safety-net rule to core.css"
```

---

### Task 5: `<SurferAutoplay>` respects reduced motion

**Files:**
- Modify: `src/vue/modules/autoplay.ts` (config field; prop; suppression logic)
- Test: `test/vue/autoplay-reduced-motion.test.ts` (new)

**Interfaces:**
- Consumes: `host.reducedMotion` (Task 2).
- Produces: `<SurferAutoplay respectReducedMotion?: boolean>` (default `true`) and `AutoplayConfig.respectReducedMotion?: boolean`. When `host.reducedMotion` is true and `respectReducedMotion` is true, autoplay does not auto-advance; it resumes when either turns off (if `enabled`).

- [ ] **Step 1: Write the failing test**

Create `test/vue/autoplay-reduced-motion.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import SurferAutoplay, { AutoplayModule } from '../../src/vue/modules/autoplay';
import type { ModuleHost } from '../../src/vue/module-host';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function installMatchMedia(matches: boolean) {
  const listeners = new Set<() => void>();
  const mql = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
    addListener: (cb: () => void) => listeners.add(cb),
    removeListener: (cb: () => void) => listeners.delete(cb),
    dispatchEvent: () => false,
  };
  const original = window.matchMedia;
  window.matchMedia = (() => mql) as typeof window.matchMedia;
  return {
    set(v: boolean) {
      mql.matches = v;
      listeners.forEach((cb) => cb());
    },
    restore() {
      window.matchMedia = original;
    },
  };
}

function mountAutoplay(autoplayProps: Record<string, unknown>) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      modules: [AutoplayModule],
      onReady: (h2: ModuleHost) => (host = h2),
    },
    slots: {
      default: () => [
        ...Array.from({ length: 5 }, (_, i) => h(Item, { data: i, key: i })),
        h(SurferAutoplay, { delay: 100, ...autoplayProps }),
      ],
    },
  });
  return { wrapper, host: () => host! };
}

describe('<SurferAutoplay> + reduced motion', () => {
  it('does not auto-advance when reduced motion is active', async () => {
    const mm = installMatchMedia(true);
    const { wrapper, host } = mountAutoplay({});
    await flushPromises();
    expect(host().reducedMotion.value).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();
    expect(host().state.value.activeIndex).toBe(0);
    wrapper.unmount();
    mm.restore();
  });

  it('keeps auto-advancing when respectReducedMotion is false', async () => {
    const mm = installMatchMedia(true);
    const { wrapper, host } = mountAutoplay({ respectReducedMotion: false });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(120);
    await flushPromises();
    expect(host().state.value.activeIndex).toBe(1);
    wrapper.unmount();
    mm.restore();
  });

  it('resumes auto-advancing when the media query turns off', async () => {
    const mm = installMatchMedia(true);
    const { wrapper, host } = mountAutoplay({});
    await flushPromises();
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();
    expect(host().state.value.activeIndex).toBe(0);
    mm.set(false);
    await flushPromises();
    await vi.advanceTimersByTimeAsync(120);
    await flushPromises();
    expect(host().state.value.activeIndex).toBe(1);
    wrapper.unmount();
    mm.restore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run --project unit test/vue/autoplay-reduced-motion.test.ts`
Expected: FAIL — the first test fails because autoplay still advances (activeIndex becomes 1) since suppression is not implemented.

- [ ] **Step 3: Add `respectReducedMotion` to `AutoplayConfig`**

In `src/vue/modules/autoplay.ts`, find the `AutoplayConfig` interface:

```ts
export interface AutoplayConfig {
  enabled?: boolean;
  delay?: number;
  reverseDirection?: boolean;
  stopOnLastSlide?: boolean;
  disableOnInteraction?: boolean;
  pauseOnMouseEnter?: boolean;
  waitForTransition?: boolean;
}
```

Replace with (adds `respectReducedMotion`):

```ts
export interface AutoplayConfig {
  enabled?: boolean;
  delay?: number;
  reverseDirection?: boolean;
  stopOnLastSlide?: boolean;
  disableOnInteraction?: boolean;
  pauseOnMouseEnter?: boolean;
  waitForTransition?: boolean;
  /** When true (default), stop auto-advancing while host.reducedMotion is set. */
  respectReducedMotion?: boolean;
}
```

- [ ] **Step 4: Add the `respectReducedMotion` prop**

In `src/vue/modules/autoplay.ts`, find the `SurferAutoplay` props:

```ts
  props: {
    enabled: { type: Boolean, default: true },
    delay: { type: Number, default: 3000 },
    reverseDirection: { type: Boolean, default: false },
    stopOnLastSlide: { type: Boolean, default: false },
    disableOnInteraction: { type: Boolean, default: false },
    pauseOnMouseEnter: { type: Boolean, default: false },
    waitForTransition: { type: Boolean, default: true },
  },
```

Replace with:

```ts
  props: {
    enabled: { type: Boolean, default: true },
    delay: { type: Number, default: 3000 },
    reverseDirection: { type: Boolean, default: false },
    stopOnLastSlide: { type: Boolean, default: false },
    disableOnInteraction: { type: Boolean, default: false },
    pauseOnMouseEnter: { type: Boolean, default: false },
    waitForTransition: { type: Boolean, default: true },
    respectReducedMotion: { type: Boolean, default: true },
  },
```

- [ ] **Step 5: Add a `shouldRun` gate**

In `src/vue/modules/autoplay.ts`, find the `edges` helper in `setup`:

```ts
    const edges = () => {
      const st = host.engine.state;
      return { isBeginning: st.isBeginning, isEnd: st.isEnd, slidesLength: st.slides.length };
    };
```

Immediately AFTER it, insert:

```ts

    // Autoplay runs only while enabled AND not suppressed by reduced motion. The
    // escape hatch (respectReducedMotion=false) keeps autoplay running under
    // reduced motion while transitions still snap (Surfer's speed:0 override).
    const shouldRun = (): boolean => {
      const enabled = cfg?.enabled ?? props.enabled ?? true;
      const respects = cfg?.respectReducedMotion ?? props.respectReducedMotion ?? true;
      return enabled && !(respects && (host.reducedMotion?.value ?? false));
    };
```

- [ ] **Step 6: Use `shouldRun` at mount**

In `src/vue/modules/autoplay.ts`, find the mount start condition inside `onMounted`:

```ts
      const enabled = cfg?.enabled ?? props.enabled ?? true;
      if (enabled) begin();
```

Replace with:

```ts
      if (shouldRun()) begin();
```

- [ ] **Step 7: Replace the enabled watch with a `shouldRun` watch**

In `src/vue/modules/autoplay.ts`, find:

```ts
    watch(
      () => cfg?.enabled ?? props.enabled ?? true,
      (on) => (on ? begin() : end()),
    );
```

Replace with:

```ts
    watch(shouldRun, (run) => {
      if (run) {
        if (!controller?.running) begin();
      } else {
        end();
      }
    });
```

- [ ] **Step 8: Run test to verify it passes**

Run: `pnpm exec vitest run --project unit test/vue/autoplay-reduced-motion.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 9: Run the existing autoplay suite to confirm no regression**

Run: `pnpm exec vitest run --project unit test/vue/autoplay.test.ts test/vue/autoplay-events.test.ts`
Expected: PASS (all existing autoplay tests still pass — default `respectReducedMotion` with the shimmed `matches:false` leaves behavior unchanged).

- [ ] **Step 10: Commit**

```bash
git add src/vue/modules/autoplay.ts test/vue/autoplay-reduced-motion.test.ts
git commit -m "feat: SurferAutoplay stops auto-advancing under reduced motion"
```

---

### Task 6: Documentation

**Files:**
- Modify: `docs/api/components.md` (Surfer `reducedMotion` prop; autoplay `respectReducedMotion` prop)
- Modify: `docs/api/host.md` (`host.reducedMotion` field)

**Interfaces:**
- Consumes: the public API from Tasks 2, 3, 5.
- Produces: user-facing docs. No test.

- [ ] **Step 1: Document the Surfer `reducedMotion` prop**

Open `docs/api/components.md`. Locate the `<Surfer>` props table (the table containing `grabCursor`). Add this row to that table (match the table's existing column count/format — the columns are the prop name, type, default, and description):

```markdown
| `reducedMotion` | `boolean` | `true` | When the OS signals `prefers-reduced-motion: reduce`, snap all slide/effect transitions instantly and stop autoplay. Set `false` to opt out. |
```

- [ ] **Step 2: Document the autoplay `respectReducedMotion` prop**

In `docs/api/components.md`, locate the `<SurferAutoplay>` props table (the table containing `waitForTransition`). Add this row:

```markdown
| `respectReducedMotion` | `boolean` | `true` | Stop auto-advancing while `prefers-reduced-motion` is active. Set `false` to keep autoplay running (transitions still snap). |
```

- [ ] **Step 3: Document the `host.reducedMotion` field**

Open `docs/api/host.md`. Locate the section/table listing host state fields (the one containing `enabled`). Add an entry describing:

```markdown
### `reducedMotion`

`ShallowRef<boolean>` (read-only). The resolved reduced-motion state — `true` when the `<Surfer :reduced-motion>` prop is on **and** the OS signals `prefers-reduced-motion: reduce`. While `true`, the kit snaps transitions (via a `speed: 0` engine param override) and autoplay stops. Read it via `useSurfer()` to adapt your own UI; there is no corresponding event.
```

(If `docs/api/host.md` uses a table for these fields rather than sub-sections, add a `| reducedMotion | ShallowRef<boolean> | ... |` row matching the table's format instead.)

- [ ] **Step 4: Commit**

```bash
git add docs/api/components.md docs/api/host.md
git commit -m "docs: document reducedMotion prop, respectReducedMotion, and host.reducedMotion"
```

---

### Task 7: Full verification

**Files:** none (verification only).

- [ ] **Step 1: Run the full unit + ssr suite**

Run: `pnpm exec vitest run --project unit --project ssr`
Expected: PASS — all suites green, including the new reduced-motion tests and the untouched autoplay/styles suites.

- [ ] **Step 2: Lint + format**

Run: `pnpm exec oxlint && pnpm exec oxfmt --check`
Expected: no errors. (If `oxfmt --check` reports formatting diffs, run `pnpm exec oxfmt` to fix, then re-commit the touched files.)

- [ ] **Step 3: Type-check the build**

Run: `pnpm exec vue-tsc -p tsconfig.build.json --noEmit` (or the repo's build type-check script if different — check `package.json` `scripts`).
Expected: no type errors — `CoreHost.reducedMotion` and the new props type-check.

- [ ] **Step 4: Final commit if any formatting fixes were applied**

```bash
git add -A
git commit -m "chore: formatting for reduced-motion feature" || echo "nothing to commit"
```

---

## Self-Review

**1. Spec coverage:**
- Suppress transitions → Task 3 (`speed:0` override) + Task 4 (CSS net). ✓
- Suppress autoplay → Task 5. ✓
- Toggleable, default on → Task 3 (`reducedMotion` prop default `true`), Task 5 (`respectReducedMotion` default `true`). ✓
- SSR-safe / hydration-safe → Task 1 (composable guards + onMounted-only update), Task 3 Step 8–9 (SSR test). ✓
- Read-only `host.reducedMotion`, no event → Task 2 (ref only). ✓
- Known limitations documented → in spec; no code needed. ✓
- Testing (unit/ssr) → Tasks 1–5. Browser media-emulation intentionally omitted (mechanism is deterministic in happy-dom; documented in the plan preamble). ✓
- Docs → Task 6. ✓

**2. Placeholder scan:** No TBD/TODO; every code step shows complete code. ✓

**3. Type consistency:** `usePrefersReducedMotion(): ShallowRef<boolean>` (Task 1) is consumed identically in Task 3. `host.reducedMotion: ShallowRef<boolean>` (Task 2) is read as `host.reducedMotion.value` in Tasks 3 and 5. `reducedMotionActive` computed name is used consistently within Task 3 (setup + render). `shouldRun` defined and used consistently within Task 5. Prop names `reducedMotion` / `respectReducedMotion` consistent across code, tests, and docs. ✓
