import { computed, defineComponent, onBeforeUnmount, toRaw, watch, type PropType } from 'vue';
import { defineSurferModule, injectHost, type ModuleHost } from '../module-host';

export interface ThumbsConfig {
  /** The thumbs surfer's host (`useSurferHost`, or the one `onReady` hands you). */
  surfer?: ModuleHost | null;
  /** Class on the thumbs that match the main surfer's active slide(s). */
  slideThumbActiveClass?: string;
  /** Class on the thumbs surfer's container. */
  thumbsContainerClass?: string;
  /** When the main surfer shows several slides at once, mark a thumb for each of them. */
  multipleActiveThumbs?: boolean;
  /**
   * Scroll the thumbs this many slides past the active thumb, in the direction of travel,
   * so the next few thumbs stay in view. Ignored when the thumbs surfer loops.
   */
  autoScrollOffset?: number;
}

/** Config-only module: contributes typed host.config.thumbs; the component does the linking. */
export const ThumbsModule = defineSurferModule<ThumbsConfig>()('thumbs');

let uid = 0;

/**
 * Turns another surfer into this one's thumbnail strip (frozen Thumbs module). Placed in the
 * MAIN surfer, pointing at the thumbs surfer:
 *
 * - a click on a thumb moves the main surfer to that slide;
 * - the thumbs matching the main surfer's active slide(s) get `slideThumbActiveClass`;
 * - when the active thumb is out of view, the thumbs surfer scrolls to it.
 *
 * Thumbs are matched to main slides by real index, so either surfer may loop.
 */
const SurferThumbs = defineComponent({
  name: 'SurferThumbs',
  props: {
    surfer: { type: Object as PropType<ModuleHost | null>, default: undefined },
    slideThumbActiveClass: { type: String, default: 'v-surfer-slide-thumb-active' },
    thumbsContainerClass: { type: String, default: 'v-surfer-thumbs' },
    multipleActiveThumbs: { type: Boolean, default: true },
    autoScrollOffset: { type: Number, default: 0 },
  },
  setup(props) {
    const main = injectHost();
    const cfg = main.config.thumbs as ThumbsConfig | undefined;
    // The key this instance's classes live under on the thumbs host (see moduleClasses).
    const owner = `thumbs:${(uid += 1)}`;

    // Unwrapped: a host kept in a deep ref() (or read back through the reactive config)
    // arrives as a reactive proxy, which would auto-unwrap its refs — `state.value` breaks.
    const thumbsHost = computed(() => toRaw(cfg?.surfer ?? props.surfer ?? null));
    const activeClass = () => cfg?.slideThumbActiveClass ?? props.slideThumbActiveClass;
    const containerClass = () => cfg?.thumbsContainerClass ?? props.thumbsContainerClass;

    // The main surfer's active slides, by real index. Reads its state, so it follows a
    // breakpoint that changes slidesPerView as well as every move.
    const activeReal = computed<number[]>(() => {
      const s = main.state.value;
      const count = s.slides.length;
      if (count === 0) return [];
      const params = main.params;
      const multiple = cfg?.multipleActiveThumbs ?? props.multipleActiveThumbs;
      const perView = params.slidesPerView;
      const n =
        multiple && typeof perView === 'number' && perView > 1 && !params.centeredSlides
          ? Math.floor(perView)
          : 1;
      const out: number[] = [];
      for (let i = 0; i < n; i += 1) {
        const ri = s.realIndex + i;
        if (s.layout.loop) out.push(ri % count);
        else if (ri < count) out.push(ri);
      }
      return out;
    });

    const mark = (thumbs: ModuleHost): void => {
      const cls = activeClass();
      const slides = new Map<number, string>();
      for (const ri of activeReal.value) slides.set(ri, cls);
      thumbs.moduleClasses.value = {
        ...thumbs.moduleClasses.value,
        [owner]: {
          container: [containerClass()],
          slides,
        },
      };
    };
    const unmark = (thumbs: ModuleHost): void => {
      const { [owner]: _mine, ...rest } = thumbs.moduleClasses.value;
      thumbs.moduleClasses.value = rest;
    };

    // Bring the active thumb (plus autoScrollOffset in the direction of travel) into view.
    const scrollThumbs = (thumbs: ModuleHost, direction: 'next' | 'prev', initial: boolean) => {
      const ts = thumbs.state.value;
      const count = ts.slides.length;
      if (count === 0) return;
      let target = main.realIndex.value;
      if (!ts.layout.loop) {
        const offset = cfg?.autoScrollOffset ?? props.autoScrollOffset;
        target = Math.min(
          count - 1,
          Math.max(0, target + (direction === 'next' ? offset : -offset)),
        );
      } else {
        target %= count;
      }
      const thumb = ts.slides.find((s) => s.realIndex === target);
      if (!thumb || thumb.isVisible) return;
      const opts = initial ? { speed: 0 } : undefined;
      if (ts.layout.loop) thumbs.slideToLoop(target, opts);
      else thumbs.goTo(thumb.index, opts);
    };

    // A click on a thumb drives the main surfer. A native click (not the `tap` event) so a
    // focused <button> inside a thumb works from the keyboard too; the click a browser fires
    // at the end of a drag is ignored, like the surfer's own preventClicks.
    const onThumbClick = (e: MouseEvent): void => {
      const thumbs = thumbsHost.value;
      if (!thumbs || !thumbs.state.value.allowClick) return;
      const slideEl = (e.target as Element | null)?.closest?.('.v-surfer-slide');
      const pos = slideEl ? thumbs.slideEls.value.indexOf(slideEl as HTMLElement) : -1;
      const ri = thumbs.state.value.slides[pos]?.realIndex;
      if (ri === undefined || activeReal.value.includes(ri)) return;
      if (ri >= main.count.value) return; // more thumbs than slides: nothing to go to
      if (main.state.value.layout.loop) main.slideToLoop(ri);
      else main.goTo(ri);
    };

    let clickEl: HTMLElement | null = null;
    const listen = (el: HTMLElement | null): void => {
      clickEl?.removeEventListener('click', onThumbClick);
      clickEl = el;
      clickEl?.addEventListener('click', onThumbClick);
    };

    watch(
      thumbsHost,
      (thumbs, previous) => {
        if (previous) unmark(previous);
        if (!thumbs) {
          listen(null);
          return;
        }
        mark(thumbs);
        scrollThumbs(thumbs, 'next', true);
      },
      { immediate: true },
    );
    // The thumbs surfer's container arrives when it mounts (or with a host handed in later).
    watch(() => thumbsHost.value?.containerEl.value ?? null, listen, { immediate: true });
    // Re-mark when the active set or the class names change; scroll only on a real move.
    watch([activeReal, activeClass, containerClass], () => {
      if (thumbsHost.value) mark(thumbsHost.value);
    });
    watch(
      () => main.realIndex.value,
      (ri, previous) => {
        const thumbs = thumbsHost.value;
        if (thumbs) scrollThumbs(thumbs, ri >= previous ? 'next' : 'prev', false);
      },
    );

    onBeforeUnmount(() => {
      listen(null);
      if (thumbsHost.value) unmark(thumbsHost.value);
    });

    return () => null;
  },
});

export default SurferThumbs;
