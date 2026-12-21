import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h, defineComponent, ref, watch, type Ref } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';
import { useSurferSlide } from '../../src/vue/slide-context';
import type { ItemFlags } from '../../src/vue/get-items';
import { slideClassNames } from '../../src/headless/classes';

// In cssMode the browser moves the strip. A scroll feeds the engine (onWrapperScroll), and
// the snapshot it commits changes translate and per-slide progress on every event, but the
// render only draws what changes at a slide boundary: the slide classes, the active slide.
// The dom-shims make every element 800px wide, so with slidesPerView 2 a slide is 400px.

const COUNT = 6;

function mountCss(
  slot: (f: ItemFlags) => unknown,
  props: Record<string, unknown> = {},
): { wrapper: ReturnType<typeof mount>; host: () => ModuleHost; renders: () => number } {
  let host: ModuleHost | null = null;
  let renders = 0;
  const wrapper = mount(Surfer, {
    props: {
      cssMode: true,
      slidesPerView: 2,
      spaceBetween: 0,
      onReady: (h2: ModuleHost) => (host = h2),
      ...props,
    },
    slots: {
      // <Surfer> invokes its default slot once per render.
      default: () => {
        renders += 1;
        return Array.from({ length: COUNT }, (_, i) =>
          h(Item, { data: i, key: i }, { default: slot }),
        );
      },
    },
  });
  return { wrapper, host: () => host!, renders: () => renders };
}

async function scrollTo(wrapper: ReturnType<typeof mount>, left: number): Promise<void> {
  const el = wrapper.find('.v-surfer-wrapper').element as HTMLElement;
  Object.defineProperty(el, 'scrollLeft', { value: left, configurable: true, writable: true });
  el.dispatchEvent(new Event('scroll'));
  await flushPromises();
}

const domClasses = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findAll('.v-surfer-slide').map((s) => s.classes().join(' '));
const stateClasses = (host: ModuleHost) =>
  host.state.value.slides.map((s) => slideClassNames(s).join(' '));

