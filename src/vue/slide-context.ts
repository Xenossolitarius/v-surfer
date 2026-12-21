import {
  computed,
  defineComponent,
  getCurrentInstance,
  h,
  inject,
  mergeProps,
  provide,
  type ComputedRef,
  type InjectionKey,
  type PropType,
} from 'vue';
import type { ItemFlags } from './get-items';
import type { ComputedSlide } from '../headless/types';

/** Injection key carrying the current slide's reactive flags down its subtree. */
export const SLIDE_KEY: InjectionKey<ComputedRef<ItemFlags>> = Symbol('surferSlide');

/** The per-slide root element, rendered by <Surfer> in place of a plain `<div>` when a
 * slide has content. It provides the slide's reactive flags so a descendant can resolve
 * its own slide via useSurferSlide(). Class / style / data-* fall through to its single
 * root div, so the emitted DOM (and SSR markup) is identical to the plain div it replaces
 * — a single root element means Vue adds no hydration fragment anchors. */
export const SlideRoot = defineComponent({
  name: 'SurferSlide',
  // Off, so the layout style below can reach the root element with its identity intact —
  // Vue's fall-through runs the whole prop set through mergeProps, which rebuilds the
  // style object on every render. The attrs are applied by hand instead (same result,
  // same emitted order), which is also why this component must keep a single root.
  inheritAttrs: false,
  props: {
    flags: { type: Object as PropType<ItemFlags>, required: true },
    // This slide in the live snapshot, by layout position and real index, for
    // useSurferSlide() (see setup). Passed in css mode on the client only. No `default`:
    // a declared default costs a resolve on every instance, passed or not.
    liveSlide: Function as PropType<
      (index: number, realIndex: number) => ComputedSlide<unknown> | undefined
    >,
    // Function ref forwarded to the root element so <Surfer> can collect it for
    // measurement (refs do not fall through with attrs, so it is passed explicitly).
    slideRef: { type: Function as PropType<(el: HTMLElement | null) => void>, default: undefined },
    // The slide element's tag (<Item tag="li"> forwarded by <Surfer>).
    tag: { type: String, default: 'div' },
    /**
     * The layout style <Surfer> measured for this slide (its size on the active axis, plus
     * the virtual window's offset). A declared prop rather than a fall-through attr on
     * purpose: Vue's patchStyle writes every key of the object it is handed and only skips
     * the call when the object's IDENTITY is unchanged, so an object rebuilt per render
     * costs one write per key per slide per commit. <Surfer> hands out a memoized object;
     * arriving as a prop is what preserves it.
     */
    layout: {
      type: Object as PropType<Record<string, string | number | undefined>>,
      default: undefined,
    },
  },
  setup(props, { slots }) {
    // The RAW attrs record, not the setup-context proxy: with inheritAttrs off this render
    // reads and copies them itself, and every read through the proxy is a trapped get. At
    // one slide per component that is a few thousand traps per server render.
    const instance = getCurrentInstance()!;
    // A single stable computed: fresh flags for every engine snapshot, so a consumer that
    // watches them whole sees each one. In css mode <Surfer> skips the render of a scroll that
    // changes only progress (see its drawnState), so the drawn `flags` prop can lag the live
    // snapshot in progress alone: progress comes from the live slide, the rest from the prop.
    // Not the prop's own progress: that getter would make <Surfer> render every scroll.
    provide(
      SLIDE_KEY,
      computed((): ItemFlags => {
        const f = props.flags;
        const live = props.liveSlide?.(f.index, f.realIndex);
        // Gone from the live snapshot (its render is on its way): the drawn flags stand.
        if (!live) return f;
        return {
          index: f.index,
          realIndex: f.realIndex,
          isActive: f.isActive,
          isPrev: f.isPrev,
          isNext: f.isNext,
          isVisible: f.isVisible,
          isFullyVisible: f.isFullyVisible,
          isNear: f.isNear,
          progress: live.progress,
          data: f.data,
        };
      }),
    );
    return () => {
      const attrs = instance.attrs;
      // The consumer's own style is the one case that has to be merged (mergeProps handles
      // the precedence: ours wins on a shared key), and that merge necessarily allocates.
      // With no consumer style — the common case — the memoized object passes straight
      // through, in one allocation. `style` stays the last key written either way, so the
      // emitted markup is unchanged.
      let rootProps: Record<string, unknown>;
      if (attrs.style === undefined) {
        rootProps = { ...attrs };
        rootProps.ref = props.slideRef;
        rootProps.style = props.layout;
      } else {
        rootProps = mergeProps(attrs, { ref: props.slideRef as never, style: props.layout });
      }
      return h(props.tag, rootProps, slots.default?.());
    };
  },
});

/** Inside a <Surfer> <Item> slot subtree, returns the current slide's reactive flags
 * (index, realIndex, isActive, isPrev, isNext, isVisible, isFullyVisible, data).
 * The Vue-native analog of Surfer's useSurferSlide(). Throws outside a slide. */
export function useSurferSlide(): ComputedRef<ItemFlags> {
  const slide = inject(SLIDE_KEY, null);
  if (!slide) {
    throw new Error('useSurferSlide() must be called inside a <Surfer> <Item> slot.');
  }
  return slide;
}
