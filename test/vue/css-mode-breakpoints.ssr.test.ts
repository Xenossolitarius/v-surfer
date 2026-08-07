import { describe, it, expect } from 'vitest';
import { createSSRApp, defineComponent, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';

// Breakpoints never resolve on the server (no viewport / container to measure),
// so SSR always renders the BASE params' mode. These pin that contract for
// breakpoint-driven cssMode: the base mode is the SSR lever — put the mode you
// want served in the base and override it at the breakpoint.
function ssrWith(props: Record<string, unknown>): Promise<string> {
  const App = defineComponent({
    render() {
      return h(
        Surfer,
        { slidesPerView: 1, spaceBetween: 0, ...props },
        {
          default: () =>
            Array.from({ length: 4 }, (_, i) =>
              h(Item, { data: i, key: i }, { default: () => h('div', `S${i}`) }),
            ),
        },
      );
    },
  });
  return renderToString(createSSRApp(App));
}

describe('breakpoint-driven cssMode (SSR)', () => {
  it('base JS mode + cssMode breakpoint → server renders transform mode', async () => {
    const html = await ssrWith({ breakpoints: { 1024: { cssMode: true } } });
    expect(html).not.toContain('v-surfer-css-mode');
    expect(html).toContain('transform:translate3d');
    expect(html).not.toContain('scroll-snap-type');
  });

  it('base cssMode + JS breakpoint → server renders native scroll mode', async () => {
    const html = await ssrWith({ cssMode: true, breakpoints: { 1024: { cssMode: false } } });
    expect(html).toContain('v-surfer-css-mode');
    expect(html).toContain('scroll-snap-type');
    expect(html).not.toContain('transform:translate3d');
  });
});
