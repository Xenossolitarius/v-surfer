/**
 * The per-slide layout style: the size the engine measured, plus the virtual window's
 * offset. Written by <Surfer>'s render, so it has to stay correct through every change
 * that moves it — a new slidesPerView, a direction flip, an 'auto' switch, a virtual
 * window advancing — and it has to read the same whether the slide is a plain element or
 * a content slide rendered through SlideRoot.
 *
 * Both shapes are asserted on every case: they take different render paths (plain vnode
 * vs component attrs), and nothing else pins them to the same result.
 */
import { describe, it, expect } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';

type Shape = 'plain' | 'content';

/** `plain` = <Item> with no slot (renders a bare div); `content` = <Item> with content (SlideRoot). */
function mountSurfer(shape: Shape, props: Record<string, unknown> = {}, count = 12) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      slidesPerView: 3,
      spaceBetween: 0,
      onReady: (h2: ModuleHost) => (host = h2),
      ...props,
    },
    slots: {
      default: () =>
        Array.from({ length: count }, (_, i) =>
          shape === 'plain'
            ? h(Item, { data: i, key: i })
            : h(Item, { data: i, key: i }, { default: () => h('div', `slide ${i}`) }),
        ),
    },
  });
  return {
    wrapper,
    host: () => {
      if (!host) throw new Error('host not ready');
      return host;
    },
  };
}

const slides = (w: VueWrapper): HTMLElement[] =>
  w.findAll('.v-surfer-slide').map((s) => s.element as HTMLElement);

const layoutOf = (el: HTMLElement) => ({
  width: el.style.width,
  height: el.style.height,
  flexShrink: el.style.flexShrink,
  position: el.style.position,
  left: el.style.left,
  top: el.style.top,
});

const shapes: Shape[] = ['plain', 'content'];

describe.each(shapes)('slide layout style (%s slides)', (shape) => {
  it('sizes every slide from the measured grid', async () => {
    const { wrapper } = mountSurfer(shape);
    await flushPromises();
    // the shim reports an 800px container, so 3-up is 266.66…px
    for (const el of slides(wrapper)) {
      expect(el.style.width).toMatch(/^266\.6/);
      expect(el.style.flexShrink).toBe('0');
      expect(el.style.height).toBe('');
    }
    wrapper.unmount();
  });

  it('resizes when slidesPerView changes', async () => {
    const { wrapper } = mountSurfer(shape);
    await flushPromises();
    expect(slides(wrapper)[0]!.style.width).toMatch(/^266\.6/);
    await wrapper.setProps({ slidesPerView: 4 });
    await flushPromises();
    for (const el of slides(wrapper)) expect(el.style.width).toBe('200px');
    wrapper.unmount();
  });

  it('swaps the axis on a direction flip, clearing the stale one', async () => {
    const { wrapper } = mountSurfer(shape);
    await flushPromises();
    expect(slides(wrapper)[0]!.style.width).not.toBe('');

    await wrapper.setProps({ direction: 'vertical' });
    await flushPromises();
    for (const el of slides(wrapper)) {
      expect(el.style.height, 'vertical sizes the cross axis').not.toBe('');
      expect(el.style.width, 'the horizontal size must not linger').toBe('');
    }

    await wrapper.setProps({ direction: 'horizontal' });
    await flushPromises();
    for (const el of slides(wrapper)) {
      expect(el.style.width).not.toBe('');
      expect(el.style.height).toBe('');
    }
    wrapper.unmount();
  });

  it("hands sizing to the content under slidesPerView: 'auto', and takes it back", async () => {
    const { wrapper } = mountSurfer(shape, { slidesPerView: 'auto' });
    await flushPromises();
    for (const el of slides(wrapper)) {
      expect(el.style.width).toBe('auto');
      expect(el.style.flexShrink).toBe('0');
    }

    await wrapper.setProps({ slidesPerView: 2 });
    await flushPromises();
    for (const el of slides(wrapper)) expect(el.style.width).toBe('400px');

    await wrapper.setProps({ slidesPerView: 'auto' });
    await flushPromises();
    for (const el of slides(wrapper)) expect(el.style.width).toBe('auto');
    wrapper.unmount();
  });

  it('offsets the virtual window to its true grid position, and follows it', async () => {
    const { wrapper, host } = mountSurfer(shape, { slidesPerView: 1, virtual: true }, 20);
    await flushPromises();
    // at index 0 the window starts at the strip's start — no shift needed
    const first = slides(wrapper);
    expect(first.length).toBeLessThan(20);
    expect(first[0]!.style.left === '' || first[0]!.style.left === '0px').toBe(true);

    host().goTo(8, 0);
    await flushPromises();
    const moved = slides(wrapper);
    // the rendered subset now starts mid-strip, so it carries that offset
    expect(moved[0]!.style.position).toBe('relative');
    const left = Number.parseFloat(moved[0]!.style.left);
    expect(left).toBeGreaterThan(0);
    // every rendered slide shares the window's offset
    for (const el of moved) expect(el.style.left).toBe(moved[0]!.style.left);

    // and it moves again with the window rather than freezing
    host().goTo(15, 0);
    await flushPromises();
    expect(Number.parseFloat(slides(wrapper)[0]!.style.left)).toBeGreaterThan(left);
    wrapper.unmount();
  });

  it('uses the block axis for a vertical virtual window', async () => {
    const { wrapper, host } = mountSurfer(
      shape,
      { slidesPerView: 1, virtual: true, direction: 'vertical' },
      20,
    );
    await flushPromises();
    host().goTo(8, 0);
    await flushPromises();
    const el = slides(wrapper)[0]!;
    expect(Number.parseFloat(el.style.top)).toBeGreaterThan(0);
    expect(el.style.left, 'the inline axis must stay untouched').toBe('');
    wrapper.unmount();
  });

  it('carries no offset at all without virtual', async () => {
    const { wrapper, host } = mountSurfer(shape, { slidesPerView: 1 }, 20);
    await flushPromises();
    host().goTo(8, 0);
    await flushPromises();
    for (const el of slides(wrapper)) {
      expect(el.style.position).toBe('');
      expect(el.style.left).toBe('');
      expect(el.style.top).toBe('');
    }
    wrapper.unmount();
  });
});

describe('the two slide shapes agree', () => {
  it('renders an identical layout style for a plain and a content slide', async () => {
    const plain = mountSurfer('plain', { slidesPerView: 3 });
    const content = mountSurfer('content', { slidesPerView: 3 });
    await flushPromises();
    expect(layoutOf(slides(content.wrapper)[0]!)).toEqual(layoutOf(slides(plain.wrapper)[0]!));

    for (const w of [plain.wrapper, content.wrapper]) await w.setProps({ direction: 'vertical' });
    await flushPromises();
    expect(layoutOf(slides(content.wrapper)[0]!)).toEqual(layoutOf(slides(plain.wrapper)[0]!));
    plain.wrapper.unmount();
    content.wrapper.unmount();
  });
});
