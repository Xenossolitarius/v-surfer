import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';

describe('reducedMotion SSR', () => {
  it('renders without matchMedia and emits no reduced-motion class on the server', async () => {
    const app = createSSRApp({
      render: () =>
        h(
          Surfer,
          { slidesPerView: 1 },
          { default: () => Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })) },
        ),
    });
    const html = await renderToString(app);
    expect(html).toContain('v-surfer');
    expect(html).not.toContain('v-surfer-reduced-motion');
  });
});
