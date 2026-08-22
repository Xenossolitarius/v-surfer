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
    // A single stable computed reading the live `flags` prop: when <Surfer> re-renders
    // and passes fresh flags, the prop updates and every injecting consumer reacts.
    provide(
      SLIDE_KEY,
      computed(() => props.flags),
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
