import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import SurferAutoplay, { AutoplayModule } from '../../src/vue/modules/autoplay';
import type { ModuleHost } from '../../src/vue/module-host';
import type { AutoplayApi } from '../../src/vue/modules/autoplay';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// One autoplay beat: the delay timer fires (commit 1 of a wrap is synchronous),
// then two rAF frames let the wrap's deferred final commit settle.
async function beat() {
  await vi.advanceTimersByTimeAsync(100);
  await flushPromises();
  await vi.advanceTimersByTimeAsync(40); // ≥ 2 frames at 16ms
  await flushPromises();
}

function mountLoopAutoplay(
  props: Record<string, unknown> = {},
  autoplayProps: Record<string, unknown> = {},
) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      speed: 0,
      loop: true,
      modules: [AutoplayModule],
      onReady: (h2: ModuleHost) => (host = h2),
      ...props,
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

/**
 * A loop wrap splits the advance into a synchronous speed-0 reposition and a
 * DEFERRED final commit (double-rAF). Autoplay must not mistake that deferred,
 * self-caused commit for external navigation and pause itself forever.
 */
describe('autoplay + loop: the deferred wrap commit must not pause autoplay', () => {
  it('forward autoplay keeps cycling past the loop wrap', async () => {
    const { wrapper, host } = mountLoopAutoplay();
    await flushPromises();

    const seen: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      await beat();
      seen.push(host().state.value.realIndex);
    }

    const api = host().modules.autoplay as AutoplayApi;
    expect(api.running).toBe(true);
    expect(api.paused).toBe(false);
    // every real slide visited, and the tail still moving (not stalled post-wrap)
    expect(new Set(seen).size).toBe(5);
    expect(new Set(seen.slice(-4)).size).toBeGreaterThan(1);
    wrapper.unmount();
  });

  it('rtl forward autoplay keeps cycling past the loop wrap', async () => {
    const { wrapper, host } = mountLoopAutoplay({ rtl: true });
    await flushPromises();

    const seen: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      await beat();
      seen.push(host().state.value.realIndex);
    }

    const api = host().modules.autoplay as AutoplayApi;
    expect(api.running).toBe(true);
    expect(api.paused).toBe(false);
    expect(new Set(seen).size).toBe(5);
    expect(new Set(seen.slice(-4)).size).toBeGreaterThan(1);
    wrapper.unmount();
  });

  it('reverseDirection autoplay survives the first backward wrap and keeps cycling', async () => {
    const { wrapper, host } = mountLoopAutoplay({}, { reverseDirection: true });
    await flushPromises();

    const seen: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      await beat();
      seen.push(host().state.value.realIndex);
    }

    const api = host().modules.autoplay as AutoplayApi;
    expect(api.running).toBe(true);
    expect(api.paused).toBe(false);
    // starting at real 0, the very first prev tick wraps to real 4 and must keep going
    expect(new Set(seen).size).toBe(5);
    expect(new Set(seen.slice(-4)).size).toBeGreaterThan(1);
    wrapper.unmount();
  });

  it('external navigation still pauses autoplay under loop', async () => {
    const { wrapper, host } = mountLoopAutoplay();
    await flushPromises();

    await beat(); // one self-advance
    host().engine.slideTo(3, { speed: 0 }); // external nav
    await flushPromises();

    const api = host().modules.autoplay as AutoplayApi;
    expect(api.paused).toBe(true);

    const idx = host().state.value.activeIndex;
    await vi.advanceTimersByTimeAsync(500);
    await flushPromises();
    expect(host().state.value.activeIndex).toBe(idx); // paused → no further advance
    wrapper.unmount();
  });
});
