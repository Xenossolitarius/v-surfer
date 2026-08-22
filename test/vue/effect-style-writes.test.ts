/**
 * Write hygiene for the per-slide effect path.
 *
 * Every commit recomputes each slide's transform — that IS the work. The transition
 * properties beside it almost never change (a drag holds 0ms, and the curve is usually the
 * stylesheet's), so re-writing them on every commit is pure churn: for a 60-slide coverflow
 * a single drag cost ~29k redundant style writes before this was cached.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import KitEffectCoverflow, { EffectCoverflowModule } from '../../src/vue/effects/coverflow';
import type { ModuleHost } from '../../src/vue/module-host';

/** Counts inline-style writes by property, whatever the DOM implementation. */
function installCounter(): { counts: Record<string, number>; restore: () => void } {
  const counts: Record<string, number> = {};
  const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'style')!;
  Object.defineProperty(HTMLElement.prototype, 'style', {
    ...desc,
    get(this: HTMLElement) {
      const style = desc.get!.call(this) as CSSStyleDeclaration;
      return new Proxy(style, {
        set(target, key, value) {
          const k = String(key);
          counts[k] = (counts[k] ?? 0) + 1;
          (target as unknown as Record<string, unknown>)[k] = value;
          return true;
        },
        get(target, key) {
          const value = (target as unknown as Record<string, unknown>)[String(key)];
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
  });
  return { counts, restore: () => Object.defineProperty(HTMLElement.prototype, 'style', desc) };
}

const COUNT = 8;

function mountCoverflow() {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      modules: [EffectCoverflowModule],
      slidesPerView: 3,
      spaceBetween: 0,
      threshold: 0,
      speed: 300,
      onReady: (h2: ModuleHost) => (host = h2),
    },
    slots: {
      default: () => [
        ...Array.from({ length: COUNT }, (_, i) => h(Item, { data: i, key: i })),
        h(KitEffectCoverflow),
      ],
    },
  });
  return {
    wrapper,
    host: () => {
      if (!host) throw new Error('host not ready');
      return host;
    },
  };
}

/** Every element the effect writes to: the slides plus their shadow overlays. */
const targets = (w: VueWrapper): number =>
  w.findAll('.v-surfer-slide').length + w.findAll('[class*="v-surfer-slide-shadow"]').length;

async function drag(w: VueWrapper, moves: number): Promise<void> {
  const slide = w.findAll('.v-surfer-slide')[0]!.element;
  slide.dispatchEvent(
    new PointerEvent('pointerdown', { pointerId: 1, bubbles: true, clientX: 400, clientY: 100 }),
  );
  for (let i = 1; i <= moves; i++) {
    document.dispatchEvent(
      new PointerEvent('pointermove', {
        pointerId: 1,
        bubbles: true,
        clientX: 400 - i * 6,
        clientY: 100,
      }),
    );
    await flushPromises();
  }
}

let counter: ReturnType<typeof installCounter> | undefined;
beforeEach(() => {
  counter = undefined;
});
afterEach(() => {
  counter?.restore();
  document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
});

describe('effect style writes', () => {
  it('rewrites the transform every commit but the transition only when it changes', async () => {
    const { wrapper } = mountCoverflow();
    await flushPromises();
    const els = targets(wrapper);

    counter = installCounter();
    const MOVES = 6;
    await drag(wrapper, MOVES);

    // the transform is the work: one per slide per commit
    expect(counter.counts.transform).toBeGreaterThan(COUNT * 2);
    // the transition holds 0ms / '' for the whole drag, so it is written once per element
    // at most — NOT once per element per commit
    expect(counter.counts.transitionDuration ?? 0).toBeLessThanOrEqual(els);
    expect(counter.counts.transitionTimingFunction ?? 0).toBeLessThanOrEqual(els);
    // and the saving is the point: the naive path would write MOVES times as many
    expect(counter.counts.transitionDuration ?? 0).toBeLessThan(els * MOVES);
    wrapper.unmount();
  });

  it('still writes the transition the moment it does change', async () => {
    const { wrapper, host } = mountCoverflow();
    await flushPromises();
    // a drag settles the duration at 0ms and caches that
    await drag(wrapper, 3);
    document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
    await flushPromises();

    counter = installCounter();
    host().engine.slideTo(4, { speed: 400 });
    await flushPromises();
    // 400ms is new, so every element takes the write
    expect(counter.counts.transitionDuration ?? 0).toBeGreaterThan(0);
    const slide = wrapper.findAll('.v-surfer-slide')[4]!.element as HTMLElement;
    expect(slide.style.transitionDuration).toBe('400ms');
    wrapper.unmount();
  });

  it('does not skip a write after the styles have been cleared', async () => {
    // teardown clears every property it owns; a stale cache would then skip re-writing the
    // same value on the next mount and leave the slide unstyled
    const first = mountCoverflow();
    await flushPromises();
    const el = first.wrapper.findAll('.v-surfer-slide')[1]!.element as HTMLElement;
    const before = el.style.transform;
    expect(before).not.toBe('');
    first.wrapper.unmount();
    expect(el.style.transform).toBe('');

    const second = mountCoverflow();
    await flushPromises();
    const el2 = second.wrapper.findAll('.v-surfer-slide')[1]!.element as HTMLElement;
    expect(el2.style.transform).not.toBe('');
    expect(el2.style.transitionDuration).not.toBe('');
    second.wrapper.unmount();
  });
});
