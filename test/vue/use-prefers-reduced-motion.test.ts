import { describe, it, expect, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, h, type ShallowRef } from 'vue';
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

const Probe = defineComponent({
  setup(_, { expose }) {
    const prefers = usePrefersReducedMotion();
    expose({ prefers });
    return () => h('div');
  },
});

let mm: ReturnType<typeof installMatchMedia> | undefined;
afterEach(() => mm?.restore());

describe('usePrefersReducedMotion', () => {
  it('reflects the initial matchMedia value after mount', async () => {
    mm = installMatchMedia(true);
    const wrapper = mount(Probe);
    await flushPromises();
    const prefers = (wrapper.vm as unknown as { prefers: ShallowRef<boolean> }).prefers;
    expect(prefers.value).toBe(true);
    wrapper.unmount();
  });

  it('reacts to a media query change event', async () => {
    mm = installMatchMedia(false);
    const wrapper = mount(Probe);
    await flushPromises();
    const prefers = (wrapper.vm as unknown as { prefers: ShallowRef<boolean> }).prefers;
    expect(prefers.value).toBe(false);
    mm.set(true);
    await flushPromises();
    expect(prefers.value).toBe(true);
    wrapper.unmount();
  });

  it('stays false when matchMedia is unavailable', async () => {
    const original = window.matchMedia;
    // @ts-expect-error deliberately remove for the unsupported path
    delete window.matchMedia;
    const wrapper = mount(Probe);
    await flushPromises();
    const prefers = (wrapper.vm as unknown as { prefers: ShallowRef<boolean> }).prefers;
    expect(prefers.value).toBe(false);
    wrapper.unmount();
    window.matchMedia = original;
  });
});
