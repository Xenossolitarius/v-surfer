import { describe, it, expect } from 'vitest';
import { useSurferHost } from '../../src/vue/module-host';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';

describe('host.reducedMotion', () => {
  it('exposes a reactive boolean ref defaulting to false', () => {
    const host = useSurferHost();
    expect(host.reducedMotion.value).toBe(false);
    host.reducedMotion.value = true;
    expect(host.reducedMotion.value).toBe(true);
    host.dispose();
  });
});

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
