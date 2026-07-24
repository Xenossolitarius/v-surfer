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

  it('does not emit autoplayStart when mounted under reduced motion', async () => {
    const mm = installMatchMedia(true);
    const { wrapper } = mountAutoplay({});
    await flushPromises();
    const cmp = wrapper.findComponent(SurferAutoplay);
    expect(cmp.emitted('autoplayStart')).toBeFalsy();
    expect(cmp.emitted('autoplayStop')).toBeFalsy();
    wrapper.unmount();
    mm.restore();
  });

  it('emits exactly one autoplayStart on a normal mount (no reduced motion)', async () => {
    const mm = installMatchMedia(false);
    const { wrapper } = mountAutoplay({});
    await flushPromises();
    const cmp = wrapper.findComponent(SurferAutoplay);
    expect(cmp.emitted('autoplayStart')?.length).toBe(1);
    wrapper.unmount();
    mm.restore();
  });
});
