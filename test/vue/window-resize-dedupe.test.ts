import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';

const wrappers: VueWrapper[] = [];
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  vi.restoreAllMocks();
});

function setWindowWidth(w: number): void {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
}

function mountBP(props: Record<string, unknown> = {}) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      slidesPerView: 1,
      breakpoints: { 1000: { slidesPerView: 4 } },
      ...props,
      onReady: (h2: ModuleHost) => (host = h2),
    },
    slots: { default: () => Array.from({ length: 6 }, (_, i) => h(Item, { data: i, key: i })) },
  });
  const el = wrapper.element as HTMLElement;
  Object.defineProperty(el, 'clientWidth', { value: 500, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 400, configurable: true });
  wrappers.push(wrapper);
  return { wrapper, getHost: () => host! };
}

const resizeCalls = (spy: ReturnType<typeof vi.spyOn>): number =>
  spy.mock.calls.filter((c) => c[0] === 'resize').length;

describe('breakpointsBase default = window', () => {
  it('a breakpoint keyed above the container width but below the viewport applies by default', async () => {
    setWindowWidth(1200);
    const { getHost } = mountBP(); // no explicit breakpointsBase
    await flushPromises();
    // window 1200 >= 1000 → key applied (container is only 500)
    expect(getHost().state.value.layout.slidesPerView).toBe(4);
  });
});

describe('shared window resize listener', () => {
  it('N surfers attach exactly ONE window resize listener, removed with the last unmount', async () => {
    setWindowWidth(1200);
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    mountBP();
    mountBP();
    mountBP();
    await flushPromises();
    expect(resizeCalls(addSpy)).toBe(1);

    wrappers.splice(0).forEach((w) => w.unmount());
    expect(resizeCalls(removeSpy)).toBe(1);
  });

  it('one window resize event re-resolves breakpoints on EVERY instance', async () => {
    setWindowWidth(1200);
    const a = mountBP();
    const b = mountBP();
    await flushPromises();
    expect(a.getHost().state.value.layout.slidesPerView).toBe(4);
    expect(b.getHost().state.value.layout.slidesPerView).toBe(4);

    setWindowWidth(800);
    window.dispatchEvent(new Event('resize'));
    await flushPromises();
    expect(a.getHost().state.value.layout.slidesPerView).toBe(1); // 800 < 1000
    expect(b.getHost().state.value.layout.slidesPerView).toBe(1);
  });

  it('a runtime switch to container base releases the subscription (and the last one drops the listener)', async () => {
    setWindowWidth(1200);
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { wrapper, getHost } = mountBP();
    await flushPromises();
    expect(getHost().state.value.layout.slidesPerView).toBe(4);

    await wrapper.setProps({ breakpointsBase: 'container' });
    await flushPromises();
    // only subscriber left → the real window listener is gone
    expect(resizeCalls(removeSpy)).toBe(1);
    // and breakpoints now resolve against the container (500 < 1000)
    expect(getHost().state.value.layout.slidesPerView).toBe(1);
  });
});
