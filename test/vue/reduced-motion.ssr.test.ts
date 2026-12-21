import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import { useSurferHost } from '../../src/vue/module-host';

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

  it('leaves the host with reduced motion off and a fresh overrides object without speed', async () => {
    const host = useSurferHost({ slidesPerView: 1 });
    host.reducedMotion.value = true;
    const before = { speed: 0, spaceBetween: 4 };
    host.paramOverrides.value = before;
    const app = createSSRApp({
      render: () =>
        h(
          Surfer,
          { host, reducedMotion: true },
          { default: () => Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })) },
        ),
    });
    await renderToString(app);
    expect(host.reducedMotion.value).toBe(false);
    expect(host.paramOverrides.value).toEqual({ spaceBetween: 4 });
    expect(host.paramOverrides.value).not.toBe(before);
    host.dispose();
  });
});
