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
import { defineEffectModule } from '../../src/vue/effects/base';
import { installStyleCounter, type StyleCounter } from '../setup/style-writes';

const COUNT = 8;

function mountCoverflow(config?: Record<string, object>) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      modules: [EffectCoverflowModule],
      config,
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

let counter: StyleCounter | undefined;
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

    counter = installStyleCounter();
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

    counter = installStyleCounter();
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
  it('runs one per-slide pass per commit, not a second one for the same elements', async () => {
    // <Surfer> hands slideEls a new array after every render, so the slideEls watcher used to
    // re-run the whole pass beside the state watcher's, on the same elements and snapshot.
    let passes = 0;
    const probe = defineEffectModule<Record<string, never>>({
      name: 'probe',
      defaults: {},
      classes: () => [],
      virtualTranslate: () => false,
      paramOverrides: () => ({}),
      slideStyle: (slide) => {
        passes += 1;
        return { transform: `translateZ(${slide.progress}px)` };
      },
    });
    let host: ModuleHost | null = null;
    const wrapper = mount(Surfer, {
      attachTo: document.body,
      props: {
        modules: [probe.module],
        slidesPerView: 3,
        spaceBetween: 0,
        threshold: 0,
        onReady: (h2: ModuleHost) => (host = h2),
      },
      slots: {
        default: () => [
          ...Array.from({ length: COUNT }, (_, i) => h(Item, { data: i, key: i })),
          h(probe.component),
        ],
      },
    });
    await flushPromises();
    expect(host).not.toBeNull();
    passes = 0;
    const MOVES = 5;
    await drag(wrapper, MOVES);
    expect(passes).toBeGreaterThan(0);
    expect(passes).toBeLessThanOrEqual(COUNT * MOVES);
    wrapper.unmount();
  });

  it("keeps each slide's shadows from frame to frame, and remakes one that was removed", async () => {
    const { wrapper } = mountCoverflow({ coverflow: { slideShadows: true } });
    await flushPromises();
    const slide = wrapper.findAll('.v-surfer-slide')[1]!.element as HTMLElement;
    const shadowsOf = (el: HTMLElement) =>
      Array.from(el.querySelectorAll<HTMLElement>('[class*="v-surfer-slide-shadow"]'));
    const before = shadowsOf(slide);
    expect(before.length).toBeGreaterThan(0);
    await drag(wrapper, 3);
    // the same elements, none added
    expect(shadowsOf(slide)).toEqual(before);
    // one taken away from outside is made again on the next commit
    before[0]!.remove();
    await drag(wrapper, 2);
    const after = shadowsOf(slide);
    expect(after.length).toBe(before.length);
    expect(after.every((el) => el.parentNode === slide)).toBe(true);
    expect(after[after.length - 1]!.style.opacity).not.toBe('');
    wrapper.unmount();
  });

  it('applies a config change made in place on the next render, with no state change', async () => {
    const { wrapper, host } = mountCoverflow({ coverflow: { rotate: 50 } });
    await flushPromises();
    const slide = wrapper.findAll('.v-surfer-slide')[2]!.element as HTMLElement;
    const before = slide.style.transform;
    expect(before).toContain('rotate');
    // Nothing watches the config itself: the next apply() reads it. A render that commits
    // no new snapshot (here a nearRange change) still re-applies, as it always has.
    (host().config as Record<string, Record<string, unknown>>).coverflow!.rotate = 10;
    const snapshot = host().state.value;
    await wrapper.setProps({ nearRange: 2 });
    await flushPromises();
    expect(host().state.value).toBe(snapshot);
    expect(slide.style.transform).not.toBe(before);
    wrapper.unmount();
  });
  it('still clears a stray shadow-class element added inside a slide, on the next commit', async () => {
    // The full lookup removes any element in the slide whose class marks it as an effect
    // shadow but matches no spec. Kept shadows must not stop that from happening.
    const { wrapper } = mountCoverflow({ coverflow: { slideShadows: true } });
    await flushPromises();
    await drag(wrapper, 2);
    const slide = wrapper.findAll('.v-surfer-slide')[1]!.element as HTMLElement;
    const stray = document.createElement('div');
    stray.className = 'v-surfer-slide-shadow-stray';
    slide.append(stray);
    await drag(wrapper, 2);
    expect(stray.parentNode).toBeNull();
    wrapper.unmount();
  });
});
