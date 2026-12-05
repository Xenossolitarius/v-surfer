import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h, defineComponent, ref, shallowRef, type PropType } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import SurferThumbs, { ThumbsModule } from '../../src/vue/modules/thumbs';
import { useSurferHost, type ModuleHost } from '../../src/vue/module-host';

const ACTIVE = 'v-surfer-slide-thumb-active';

interface Options {
  main?: Record<string, unknown>;
  thumbs?: Record<string, unknown>;
  thumbsProps?: Record<string, unknown>;
  count?: number;
  /** Hand Thumbs the thumbs host through a deep ref(), the way the docs show onReady. */
  deepRef?: boolean;
  /** Start without a thumbs host; the test sets it later. */
  late?: boolean;
}

function setup(o: Options = {}) {
  const count = o.count ?? 8;
  const mainHost = useSurferHost({
    slidesPerView: 1,
    spaceBetween: 0,
    speed: 0,
    modules: [ThumbsModule],
    ...o.main,
  });
  const thumbsHost = useSurferHost({ slidesPerView: 4, spaceBetween: 0, speed: 0, ...o.thumbs });
  const handle = o.deepRef ? ref<ModuleHost | null>(null) : shallowRef<ModuleHost | null>(null);
  if (!o.late) handle.value = thumbsHost as unknown as ModuleHost;
  const showThumbs = ref(true);

  const App = defineComponent({
    props: { extra: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) } },
    setup() {
      const slides = (prefix: string) =>
        Array.from({ length: count }, (_, i) =>
          h(Item, { data: i, key: i }, () => `${prefix}${i}`),
        );
      return () =>
        h('div', [
          h(
            Surfer,
            { host: mainHost, class: 'main' },
            {
              default: () => [
                ...slides('m'),
                showThumbs.value
                  ? h(SurferThumbs, { surfer: handle.value, ...o.thumbsProps })
                  : null,
              ],
            },
          ),
          h(Surfer, { host: thumbsHost, class: 'thumbs' }, { default: () => slides('t') }),
        ]);
    },
  });
  const wrapper = mount(App, { attachTo: document.body });
  const thumbEls = () => wrapper.findAll('.thumbs .v-surfer-slide');
  const activeThumbs = () =>
    thumbEls()
      .filter((t) => t.classes().includes(ACTIVE))
      .map((t) => t.text())
      .sort();
  const clickThumb = async (label: string) => {
    thumbEls()
      .find((t) => t.text() === label)!
      .element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPromises();
  };
  return { wrapper, mainHost, thumbsHost, handle, showThumbs, thumbEls, activeThumbs, clickThumb };
}

describe('<Thumbs>', () => {
  it("marks the thumb of the main surfer's active slide, and the thumbs container", async () => {
    const t = setup();
    await flushPromises();
    expect(t.activeThumbs()).toEqual(['t0']);
    expect(t.wrapper.find('.thumbs').classes()).toContain('v-surfer-thumbs');
    t.mainHost.goTo(2);
    await flushPromises();
    expect(t.activeThumbs()).toEqual(['t2']);
    t.wrapper.unmount();
  });

  it('a click on a thumb moves the main surfer there', async () => {
    const t = setup();
    await flushPromises();
    await t.clickThumb('t3');
    expect(t.mainHost.activeIndex.value).toBe(3);
    expect(t.activeThumbs()).toEqual(['t3']);
    t.wrapper.unmount();
  });

  it('ignores the click that ends a drag on the thumbs', async () => {
    const t = setup();
    await flushPromises();
    const el = t.thumbEls()[2]!.element;
    el.dispatchEvent(
      new PointerEvent('pointerdown', { pointerId: 1, clientX: 500, clientY: 10, bubbles: true }),
    );
    document.dispatchEvent(
      new PointerEvent('pointermove', { pointerId: 1, clientX: 440, clientY: 10, bubbles: true }),
    );
    document.dispatchEvent(
      new PointerEvent('pointerup', { pointerId: 1, clientX: 440, clientY: 10, bubbles: true }),
    );
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPromises();
    expect(t.mainHost.activeIndex.value).toBe(0);
    t.wrapper.unmount();
  });

  it('marks one thumb per visible main slide, unless multipleActiveThumbs is off', async () => {
    const many = setup({ main: { slidesPerView: 2 } });
    await flushPromises();
    expect(many.activeThumbs()).toEqual(['t0', 't1']);
    many.wrapper.unmount();

    const one = setup({ main: { slidesPerView: 2 }, thumbsProps: { multipleActiveThumbs: false } });
    await flushPromises();
    expect(one.activeThumbs()).toEqual(['t0']);
    one.wrapper.unmount();
  });

  it('scrolls the thumbs to an active thumb that is out of view', async () => {
    const t = setup();
    await flushPromises();
    // Four 200px thumbs per 800px view: t6 starts out of view.
    expect(t.thumbsHost.slides.value[6]!.isVisible).toBe(false);
    t.mainHost.goTo(6);
    await flushPromises();
    expect(t.thumbsHost.slides.value[6]!.isVisible).toBe(true);
    t.wrapper.unmount();
  });

  it('autoScrollOffset keeps thumbs ahead of the active one in view', async () => {
    const t = setup({ thumbsProps: { autoScrollOffset: 1 } });
    await flushPromises();
    t.mainHost.goTo(3);
    await flushPromises();
    // t3 is in view already, but t4 (one past it) is not: the thumbs move on.
    expect(t.thumbsHost.slides.value[4]!.isVisible).toBe(true);
    t.wrapper.unmount();
  });

  it('matches by real index when the main surfer loops', async () => {
    const t = setup({ main: { loop: true } });
    await flushPromises();
    t.mainHost.slideToLoop(7);
    await flushPromises();
    expect(t.activeThumbs()).toEqual(['t7']);
    await t.clickThumb('t5');
    expect(t.mainHost.realIndex.value).toBe(5);
    expect(t.activeThumbs()).toEqual(['t5']);
    t.wrapper.unmount();
  });

  it('picks up a thumbs host that arrives later, and drops its classes on unmount', async () => {
    const t = setup({ late: true });
    await flushPromises();
    expect(t.activeThumbs()).toEqual([]);
    t.handle.value = t.thumbsHost as unknown as ModuleHost;
    await flushPromises();
    expect(t.activeThumbs()).toEqual(['t0']);
    t.showThumbs.value = false;
    await flushPromises();
    expect(t.activeThumbs()).toEqual([]);
    expect(t.wrapper.find('.thumbs').classes()).not.toContain('v-surfer-thumbs');
    t.wrapper.unmount();
  });

  it('works with a host kept in a deep ref()', async () => {
    const t = setup({ deepRef: true });
    await flushPromises();
    await t.clickThumb('t2');
    expect(t.mainHost.activeIndex.value).toBe(2);
    expect(t.activeThumbs()).toEqual(['t2']);
    t.wrapper.unmount();
  });
});
