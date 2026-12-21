import { describe, it, expect } from 'vitest';
import { createSSRApp, defineComponent, h, withCtx, type VNodeChild } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import { useSurferSlide } from '../../src/vue/slide-context';

// On the server a slide whose content holds no component renders as a plain element, with
// no SlideRoot around it. The markup must be the element SlideRoot renders, byte for byte,
// and a component inside a slide must still read its own slide through useSurferSlide().

// Renders the first node of its slot and nothing else, as its single root, so the markup is
// that node's. Holding it puts the slide on the SlideRoot path with the same content.
const PassThrough = defineComponent({
  setup:
    (_, { slots }) =>
    () =>
      slots.default?.()[0],
});

const tile = (i: number): VNodeChild =>
  h('a', { class: 'tile', href: `/game/${i}` }, [
    h('img', { src: `/img/${i}.webp`, alt: `Game ${i}` }),
    h('span', `Game ${i}`),
  ]);

type ItemProps = Record<string, unknown>;

function render(
  surferProps: Record<string, unknown>,
  itemProps: (i: number) => ItemProps,
  content: (i: number) => VNodeChild,
  compiled = false,
): Promise<string> {
  return renderToString(
    createSSRApp({
      render: () =>
        h(Surfer, surferProps, {
          default: () =>
            Array.from({ length: 5 }, (_, i) => {
              const slot = () => content(i);
              return h(
                Item,
                { data: i, key: i, ...itemProps(i) },
                { default: compiled ? withCtx(slot) : slot },
              );
            }),
        }),
    }),
  );
}

const cases: [string, Record<string, unknown>, (i: number) => ItemProps][] = [
  ['default', { slidesPerView: 3, spaceBetween: 10 }, () => ({})],
  ['loop', { slidesPerView: 2, loop: true }, () => ({})],
  ['css mode', { slidesPerView: 2.5, cssMode: true }, () => ({})],
  ['auto', { slidesPerView: 'auto' }, () => ({})],
  ['vertical', { slidesPerView: 2, direction: 'vertical' }, () => ({})],
  ['item tag', { slidesPerView: 2, wrapperTag: 'ul' }, () => ({ tag: 'li' })],
  [
    'item attrs',
    { slidesPerView: 2 },
    (i) => ({ class: ['mine', { odd: i % 2 }], id: `s${i}`, 'data-x': i, 'aria-label': 'a' }),
  ],
  ['item style object', { slidesPerView: 2 }, () => ({ style: { color: 'red' } })],
  // Attrs named like SlideRoot's own props: SlideRoot takes them as props, so they never
  // reach its element. The server must render the same.
  [
    'item attrs named like SlideRoot props',
    { slidesPerView: 2 },
    () => ({ layout: 'wide', flags: 'x', 'slide-ref': 'r', liveSlide: 'l', title: 't' }),
  ],
  ['item style string', { slidesPerView: 2 }, () => ({ style: 'color: red' })],
];

describe('server: a slide with no component in it', () => {
  for (const [name, surferProps, itemProps] of cases) {
    it(`renders the element SlideRoot renders (${name})`, async () => {
      const plain = await render(surferProps, itemProps, tile);
      const viaSlideRoot = await render(surferProps, itemProps, (i) =>
        h(PassThrough, null, { default: () => tile(i) }),
      );
      expect(plain).toBe(viaSlideRoot);
      expect(plain).toContain('class="tile"');
    });
  }

  it('renders the element SlideRoot renders for a compiled (withCtx) slot', async () => {
    const plain = await render({ slidesPerView: 2 }, () => ({}), tile, true);
    const viaSlideRoot = await render(
      { slidesPerView: 2 },
      () => ({}),
      (i) => h(PassThrough, null, { default: () => tile(i) }),
      true,
    );
    expect(plain).toBe(viaSlideRoot);
  });

  it('renders text-only and empty slot content as SlideRoot does', async () => {
    for (const content of [() => 'text', () => null]) {
      const plain = await render({ slidesPerView: 2 }, () => ({}), content);
      const viaSlideRoot = await render(
        { slidesPerView: 2 },
        () => ({}),
        () => h(PassThrough, null, { default: content }),
      );
      expect(plain).toBe(viaSlideRoot);
    }
  });
});

describe('server: a slide with a component in it', () => {
  it('useSurferSlide() reads its own slide, however deep the component sits', async () => {
    const Flags = defineComponent({
      setup() {
        const slide = useSurferSlide();
        return () =>
          h('b', { class: 'flags' }, `${slide.value.index}:${slide.value.isActive ? 'on' : 'off'}`);
      },
    });
    const html = await render(
      { slidesPerView: 2, initialSlide: 1 },
      () => ({}),
      (i) => (i % 2 ? h('div', [h('section', [h(Flags)])]) : tile(i)),
    );
    const flags = [...html.matchAll(/<b class="flags">([^<]*)<\/b>/g)].map((m) => m[1]);
    expect(flags).toEqual(['1:on', '3:off']);
    expect(html.match(/class="tile"/g)).toHaveLength(3);
  });
});
