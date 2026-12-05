/**
 * cssMode under RTL. The wrapper's scroll offset is the slider's position, and a horizontal
 * RTL scroll runs from 0 into negatives. The scroll handler used to negate it like an LTR
 * offset, handing the engine a translate of the wrong sign: every RTL cssMode slider read
 * itself as on slide 0, whatever it showed. Scroll offsets are real layout, so this runs
 * in a real browser.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, ref } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';
import '../../src/vue/styles/core.css';

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

async function settle() {
  await nextTick();
  for (let i = 0; i < 4; i += 1) await new Promise((r) => requestAnimationFrame(() => r(null)));
  await new Promise((r) => setTimeout(r, 50));
  await nextTick();
}

function mount(params: Record<string, unknown>, cssMode = ref(true)) {
  const el = document.createElement('div');
  el.style.cssText = 'width:600px;height:300px';
  document.body.appendChild(el);
  return new Promise<{ el: HTMLElement; host: ModuleHost; wrapper: HTMLElement }>((resolve) => {
    const app = createApp({
      render: () =>
        h(
          Surfer,
          {
            cssMode: cssMode.value,
            slidesPerView: 1,
            style: { height: '100%' },
            ...params,
            onReady: (host: ModuleHost) =>
              resolve({ el, host, wrapper: el.querySelector<HTMLElement>('.v-surfer-wrapper')! }),
          },
          () =>
            Array.from({ length: 6 }, (_, i) =>
              h(Item, { key: i, data: i }, () => h('div', { class: 'cell' }, `S${i}`)),
            ),
        ),
    });
    app.mount(el);
    destroy = () => {
      app.unmount();
      el.remove();
    };
  });
}

/** The slide whose leading edge (right in RTL, top when vertical) meets the container's. */
function slideInView(el: HTMLElement, edge: 'left' | 'right' | 'top'): number | null {
  const box = el.querySelector('.v-surfer')!.getBoundingClientRect();
  for (const s of el.querySelectorAll<HTMLElement>('.v-surfer-slide')) {
    if (Math.abs(s.getBoundingClientRect()[edge] - box[edge]) < 1) {
      return Number(s.textContent!.slice(1));
    }
  }
  return null;
}

describe('cssMode under RTL (browser)', () => {
  it('slideTo lands on the slide, and the engine knows it', async () => {
    const { el, host, wrapper } = await mount({ rtl: true });
    await settle();
    host.engine.slideTo(2, { speed: 0 });
    await settle();
    expect(slideInView(el, 'right')).toBe(2);
    expect(host.state.value.activeIndex).toBe(2);
    expect(wrapper.scrollLeft).toBeCloseTo(-1200, 0);
  });

  it('a user scroll moves the active slide', async () => {
    const { host, wrapper } = await mount({ rtl: true });
    await settle();
    wrapper.scrollLeft = -1800;
    await settle();
    expect(host.state.value.activeIndex).toBe(3);
    expect(host.state.value.realIndex).toBe(3);
  });

  it('rtl does not flip a vertical slider', async () => {
    const { el, host, wrapper } = await mount({ rtl: true, direction: 'vertical' });
    await settle();
    host.engine.slideTo(2, { speed: 0 });
    await settle();
    expect(wrapper.scrollTop).toBeCloseTo(600, 0);
    expect(slideInView(el, 'top')).toBe(2);
    expect(host.state.value.activeIndex).toBe(2);
  });

  it('switching into cssMode keeps the slide', async () => {
    const cssMode = ref(false);
    const { el, host } = await mount({ rtl: true }, cssMode);
    await settle();
    host.engine.slideTo(2, { speed: 0 });
    await settle();
    cssMode.value = true;
    await settle();
    expect(slideInView(el, 'right')).toBe(2);
    expect(host.state.value.activeIndex).toBe(2);
  });
});
