import { describe, it, expect, afterEach } from 'vitest';
import { userEvent } from 'vitest/browser';
import { createApp, h, nextTick } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import SurferA11y, { A11yModule } from '../../src/vue/modules/a11y';
import type { ModuleHost } from '../../src/vue/module-host';
import '../../src/vue/styles/core.css';

// Keyboard users must be able to Tab through a looping carousel and out the other side.
// A loop keeps its slides in rotated DOM order; if moving focus onto a slide rotated them
// again, there would always be another slide after the focused one and Tab would cycle
// forever (Swiper #8181). Each slide's button must take focus once, then focus leaves.

const COUNT = 6;
let destroy: (() => void) | undefined;

afterEach(() => {
  destroy?.();
  destroy = undefined;
});

async function settle() {
  await nextTick();
  for (let i = 0; i < 3; i += 1) await new Promise((r) => requestAnimationFrame(() => r(null)));
}

function mount(params: Record<string, unknown>): Promise<ModuleHost> {
  const el = document.createElement('div');
  el.style.width = '600px';
  document.body.appendChild(el);
  return new Promise((resolve) => {
    const app = createApp({
      render: () => [
        h('button', { id: 'before' }, 'before'),
        h(
          Surfer,
          { modules: [A11yModule], loop: true, ...params, onReady: resolve },
          {
            default: () => [
              ...Array.from({ length: COUNT }, (_, i) =>
                h(Item, { key: i, data: i }, () => h('button', { id: `b${i}` }, `b${i}`)),
              ),
              h(SurferA11y),
            ],
          },
        ),
        h('button', { id: 'after' }, 'after'),
      ],
    });
    app.mount(el);
    destroy = () => {
      app.unmount();
      el.remove();
    };
  });
}

// Tab (or Shift+Tab) from `from` until `to` has focus; the ids focused on the way.
async function walk(from: string, to: string, shift: boolean): Promise<string[]> {
  document.getElementById(from)!.focus();
  const seen: string[] = [];
  for (let i = 0; i < COUNT * 3 && document.activeElement?.id !== to; i += 1) {
    await userEvent.tab({ shift });
    await settle();
    seen.push(document.activeElement?.id ?? '');
  }
  return seen;
}

describe('A11y: Tab leaves a looping carousel (browser)', () => {
  it.each([
    ['slidesPerView 1, rotated forward', { slidesPerView: 1 }, 7],
    ['slidesPerView 1, rotated back', { slidesPerView: 1 }, -2],
    ['slidesPerView 2, rotated back', { slidesPerView: 2 }, -4],
  ] as const)('%s', async (_label, params, moves) => {
    const host = await mount(params);
    await settle();
    for (let i = 0; i < Math.abs(moves); i += 1) {
      if (moves > 0) host.engine.slideNext({ speed: 0 });
      else host.engine.slidePrev({ speed: 0 });
      await settle();
    }
    // The loop really is rotated: DOM order no longer starts at slide 0.
    expect(document.querySelector('.v-surfer-slide button')!.id).not.toBe('b0');

    const forward = await walk('before', 'after', false);
    expect(forward.at(-1)).toBe('after');
    expect(forward.slice(0, -1).toSorted()).toEqual(
      Array.from({ length: COUNT }, (_, i) => `b${i}`),
    );

    const back = await walk('after', 'before', true);
    expect(back.at(-1)).toBe('before');
    expect(back).toHaveLength(COUNT + 1);
  });
});
