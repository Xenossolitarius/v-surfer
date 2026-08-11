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

async function beat() {
  await vi.advanceTimersByTimeAsync(100);
  await flushPromises();
  await vi.advanceTimersByTimeAsync(40);
  await flushPromises();
}

function mountThree(autoplayProps: Record<string, unknown> = {}) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      speed: 0,
      loop: true,
      modules: [AutoplayModule],
      onReady: (h2: ModuleHost) => (host = h2),
    },
    slots: {
      default: () => [
        ...Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })),
        h(SurferAutoplay, { delay: 100, ...autoplayProps }),
      ],
    },
  });
  return { wrapper, host: () => host! };
}

describe('3 real slides + loop + autoplay: the minimal loopable count must cycle', () => {
  it('forward: cycles 0,1,2 indefinitely — every tick past the start is a wrap tick', async () => {
    const { wrapper, host } = mountThree();
    await flushPromises();

    const seen: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      await beat();
      seen.push(host().state.value.realIndex);
    }
    const api = host().modules.autoplay as AutoplayApi;
    expect(api.running).toBe(true);
    expect(api.paused).toBe(false);
    expect(new Set(seen).size).toBe(3); // all three reals visited
    expect(new Set(seen.slice(-4)).size).toBeGreaterThan(1); // still moving at the end
    wrapper.unmount();
  });

  it('reverseDirection: survives the immediate first-tick wrap and keeps cycling', async () => {
    const { wrapper, host } = mountThree({ reverseDirection: true });
    await flushPromises();

    const seen: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      await beat();
      seen.push(host().state.value.realIndex);
    }
    const api = host().modules.autoplay as AutoplayApi;
    expect(api.running).toBe(true);
    expect(api.paused).toBe(false);
    expect(new Set(seen).size).toBe(3);
    expect(new Set(seen.slice(-4)).size).toBeGreaterThan(1);
    wrapper.unmount();
  });
});
