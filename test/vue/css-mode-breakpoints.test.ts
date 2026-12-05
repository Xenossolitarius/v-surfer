import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';

// happy-dom containers measure 800px wide, so a `200` breakpoint always matches
// (container base) and a `10000` breakpoint never does.
const MATCHING = { 200: { cssMode: true } };
const NON_MATCHING = { 10000: { cssMode: true } };

function mountWith(props: Record<string, unknown>, onReady?: (h: ModuleHost) => void) {
  return mount(Surfer, {
    props: { slidesPerView: 1, spaceBetween: 0, onReady, ...props },
    slots: {
      default: () =>
        Array.from({ length: 5 }, (_, i) =>
          h(Item, { data: i, key: i }, { default: () => h('div', `S${i}`) }),
        ),
    },
  });
}

describe('breakpoint-driven cssMode', () => {
  it('a matched breakpoint flips the wrapper into native scroll mode', async () => {
    const wrapper = mountWith({ breakpoints: MATCHING });
    await flushPromises();
    expect(wrapper.classes()).toContain('v-surfer-css-mode');
    const style = wrapper.find('.v-surfer-wrapper').attributes('style') ?? '';
    expect(style).toContain('overflow');
    expect(style).toContain('scroll-snap-type');
    expect(style).not.toContain('transform: translate3d');
    wrapper.unmount();
  });

  it('an unmatched breakpoint keeps JS transform mode', async () => {
    const wrapper = mountWith({ breakpoints: NON_MATCHING });
    await flushPromises();
    expect(wrapper.classes()).not.toContain('v-surfer-css-mode');
    const style = wrapper.find('.v-surfer-wrapper').attributes('style') ?? '';
    expect(style).toContain('transform: translate3d');
    wrapper.unmount();
  });

  it('slideTo under breakpoint-cssMode sets the wrapper scroll position', async () => {
    let host: ModuleHost | null = null;
    const wrapper = mountWith({ breakpoints: MATCHING }, (h2) => (host = h2));
    await flushPromises();
    const wrapEl = wrapper.find('.v-surfer-wrapper').element as HTMLElement;
    let assigned = -1;
    Object.defineProperty(wrapEl, 'scrollLeft', {
      get: () => assigned,
      set: (v: number) => {
        assigned = v;
      },
      configurable: true,
    });
    host!.engine.slideTo(2, { speed: 0 });
    await flushPromises();
    expect(assigned).toBe(1600); // -translate(-1600)
    wrapper.unmount();
  });

  it('a scroll event under breakpoint-cssMode updates the engine activeIndex', async () => {
    let host: ModuleHost | null = null;
    const wrapper = mountWith({ breakpoints: MATCHING }, (h2) => (host = h2));
    await flushPromises();
    const wrapEl = wrapper.find('.v-surfer-wrapper').element as HTMLElement;
    Object.defineProperty(wrapEl, 'scrollLeft', { value: 1600, configurable: true });
    wrapEl.dispatchEvent(new Event('scroll'));
    await flushPromises();
    expect(host!.engine.state.activeIndex).toBe(2);
    wrapper.unmount();
  });

  it('a runtime flip into cssMode seeds the scroll position from the translate', async () => {
    let host: ModuleHost | null = null;
    const wrapper = mountWith({ breakpoints: NON_MATCHING }, (h2) => (host = h2));
    await flushPromises();
    host!.goTo(1, { speed: 0 });
    await flushPromises();
    expect(wrapper.find('.v-surfer-wrapper').attributes('style')).toContain(
      'transform: translate3d(-800px',
    );

    const wrapEl = wrapper.find('.v-surfer-wrapper').element as HTMLElement;
    let assigned = -1;
    Object.defineProperty(wrapEl, 'scrollLeft', {
      get: () => assigned,
      set: (v: number) => {
        assigned = v;
      },
      configurable: true,
    });
    await wrapper.setProps({ breakpoints: MATCHING });
    await flushPromises();
    const style = wrapper.find('.v-surfer-wrapper').attributes('style') ?? '';
    expect(style).toContain('scroll-snap-type');
    expect(assigned).toBe(800); // scroll position continuous with the old translate
    wrapper.unmount();
  });

  it('a runtime flip back out of cssMode restores the transform', async () => {
    const wrapper = mountWith({ breakpoints: MATCHING });
    await flushPromises();
    expect(wrapper.classes()).toContain('v-surfer-css-mode');
    await wrapper.setProps({ breakpoints: NON_MATCHING });
    await flushPromises();
    expect(wrapper.classes()).not.toContain('v-surfer-css-mode');
    expect(wrapper.find('.v-surfer-wrapper').attributes('style')).toContain(
      'transform: translate3d',
    );
    wrapper.unmount();
  });
});

describe('breakpoint-driven spaceBetween reaches the wrapper gap', () => {
  it('the wrapper gap uses the resolved (breakpoint) value, not the raw prop', async () => {
    const wrapper = mountWith({ spaceBetween: 10, breakpoints: { 200: { spaceBetween: 42 } } });
    await flushPromises();
    const style = wrapper.find('.v-surfer-wrapper').attributes('style') ?? '';
    expect(style).toContain('column-gap: 42px');
    wrapper.unmount();
  });
});
