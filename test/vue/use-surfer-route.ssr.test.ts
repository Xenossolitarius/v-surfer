import { describe, it, expect } from 'vitest';
import { createSSRApp, h, shallowRef, defineComponent } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import { useSurferRoute, type SurferRouter } from '../../src/vue/use-surfer-route';

const router: SurferRouter = {
  currentRoute: shallowRef({ query: { slide: '3' }, hash: '' }),
  replace: () => undefined,
  push: () => undefined,
};

describe('useSurferRoute on the server', () => {
  it('a router-backed initialSlide makes the server render start on the URL slide', async () => {
    const App = defineComponent({
      setup() {
        const { initialSlide } = useSurferRoute(null, { router });
        return () =>
          h(
            Surfer,
            { slidesPerView: 1, initialSlide },
            {
              default: () =>
                Array.from({ length: 5 }, (_, i) => h(Item, { data: i, key: i }, () => `s${i}`)),
            },
          );
      },
    });
    const html = await renderToString(createSSRApp(App));
    expect(html).toMatch(/v-surfer-slide-active[^>]*>s2</);
  });

  it('without a router the server stays on the first slide', async () => {
    const App = defineComponent({
      setup() {
        const { initialSlide } = useSurferRoute(null);
        return () =>
          h(
            Surfer,
            { slidesPerView: 1, initialSlide },
            {
              default: () =>
                Array.from({ length: 5 }, (_, i) => h(Item, { data: i, key: i }, () => `s${i}`)),
            },
          );
      },
    });
    const html = await renderToString(createSSRApp(App));
    expect(html).toMatch(/v-surfer-slide-active[^>]*>s0</);
  });
});
