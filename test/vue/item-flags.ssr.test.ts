import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ItemFlags } from '../../src/vue/get-items';

// Nothing is measured on the server, so isNear falls back to what slidesPerView would show:
// a lazy image behind `v-if="isNear"` is already in the server markup for the slides about
// to be seen, and absent for the rest.
async function nearOnServer(props: Record<string, unknown>, count = 6): Promise<number[]> {
  const app = createSSRApp({
    render: () =>
      h(Surfer, props, {
        default: () =>
          Array.from({ length: count }, (_, i) =>
            h(
              Item,
              { data: i, key: i },
              { default: (f: ItemFlags) => (f.isNear ? h('img', { 'data-near': i }) : null) },
            ),
          ),
      }),
  });
  const html = await renderToString(app);
  return [...html.matchAll(/data-near="(\d+)"/g)].map((m) => Number(m[1]));
}

describe('isNear on the server', () => {
  it('marks the slides slidesPerView would show, widened by nearRange', async () => {
    expect(await nearOnServer({ slidesPerView: 1, initialSlide: 2 })).toEqual([1, 2, 3]);
    expect(await nearOnServer({ slidesPerView: 2, nearRange: 0 })).toEqual([0, 1]);
  });

  it('centers the span on a centered active slide', async () => {
    expect(
      await nearOnServer({
        slidesPerView: 1.5,
        centeredSlides: true,
        initialSlide: 3,
        nearRange: 0,
      }),
    ).toEqual([2, 3, 4]);
  });
});
