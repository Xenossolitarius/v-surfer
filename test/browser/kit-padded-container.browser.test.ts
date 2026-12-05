import { describe, it, expect, afterEach } from 'vitest';
import { nextTick } from 'vue';
import { mountKitSurfer, type MountedKit } from '../../test/setup/browser-harness';
import '../../src/vue/styles/core.css';

// The wrapper fills the container's content box, so that is the room the slides share:
// padding on the container is not slide space (frozen updateSize subtracts it too).

let kit: MountedKit | undefined;

afterEach(() => {
  kit?.destroy();
  kit = undefined;
});

async function settle() {
  await nextTick();
  for (let i = 0; i < 3; i += 1) await new Promise((r) => requestAnimationFrame(() => r(null)));
}

describe('Surfer in a padded container (browser, real layout)', () => {
  it.each([
    ['horizontal', 'horizontal', '0 20px', 560],
    ['vertical', 'vertical', '15px 0', 270],
  ] as const)('%s: slides fill the content box', async (_label, direction, padding, room) => {
    kit = mountKitSurfer(5, { slidesPerView: 1, direction }, 600, 300, 100);
    const container = kit.el.querySelector<HTMLElement>('.v-surfer')!;
    container.style.padding = padding;
    container.style.boxSizing = 'border-box';
    await settle();
    expect(kit.host.state.value.size).toBe(room);
    expect(kit.host.state.value.slidesSizesGrid[0]).toBe(room);

    kit.host.engine.slideNext({ speed: 0 });
    await settle();
    const box = container.getBoundingClientRect();
    const slide = kit.el
      .querySelectorAll<HTMLElement>('.v-surfer-slide')[1]!
      .getBoundingClientRect();
    if (direction === 'horizontal') {
      expect(slide.left).toBeCloseTo(box.left + 20, 0);
      expect(slide.width).toBeCloseTo(room, 0);
    } else {
      expect(slide.top).toBeCloseTo(box.top + 15, 0);
      expect(slide.height).toBeCloseTo(room, 0);
    }
  });
});
