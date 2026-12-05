import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h, defineComponent } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';
import { useSurferSlide } from '../../src/vue/slide-context';
import type { ItemFlags } from '../../src/vue/get-items';

// Each slide renders its own flags, so the DOM shows what the slot was handed.
function mountProbes(props: Record<string, unknown> = {}, count = 6) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      onReady: (h2: ModuleHost) => (host = h2),
      ...props,
    },
    slots: {
      default: () =>
        Array.from({ length: count }, (_, i) =>
          h(
            Item,
            { data: i, key: i },
            {
              default: (f: ItemFlags) =>
                h('span', {
                  class: 'probe',
                  'data-real': f.realIndex,
                  'data-near': String(f.isNear),
                  'data-progress': f.progress.toFixed(3),
                }),
            },
          ),
        ),
    },
  });
  return { wrapper, host: () => host! };
}

/** The real indices whose slot was told isNear, in ascending order. */
const nearReal = (wrapper: ReturnType<typeof mount>) =>
  wrapper
    .findAll('.probe')
    .filter((p) => p.attributes('data-near') === 'true')
    .map((p) => Number(p.attributes('data-real')))
    .sort((a, b) => a - b);

/** progress by real index. */
const progressOf = (wrapper: ReturnType<typeof mount>) =>
  Object.fromEntries(
    wrapper
      .findAll('.probe')
      .map((p) => [Number(p.attributes('data-real')), Number(p.attributes('data-progress'))]),
  );

describe('<Item> slot flag isNear', () => {
  it('covers the visible slide and one slide either side by default', async () => {
    const { wrapper, host } = mountProbes();
    await flushPromises();
    expect(nearReal(wrapper)).toEqual([0, 1]);
    host().goTo(3, { speed: 0 });
    await flushPromises();
    expect(nearReal(wrapper)).toEqual([2, 3, 4]);
    wrapper.unmount();
  });

  it('follows nearRange, including 0 (the visible slides alone)', async () => {
    const wide = mountProbes({ nearRange: 2, initialSlide: 3 });
    await flushPromises();
    expect(nearReal(wide.wrapper)).toEqual([1, 2, 3, 4, 5]);
    wide.wrapper.unmount();

    const tight = mountProbes({ nearRange: 0, slidesPerView: 2 });
    await flushPromises();
    expect(nearReal(tight.wrapper)).toEqual([0, 1]);
    tight.wrapper.unmount();
  });

  it('wraps around under loop', async () => {
    const { wrapper } = mountProbes({ loop: true }, 8);
    await flushPromises();
    expect(nearReal(wrapper)).toEqual([0, 1, 7]);
    wrapper.unmount();
  });
});

describe('<Item> slot flag progress', () => {
  it('is 0 in the active position, positive behind it, negative ahead', async () => {
    const { wrapper, host } = mountProbes();
    await flushPromises();
    expect(progressOf(wrapper)).toMatchObject({ 0: 0, 1: -1, 2: -2 });
    host().goTo(2, { speed: 0 });
    await flushPromises();
    expect(progressOf(wrapper)).toMatchObject({ 0: 2, 1: 1, 2: 0, 3: -1 });
    wrapper.unmount();
  });

  it('is continuous between snaps', async () => {
    const { wrapper, host } = mountProbes();
    await flushPromises();
    // 800px slides: a quarter of the way from slide 1 towards slide 2.
    host().setTranslate(-1000);
    await flushPromises();
    expect(progressOf(wrapper)).toMatchObject({ 1: 0.25, 2: -0.75 });
    wrapper.unmount();
  });

  it('reaches descendants through useSurferSlide() too', async () => {
    const Deep = defineComponent({
      setup() {
        const slide = useSurferSlide();
        return () =>
          h('i', { class: 'deep', 'data-near': String(slide.value.isNear) }, slide.value.progress);
      },
    });
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1, spaceBetween: 0, initialSlide: 1 },
      slots: {
        default: () =>
          Array.from({ length: 4 }, (_, i) =>
            h(Item, { data: i, key: i }, { default: () => h(Deep) }),
          ),
      },
    });
    await flushPromises();
    expect(wrapper.findAll('.deep').map((d) => d.text())).toEqual(['1', '0', '-1', '-2']);
    expect(wrapper.findAll('.deep').map((d) => d.attributes('data-near'))).toEqual([
      'true',
      'true',
      'true',
      'false',
    ]);
    wrapper.unmount();
  });
});
