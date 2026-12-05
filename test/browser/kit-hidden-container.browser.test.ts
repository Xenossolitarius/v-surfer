import { describe, it, expect, afterEach } from 'vitest';
import { nextTick } from 'vue';
import { mountKitSurfer, type MountedKit } from '../../test/setup/browser-harness';
import '../../src/vue/styles/core.css';

// A surfer inside a closed tab or modal: mounted, or driven, while its container is
// `display: none` (no size), then shown. Whatever happened while hidden, once shown the
// slide it says is active must be the one in view (Swiper #8240 was the update() path).

let kit: MountedKit | undefined;

afterEach(() => {
  kit?.destroy();
  kit = undefined;
});

async function settle() {
  await nextTick();
  for (let i = 0; i < 3; i += 1) await new Promise((r) => requestAnimationFrame(() => r(null)));
}

// The slide whose content reads `Slide n` sits at the container's left edge.
function slideInView(el: HTMLElement): number | null {
  const container = el.querySelector<HTMLElement>('.v-surfer')!;
  const left = container.getBoundingClientRect().left;
  for (const slide of el.querySelectorAll<HTMLElement>('.v-surfer-slide')) {
    if (Math.abs(slide.getBoundingClientRect().left - left) < 1) {
      return Number(slide.textContent!.replace('Slide ', '')) - 1;
    }
  }
  return null;
}

function hide(el: HTMLElement) {
  el.style.display = 'none';
}
function show(el: HTMLElement) {
  el.style.display = '';
}

describe('Surfer in a hidden container (browser, real layout)', () => {
  it('mounted hidden with initialSlide: shows that slide once visible', async () => {
    kit = mountKitSurfer(5, { slidesPerView: 1, initialSlide: 2 }, 600, 300, 600);
    hide(kit.el);
    await settle();
    expect(kit.host.state.value.size).toBe(0); // never measured
    show(kit.el);
    await settle();
    expect(kit.host.state.value.activeIndex).toBe(2);
    expect(kit.host.state.value.translate).toBe(-1200);
    expect(slideInView(kit.el)).toBe(2);
  });

  it('navigated while never measured: shows the slide it navigated to', async () => {
    kit = mountKitSurfer(5, { slidesPerView: 1 }, 600, 300, 600);
    hide(kit.el);
    await settle();
    expect(kit.host.state.value.size).toBe(0); // never measured
    kit.host.engine.slideTo(3, { speed: 0 });
    await settle();
    show(kit.el);
    await settle();
    expect(kit.host.state.value.activeIndex).toBe(3);
    expect(slideInView(kit.el)).toBe(3);
  });

  // Never measured, the grid is a single stop, so prev had no previous snap and fell to 0,
  // and next ran past the last slide. Navigation works on indexes until the first measure.
  it.each([
    ['next, next, prev', 5, {}, ['next', 'next', 'prev'], 1],
    [
      'groups of 2: next, next, prev',
      8,
      { slidesPerView: 2, slidesPerGroup: 2 },
      ['next', 'next', 'prev'],
      2,
    ],
    [
      'group skip 1, groups of 2: next ×3, prev ×2',
      8,
      { slidesPerView: 2, slidesPerGroup: 2, slidesPerGroupSkip: 1 },
      ['next', 'next', 'next', 'prev', 'prev'],
      1,
    ],
    ['next past the end', 5, {}, Array<'next'>(8).fill('next'), 4],
    ['rewind: next, next', 5, { rewind: true }, ['next', 'next'], 2],
    ['rewind: prev from the first slide', 5, { rewind: true }, ['prev'], 4],
  ] as const)(
    'navigated while never measured (%s): shows the slide it got to',
    async (_label, count, params, steps, expected) => {
      kit = mountKitSurfer(count, { slidesPerView: 1, ...params }, 600, 300, 300);
      hide(kit.el);
      await settle();
      expect(kit.host.state.value.size).toBe(0); // never measured
      for (const step of steps) {
        if (step === 'next') kit.host.engine.slideNext({ speed: 0 });
        else kit.host.engine.slidePrev({ speed: 0 });
        expect(kit.host.state.value.activeIndex).toBeLessThan(count);
      }
      expect(kit.host.state.value.activeIndex).toBe(expected);
      show(kit.el);
      await settle();
      expect(kit.host.state.value.activeIndex).toBe(expected);
      expect(slideInView(kit.el)).toBe(expected);
    },
  );

  it('hidden after measuring, navigated, then shown: stays on the new slide', async () => {
    kit = mountKitSurfer(5, { slidesPerView: 1 }, 600, 300, 600);
    await settle();
    kit.host.engine.slideTo(1, { speed: 0 });
    await settle();
    hide(kit.el);
    await settle();
    kit.host.engine.slideNext({ speed: 0 });
    kit.host.engine.slideNext({ speed: 0 });
    await settle();
    show(kit.el);
    await settle();
    expect(kit.host.state.value.activeIndex).toBe(3);
    expect(slideInView(kit.el)).toBe(3);
  });

  it("slidesPerView 'auto' mounted hidden: measures the slides once visible", async () => {
    const widths = [200, 300, 250, 150, 400];
    kit = mountKitSurfer(
      5,
      { slidesPerView: 'auto', initialSlide: 2 },
      600,
      300,
      (i) => widths[i]!,
    );
    hide(kit.el);
    await settle();
    expect(kit.host.state.value.size).toBe(0); // never measured
    show(kit.el);
    await settle();
    expect(kit.host.state.value.slidesSizesGrid).toEqual(widths);
    expect(kit.host.state.value.activeIndex).toBe(2);
    expect(slideInView(kit.el)).toBe(2);
  });

  it('loop mounted hidden with initialSlide: shows that slide once visible', async () => {
    kit = mountKitSurfer(6, { slidesPerView: 1, loop: true, initialSlide: 2 }, 600, 300, 600);
    hide(kit.el);
    await settle();
    expect(kit.host.state.value.size).toBe(0); // never measured
    show(kit.el);
    await settle();
    expect(kit.host.state.value.realIndex).toBe(2);
    expect(slideInView(kit.el)).toBe(2);
    kit.host.engine.slideNext({ speed: 0 });
    await settle();
    expect(kit.host.state.value.realIndex).toBe(3);
    expect(slideInView(kit.el)).toBe(3);
  });
});