describe('<Surfer> cssMode scroll render', () => {
  it('a scroll that changes no slide flag renders neither the surfer nor its slides', async () => {
    let slotRenders = 0;
    const { wrapper, renders } = mountCss((f) => {
      slotRenders += 1;
      return h('span', f.isActive ? 'on' : 'off');
    });
    await flushPromises();
    // Leaving the rest position brings slide 2 into view: that one renders.
    await scrollTo(wrapper, 20);
    const surfer = renders();
    const slots = slotRenders;
    for (const left of [40, 60, 80, 120, 160, 190]) await scrollTo(wrapper, left);
    expect(renders()).toBe(surfer);
    expect(slotRenders).toBe(slots);
    wrapper.unmount();
  });

  it('keeps every slide class exact through a scroll', async () => {
    const { wrapper, host } = mountCss((f) => h('span', f.realIndex));
    await flushPromises();
    for (const left of [0, 20, 200, 390, 400, 410, 790, 800, 1000, 1200, 600, 0]) {
      await scrollTo(wrapper, left);
      expect(domClasses(wrapper)).toEqual(stateClasses(host()));
    }
    wrapper.unmount();
  });

  it('keeps the active slide and the container classes exact through a scroll', async () => {
    const { wrapper, host } = mountCss((f) => h('span', { class: 'probe' }, String(f.isActive)));
    await flushPromises();
    for (const left of [100, 300, 500, 900, 1200, 0]) {
      await scrollTo(wrapper, left);
      const active = host().state.value.activeIndex;
      expect(wrapper.findAll('.probe').map((p) => p.text() === 'true')).toEqual(
        Array.from({ length: COUNT }, (_, i) => i === active),
      );
      expect(wrapper.classes()).toContain('v-surfer-css-mode');
    }
    wrapper.unmount();
  });

  it('a slot that reads progress follows every scroll', async () => {
    const { wrapper, host } = mountCss((f) => h('span', { class: 'probe' }, f.progress));
    await flushPromises();
    for (const left of [20, 40, 60, 100, 380, 820]) {
      await scrollTo(wrapper, left);
      expect(wrapper.findAll('.probe').map((p) => Number(p.text()))).toEqual(
        host().state.value.slides.map((s) => s.progress),
      );
    }
    wrapper.unmount();
  });

  it('a slot that starts reading progress mid-scroll is handed the current value', async () => {
    const show: Ref<boolean> = ref(false);
    const { wrapper, host } = mountCss((f) =>
      h('span', { class: 'probe' }, show.value ? String(f.progress) : '-'),
    );
    await flushPromises();
    for (const left of [20, 40, 60, 80]) await scrollTo(wrapper, left);
    show.value = true;
    await flushPromises();
    expect(wrapper.findAll('.probe').map((p) => Number(p.text()))).toEqual(
      host().state.value.slides.map((s) => s.progress),
    );
    await scrollTo(wrapper, 120);
    expect(wrapper.findAll('.probe').map((p) => Number(p.text()))).toEqual(
      host().state.value.slides.map((s) => s.progress),
    );
    wrapper.unmount();
  });

  it('useSurferSlide() consumers follow every scroll, watched whole or read', async () => {
    const seen: number[][] = Array.from({ length: COUNT }, () => []);
    const Deep = defineComponent({
      setup() {
        const slide = useSurferSlide();
        watch(slide, (f) => seen[f.realIndex]!.push(f.progress));
        return () => h('i', { class: 'deep' }, String(slide.value.isActive));
      },
    });
    const Watcher = defineComponent({
      setup() {
        const slide = useSurferSlide();
        watch(slide, (f) => seen[f.realIndex]!.push(f.progress));
        return () => h('i');
      },
    });
    const { wrapper, host, renders } = mountCss((f) => (f.realIndex === 0 ? h(Watcher) : h(Deep)));
    await flushPromises();
    await scrollTo(wrapper, 10);
    const surfer = renders();
    // Every scroll hands every consumer fresh flags, as before, without a render.
    for (const left of [20, 40, 60, 80]) {
      const fired = seen.map((s) => s.length);
      await scrollTo(wrapper, left);
      for (let i = 0; i < COUNT; i += 1) {
        expect(seen[i]!.length).toBeGreaterThan(fired[i]!);
        expect(seen[i]!.at(-1)).toBe(host().state.value.slides[i]!.progress);
      }
    }
    expect(renders()).toBe(surfer);
    wrapper.unmount();
  });

  it('a component handed the slot flags whole, watching them, follows every scroll', async () => {
    // The callback reads progress, the component's render does not: only the callback can
    // tell that the flags matter, and only if every scroll still hands it new ones.
    const seen: number[][] = Array.from({ length: COUNT }, () => []);
    const ByProp = defineComponent({
      props: { flags: { type: Object as () => ItemFlags, required: true } },
      setup(props) {
        watch(
          () => props.flags,
          (f) => seen[f.realIndex]!.push(f.progress),
        );
        return () => h('i');
      },
    });
    const { wrapper, host } = mountCss((f) => h(ByProp, { flags: f }));
    await flushPromises();
    await scrollTo(wrapper, 10);
    const classes = stateClasses(host());
    for (const left of [20, 40, 60, 80]) {
      await scrollTo(wrapper, left);
      // No slide flag changes on the way: only the scroll position does.
      expect(stateClasses(host())).toEqual(classes);
      for (let i = 0; i < COUNT; i += 1) {
        expect(seen[i]!.at(-1)).toBe(host().state.value.slides[i]!.progress);
      }
    }
    wrapper.unmount();
  });

  it('re-renders on a layout change that a scroll does not make', async () => {
    const { wrapper, host, renders } = mountCss((f) => h('span', f.realIndex));
    await flushPromises();
    await scrollTo(wrapper, 20);
    const before = renders();
    await wrapper.setProps({ spaceBetween: 10 });
    await flushPromises();
    expect(renders()).toBeGreaterThan(before);
    const style = wrapper.find('.v-surfer-wrapper').attributes('style') ?? '';
    expect(style).toContain('column-gap: 10px');
    expect(domClasses(wrapper)).toEqual(stateClasses(host()));
    wrapper.unmount();
  });
});
