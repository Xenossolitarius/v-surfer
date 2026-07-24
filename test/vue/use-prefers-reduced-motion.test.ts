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
    listenerCount: () => listeners.size,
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

  it('removes the change listener on unmount', async () => {
    mm = installMatchMedia(false);
    const wrapper = mount(Probe);
    await flushPromises();
    expect(mm.listenerCount()).toBe(1);
    wrapper.unmount();
    expect(mm.listenerCount()).toBe(0);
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
