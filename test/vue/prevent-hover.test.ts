/**
 * The motion state classes and the `preventHover` prop they drive.
 *
 * `v-surfer-dragging` / `v-surfer-animating` are always-on hooks (an app can guard its own
 * `:hover` with them); `v-surfer-no-hover` only appears when `preventHover` asks for it,
 * and it is what the core stylesheet keys the pointer-events cull off.
 */
import { describe, it, expect } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';

function mountSurfer(props: Record<string, unknown> = {}) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      threshold: 0,
      speed: 300,
      onReady: (h2: ModuleHost) => (host = h2),
      ...props,
    },
    slots: { default: () => Array.from({ length: 4 }, (_, i) => h(Item, { data: i, key: i })) },
  });
  return {
    wrapper,
    host: () => {
      if (!host) throw new Error('host not ready');
      return host;
    },
  };
}

const has = (w: VueWrapper, cls: string): boolean =>
  (w.element as HTMLElement).classList.contains(cls);

/** pointerdown + one move: with `threshold: 0` that is a real drag, and the finger stays down. */
function grab(w: VueWrapper): void {
  const slide = w.findAll('.v-surfer-slide')[0].element;
  slide.dispatchEvent(
    new PointerEvent('pointerdown', { pointerId: 1, bubbles: true, clientX: 200, clientY: 100 }),
  );
  document.dispatchEvent(
    new PointerEvent('pointermove', { pointerId: 1, bubbles: true, clientX: 100, clientY: 100 }),
  );
}

const release = (): void => {
  document.dispatchEvent(
    new PointerEvent('pointerup', { pointerId: 1, bubbles: true, clientX: 100, clientY: 100 }),
  );
};

describe('motion state classes', () => {
  it('carries neither at rest', async () => {
    const { wrapper } = mountSurfer();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-dragging')).toBe(false);
    expect(has(wrapper, 'v-surfer-animating')).toBe(false);
    wrapper.unmount();
  });

  it('marks the container while a drag is actually moving the strip', async () => {
    const { wrapper } = mountSurfer();
    await flushPromises();
    grab(wrapper);
    await flushPromises();
    expect(has(wrapper, 'v-surfer-dragging')).toBe(true);
    release();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-dragging')).toBe(false);
    wrapper.unmount();
  });

  it('stays off for a press that never moved — a tap is not a drag', async () => {
    const { wrapper } = mountSurfer();
    await flushPromises();
    wrapper.findAll('.v-surfer-slide')[0].element.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 1,
        bubbles: true,
        clientX: 200,
        clientY: 100,
      }),
    );
    await flushPromises();
    expect(has(wrapper, 'v-surfer-dragging')).toBe(false);
    release();
    wrapper.unmount();
  });

  it('marks the container while a transition is in flight', async () => {
    const { wrapper, host } = mountSurfer();
    await flushPromises();
    host().engine.slideNext();
    await flushPromises();
    expect(host().state.value.animating).toBe(true);
    expect(has(wrapper, 'v-surfer-animating')).toBe(true);
    host().engine.onTransitionEnd();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-animating')).toBe(false);
    wrapper.unmount();
  });
});

describe('preventHover', () => {
  it('does nothing by default', async () => {
    const { wrapper, host } = mountSurfer();
    await flushPromises();
    grab(wrapper);
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(false);
    release();
    host().engine.slideNext();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(false);
    wrapper.unmount();
  });

  it('culls hover while dragging, and holds it through the settle that follows', async () => {
    const { wrapper, host } = mountSurfer({ preventHover: true });
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(false);
    grab(wrapper);
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(true);
    // letting go hands the strip to a snap transition — it is still moving under the
    // cursor, so hover stays off until it has actually stopped
    release();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-dragging')).toBe(false);
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(true);
    host().engine.onTransitionEnd();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(false);
    wrapper.unmount();
  });

  it('culls hover while the strip is animating itself past the cursor', async () => {
    const { wrapper, host } = mountSurfer({ preventHover: true });
    await flushPromises();
    host().engine.slideNext();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(true);
    host().engine.onTransitionEnd();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(false);
    wrapper.unmount();
  });

  it('leaves a tap alone, so a control inside a slide still takes the click', async () => {
    const { wrapper } = mountSurfer({ preventHover: true });
    await flushPromises();
    wrapper.findAll('.v-surfer-slide')[0].element.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 1,
        bubbles: true,
        clientX: 200,
        clientY: 100,
      }),
    );
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(false);
    release();
    wrapper.unmount();
  });

  it('takes the drag half alone', async () => {
    const { wrapper, host } = mountSurfer({ preventHover: { animating: false } });
    await flushPromises();
    grab(wrapper);
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(true);
    release();
    await flushPromises();
    host().engine.slideNext();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-animating')).toBe(true);
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(false);
    wrapper.unmount();
  });

  it('takes the animating half alone', async () => {
    const { wrapper, host } = mountSurfer({ preventHover: { dragging: false } });
    await flushPromises();
    grab(wrapper);
    await flushPromises();
    expect(has(wrapper, 'v-surfer-dragging')).toBe(true);
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(false);
    release();
    await flushPromises();
    host().engine.slideNext();
    await flushPromises();
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(true);
    wrapper.unmount();
  });

  it('reads the same in cssMode, where the strip scrolls natively', async () => {
    const { wrapper } = mountSurfer({ preventHover: true, cssMode: true });
    await flushPromises();
    // cssMode has no pointer gestures at all — nothing to suppress, and nothing to break
    expect(has(wrapper, 'v-surfer-dragging')).toBe(false);
    expect(has(wrapper, 'v-surfer-no-hover')).toBe(false);
    wrapper.unmount();
  });
});
