import { describe, it, expect, afterEach } from 'vitest';
import { createSSRApp, defineComponent, h, nextTick, ref, type App } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import { useSurferSlide } from '../../src/vue/slide-context';

// On the server a slide holding no component renders as a plain element; the client renders
// SlideRoot there and hydrates it onto that element. The hydration must match, keep the
// server's nodes, and leave a live slide behind.

const label = ref('A');

const Flags = defineComponent({
  setup() {
    const slide = useSurferSlide();
    return () => h('b', { class: 'flags' }, `${slide.value.index}`);
  },
});

const root = () => ({
  render: () =>
    h(
      Surfer,
      { slidesPerView: 2 },
      {
        default: () =>
          Array.from({ length: 4 }, (_, i) =>
            h(
              Item,
              { data: i, key: i, class: 'mine' },
              // Even slides hold only elements (the plain path on the server); odd ones
              // hold a component that reads its slide (SlideRoot on the server too).
              { default: () => (i % 2 ? h(Flags) : h('span', { class: 'label' }, label.value)) },
            ),
          ),
      },
    ),
});

/** The server's HTML: rendered with no `document`, as a real server renders it. */
async function serverHtml(): Promise<string> {
  const doc = Object.getOwnPropertyDescriptor(globalThis, 'document')!;
  Reflect.deleteProperty(globalThis, 'document');
  try {
    return await renderToString(createSSRApp(root()));
  } finally {
    Object.defineProperty(globalThis, 'document', doc);
  }
}

const apps: App[] = [];
afterEach(() => {
  apps.splice(0).forEach((app) => app.unmount());
  document.body.innerHTML = '';
  label.value = 'A';
});

describe('hydrating a server-rendered plain slide', () => {
  it('matches the server HTML, keeps its nodes and stays live', async () => {
    const html = await serverHtml();
    const el = document.createElement('div');
    el.innerHTML = html;
    document.body.append(el);
    const before = [...el.querySelectorAll('.v-surfer-slide')];
    expect(before).toHaveLength(4);
    expect(el.querySelectorAll('.flags')).toHaveLength(2);

    const warnings: string[] = [];
    const app = createSSRApp(root());
    app.config.warnHandler = (msg) => warnings.push(msg);
    app.mount(el);
    apps.push(app);

    expect(warnings.filter((w) => w.includes('Hydration'))).toEqual([]);
    const after = [...el.querySelectorAll('.v-surfer-slide')];
    expect(after).toHaveLength(4);
    after.forEach((node, i) => expect(node).toBe(before[i]));
    expect(after.every((node) => node.classList.contains('mine'))).toBe(true);

    // The hydrated slide is live: its slot content follows reactive state.
    label.value = 'B';
    await nextTick();
    expect([...el.querySelectorAll('.label')].map((n) => n.textContent)).toEqual(['B', 'B']);
    expect([...el.querySelectorAll('.flags')].map((n) => n.textContent)).toEqual(['1', '3']);
  });
});
