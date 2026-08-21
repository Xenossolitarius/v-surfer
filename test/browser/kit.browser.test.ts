import { describe, it, expect, afterEach } from 'vitest';
import { nextTick } from 'vue';
import { mountKitSurfer, type MountedKit } from '../../test/setup/browser-harness';

let mounted: MountedKit | undefined;

afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
});

describe('Surfer (browser, real layout)', () => {
  it('measures the real container and sizes slides to it', async () => {
    mounted = mountKitSurfer(5, { slidesPerView: 1 }, 600, 300, 200);
    await nextTick();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const first = mounted.el.querySelector('.v-surfer-slide') as HTMLElement;
    expect(first.getBoundingClientRect().width).toBeGreaterThan(0);
    // slidesPerView 1 → slide width == container width (600)
    expect(Math.round(first.getBoundingClientRect().width)).toBe(600);
  });

  it('is not a scroll container, so a focused control cannot displace the strip', async () => {
    // The wrapper's layout spans every slide, so an `overflow: hidden` container would be
    // scrollable: focusing a control low in that strip (a nav button, a link in a slide)
    // makes the browser scroll-into-view the container and carry the slider out of frame.
    // A11y's focus handler only resets that for focus INSIDE a slide, so the container
    // itself must not be scrollable in the first place.
    mounted = mountKitSurfer(8, { slidesPerView: 4, direction: 'vertical' }, 600, 320, 200);
    await nextTick();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const container = mounted.el.querySelector('.v-surfer') as HTMLElement;
    const wrapper = mounted.el.querySelector('.v-surfer-wrapper') as HTMLElement;
    // precondition: the strip really is taller than its window
    expect(wrapper.offsetHeight).toBeGreaterThan(container.clientHeight);

    const deep = document.createElement('button');
    deep.style.cssText = 'position:absolute;top:900px;left:0';
    container.append(deep);
    deep.focus();
    expect(container.scrollTop).toBe(0);

    container.scrollTop = 500;
    expect(container.scrollTop).toBe(0);
    deep.remove();
  });

  it('advances and applies a real transform', async () => {
    mounted = mountKitSurfer(5, { slidesPerView: 1 }, 600, 300, 200);
    await nextTick();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const { host } = mounted;
    host.engine.slideNext({ speed: 0 });
    await nextTick();
    expect(host.state.value.activeIndex).toBe(1);
    expect(host.state.value.translate).toBeLessThan(0);
  });
});
