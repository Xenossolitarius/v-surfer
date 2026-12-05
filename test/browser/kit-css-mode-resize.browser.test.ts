import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';
import '../../src/vue/styles/core.css';

// In cssMode the scroll position is the slider's state. When the container (or the slides,
// sized by CSS) changes size, the browser moves the scroll before the ResizeObserver
// re-measure runs: it re-snaps onto the same slide at its new offset, clamps a slider at
// the end of a track that grew, re-centers centered slides. A resize must leave the
// slider on the slide it was on (Swiper #8246 / #8254).

const COUNT = 6;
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

// Slides' content boxes are `--slide` wide, so an 'auto' slider's slides resize with it.
function mount(params: Record<string, unknown>, width: number, slide = '300px') {
  const el = document.createElement('div');
  el.style.width = `${width}px`;
  el.style.setProperty('--slide', slide);
  document.body.appendChild(el);
  return new Promise<{ el: HTMLElement; host: ModuleHost }>((resolve) => {
    const app = createApp({
      render: () =>
        h(
          Surfer,
          {
            cssMode: true,
            ...params,
            onReady: (host: ModuleHost) => resolve({ el, host }),
          },
          () =>
            Array.from({ length: COUNT }, (_, i) =>
              h(Item, { key: i, data: i }, () =>
                h('div', { style: { width: 'var(--slide)', height: '100px' } }, `Slide ${i}`),
              ),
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

function wrapper(el: HTMLElement): HTMLElement {
  return el.querySelector<HTMLElement>('.v-surfer-wrapper')!;
}

// The slide whose left edge sits at the container's left edge (or, centered, whose
// middle sits at the container's middle).
function slideInView(el: HTMLElement, centered = false): number | null {
  const box = el.querySelector<HTMLElement>('.v-surfer')!.getBoundingClientRect();
  for (const slide of el.querySelectorAll<HTMLElement>('.v-surfer-slide')) {
    const r = slide.getBoundingClientRect();
    const hit = centered
      ? Math.abs(r.left + r.width / 2 - (box.left + box.width / 2)) < 1
      : Math.abs(r.left - box.left) < 1;
    if (hit) return Number(slide.textContent!.replace('Slide ', ''));
  }
  return null;
}

// RTL: slides run right to left, so the slide in view is the one whose RIGHT edge sits at
// the container's right edge. The scroll offset runs negative, and state.translate is
// mirrored (the frozen RTL convention), so translate = -scrollLeft holds here as well.
function slideInViewRtl(el: HTMLElement): number | null {
  const box = el.querySelector<HTMLElement>('.v-surfer')!.getBoundingClientRect();
  for (const slide of el.querySelectorAll<HTMLElement>('.v-surfer-slide')) {
    const r = slide.getBoundingClientRect();
    if (Math.abs(r.right - box.right) < 1) return Number(slide.textContent!.replace('Slide ', ''));
  }
  return null;
}

describe('cssMode keeps its slide across a resize (browser)', () => {
  it.each([
    ['rtl, shrink', 600, 400],
    ['rtl, grow', 600, 900],
  ] as const)('%s', async (_label, from, to) => {
    const { el, host } = await mount({ slidesPerView: 1, rtl: true }, from);
    await settle();
    host.engine.slideTo(2, { speed: 0 });
    await settle();
    expect(slideInViewRtl(el)).toBe(2);

    el.style.width = `${to}px`;
    await settle();
    expect(host.state.value.activeIndex).toBe(2);
    expect(slideInViewRtl(el)).toBe(2);
    expect(host.state.value.translate).toBeCloseTo(-wrapper(el).scrollLeft, 0);
  });

  it.each([
    ['slidesPerView 1, shrink', { slidesPerView: 1 }, 2, 600, 400],
    ['slidesPerView 1, grow', { slidesPerView: 1 }, 2, 600, 900],
    ['slidesPerView 2, last snap, grow', { slidesPerView: 2 }, 4, 600, 900],
    ['slidesPerView 2, last snap, shrink', { slidesPerView: 2 }, 4, 600, 400],
    ['spaceBetween 20, shrink', { slidesPerView: 1, spaceBetween: 20 }, 3, 600, 450],
  ] as const)('%s', async (_label, params, index, from, to) => {
    const { el, host } = await mount(params, from);
    await settle();
    host.engine.slideTo(index, { speed: 0 });
    await settle();
    expect(host.state.value.activeIndex).toBe(index);

    el.style.width = `${to}px`;
    await settle();
    expect(host.state.value.activeIndex).toBe(index);
    expect(slideInView(el)).toBe(index);
    expect(host.state.value.translate).toBeCloseTo(-wrapper(el).scrollLeft, 0);
  });

  it.each([
    ['shrink', '300px', '200px'],
    ['grow', '300px', '400px'],
  ] as const)(
    "slidesPerView 'auto', slides sized by CSS: %s",
    async (_label, slideFrom, slideTo) => {
      const { el, host } = await mount({ slidesPerView: 'auto' }, 600, slideFrom);
      await settle();
      host.engine.slideTo(2, { speed: 0 });
      await settle();
      expect(slideInView(el)).toBe(2);

      el.style.setProperty('--slide', slideTo);
      el.style.width = '599px'; // the container resizes with its slides
      await settle();
      expect(host.state.value.activeIndex).toBe(2);
      expect(slideInView(el)).toBe(2);
      expect(host.state.value.translate).toBeCloseTo(-wrapper(el).scrollLeft, 0);
    },
  );

  it.each([
    ['shrink', 600, 400],
    ['grow', 600, 900],
  ] as const)('centeredSlides: %s', async (_label, from, to) => {
    const { el, host } = await mount({ slidesPerView: 1.5, centeredSlides: true }, from);
    await settle();
    host.engine.slideTo(3, { speed: 0 });
    await settle();
    expect(slideInView(el, true)).toBe(3);

    el.style.width = `${to}px`;
    await settle();
    expect(host.state.value.activeIndex).toBe(3);
    expect(slideInView(el, true)).toBe(3);
  });

  it('initialSlide: mounts scrolled onto that slide', async () => {
    const { el, host } = await mount({ slidesPerView: 1, initialSlide: 3 }, 600);
    await settle();
    expect(host.state.value.activeIndex).toBe(3);
    expect(slideInView(el)).toBe(3);
  });

  it('navigates normally after a padding-only container change', async () => {
    const { el, host } = await mount({ slidesPerView: 1 }, 600);
    await settle();
    const container = el.querySelector<HTMLElement>('.v-surfer')!;
    container.style.boxSizing = 'content-box';
    container.style.width = '600px';
    container.style.paddingLeft = '20px';
    await settle();
    host.engine.slideNext({ speed: 0 });
    await settle();
    expect(host.state.value.activeIndex).toBe(1);
    wrapper(el).scrollLeft = 1200; // a user scroll lands on slide 2
    await settle();
    expect(host.state.value.activeIndex).toBe(2);
  });
});
