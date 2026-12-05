import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import { useSurferHost } from '../../src/vue/module-host';

function setup(params: Record<string, unknown>, surferProps: Record<string, unknown>, count = 6) {
  const host = useSurferHost({ slidesPerView: 3, spaceBetween: 0, speed: 0, ...params });
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: { host, ...surferProps },
    slots: {
      default: () => Array.from({ length: count }, (_, i) => h(Item, { data: i, key: i })),
    },
  });
  return { host, wrapper };
}

/** A tap (pointerdown + up, no movement) on the slide holding real index `realIndex`. */
async function tapReal(wrapper: ReturnType<typeof mount>, realIndex: number): Promise<void> {
  const slides = wrapper.findAll('.v-surfer-slide');
  const el = (slides.find((s) => s.attributes('data-v-surfer-slide-index') === String(realIndex)) ??
    slides[realIndex])!.element;
  el.dispatchEvent(
    new PointerEvent('pointerdown', { pointerId: 1, clientX: 100, clientY: 50, bubbles: true }),
  );
  document.dispatchEvent(
    new PointerEvent('pointerup', { pointerId: 1, clientX: 100, clientY: 50, bubbles: true }),
  );
  await flushPromises();
}

describe('slideToClickedSlide', () => {
  it('moves to a tapped slide', async () => {
    const { host, wrapper } = setup({}, { slideToClickedSlide: true });
    await flushPromises();
    await tapReal(wrapper, 2);
    expect(host.activeIndex.value).toBe(2);
    await tapReal(wrapper, 1);
    expect(host.activeIndex.value).toBe(1);
    wrapper.unmount();
  });

  it('is off by default', async () => {
    const { host, wrapper } = setup({}, {});
    await flushPromises();
    await tapReal(wrapper, 2);
    expect(host.activeIndex.value).toBe(0);
    expect(host.clickedIndex.value).toBe(2);
    wrapper.unmount();
  });

  it('a tap on the active slide does nothing', async () => {
    const { host, wrapper } = setup({ initialSlide: 1 }, { slideToClickedSlide: true });
    await flushPromises();
    const events: string[] = [];
    host.on('slideChange', () => events.push('slideChange'));
    await tapReal(wrapper, 1);
    expect(host.activeIndex.value).toBe(1);
    expect(events).toEqual([]);
    wrapper.unmount();
  });

  it('under loop, lands on the tapped real slide', async () => {
    const { host, wrapper } = setup(
      { loop: true, slidesPerView: 1, centeredSlides: false },
      { slideToClickedSlide: true },
      8,
    );
    await flushPromises();
    await tapReal(wrapper, 5);
    expect(host.realIndex.value).toBe(5);
    await tapReal(wrapper, 7);
    expect(host.realIndex.value).toBe(7);
    wrapper.unmount();
  });

  it('a drag is not a tap', async () => {
    const { host, wrapper } = setup({}, { slideToClickedSlide: true });
    await flushPromises();
    const el = wrapper.findAll('.v-surfer-slide')[2]!.element;
    el.dispatchEvent(
      new PointerEvent('pointerdown', { pointerId: 1, clientX: 600, clientY: 50, bubbles: true }),
    );
    document.dispatchEvent(
      new PointerEvent('pointermove', { pointerId: 1, clientX: 560, clientY: 50, bubbles: true }),
    );
    document.dispatchEvent(
      new PointerEvent('pointerup', { pointerId: 1, clientX: 560, clientY: 50, bubbles: true }),
    );
    await flushPromises();
    // The drag may swipe on its own terms; it must not jump to the slide it started on.
    expect(host.activeIndex.value).not.toBe(2);
    wrapper.unmount();
  });
});
