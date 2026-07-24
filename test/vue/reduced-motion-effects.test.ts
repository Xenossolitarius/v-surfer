import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import KitEffectFade, { EffectFadeModule } from '../../src/vue/effects/fade';
import type { ModuleHost } from '../../src/vue/module-host';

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

function mountFadeRM() {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      speed: 300,
      modules: [EffectFadeModule],
      onReady: (h2: ModuleHost) => (host = h2),
    },
    slots: {
      default: () => [
        ...Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })),
        h(KitEffectFade),
      ],
    },
  });
  return { wrapper, host: () => host! };
}

describe('reduced motion + effect (paramOverrides merge-safety)', () => {
  it('keeps speed:0 AND the effect override when both are active', async () => {
    const mm = installMatchMedia(true);
    const { wrapper, host } = mountFadeRM();
    await flushPromises();
    // Reduced-motion override survives the effect's paramOverrides publish...
    expect(host().params.speed).toBe(0);
    // ...and the effect's own override is still applied.
    expect(host().params.slidesPerView).toBe(1);
    wrapper.unmount();
    mm.restore();
  });

  it('does not drop speed:0 when the effect re-publishes on a state change', async () => {
    const mm = installMatchMedia(true);
    const { wrapper, host } = mountFadeRM();
    await flushPromises();
    expect(host().params.speed).toBe(0);
    host().next();
    await flushPromises();
    // The effect's watch(host.state) re-published — speed:0 must still be present.
    expect(host().params.speed).toBe(0);
    wrapper.unmount();
    mm.restore();
  });

  it('restores speed when the media query flips off, keeping the effect override', async () => {
    const mm = installMatchMedia(true);
    const { wrapper, host } = mountFadeRM();
    await flushPromises();
    expect(host().params.speed).toBe(0);
    mm.set(false);
    await flushPromises();
    expect(host().params.speed).toBe(300);
    expect(host().params.slidesPerView).toBe(1);
    wrapper.unmount();
    mm.restore();
  });
});
