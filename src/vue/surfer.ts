import {
  h,
  mergeProps,
  watch,
  watchEffect,
  computed,
  defineComponent,
  onMounted,
  onUpdated,
  onBeforeUnmount,
  nextTick,
  provide,
  inject,
  ssrContextKey,
  shallowRef,
  isVNode,
  camelize,
  type PropType,
  type Ref,
  type VNode,
  type VNodeArrayChildren,
} from 'vue';
import { buildHost, tapHostBus, HOST_KEY, type ModuleHost, type ModuleDef } from './module-host';
import { getItems, type HarvestedItem, type HarvestResult, type ItemFlags } from './get-items';
import { SLIDE_DATA, SlideRoot, type SlideRootData } from './slide-context';
import { renderTransform, rtlTranslate, type Direction } from '../headless/direction';
import { readLiveTranslate } from './live-translate';
import { slideClassNames, surferContainerClassNames } from '../headless/classes';
import { autoHeightTargetIndices } from '../headless/auto-height';
import { nearWindow, isNearIndex, type NearWindow } from '../headless/near';
import { CORE_EVENT_NAMES } from './core-events';
import { usePrefersReducedMotion } from './use-prefers-reduced-motion';
import { subscribeWindowResize } from './window-resize';
import { cssModeDrawsAlike } from './scroll-render';
import type {
  EngineParamsInput,
  LoopInput,
  FreeModeInput,
  VirtualInput,
  CenteredInput,
  GroupInput,
  TouchInput,
} from '../headless/types';

/** DOM-glue group sugar (not engine params) — the object form of the `noSwiping` family. */
export interface NoSwipingInput {
  enabled?: boolean;
  class?: string;
  selector?: string;
}
/** DOM-glue group sugar (not engine params) — the object form of the `preventClicks` family. */
export interface PreventClicksInput {
  enabled?: boolean;
  propagation?: boolean;
}
/**
 * DOM-glue group sugar (not engine params) — the object form of `preventHover`. Each half
 * is one of the two ways a strip moves under a stationary cursor; unset means on.
 */
export interface PreventHoverInput {
  /** While a gesture is actually dragging the strip. */
  dragging?: boolean;
  /** While a transition is in flight — autoplay, nav, `goTo`. */
  animating?: boolean;
}

const CORE_EVENT_SET: ReadonlySet<string> = new Set(CORE_EVENT_NAMES);

/** A slide's own attributes, the same on both slide paths. */
type SlideElementProps = {
  key: number;
  class: string[];
  'data-v-surfer-slide-index': number | undefined;
  ref: ((el: unknown) => void) | undefined;
  style: Record<string, string | number | undefined> | undefined;
};

/**
 * A slide as a plain element: what SlideRoot's root renders, with no component around it.
 * Leftover <Item> attrs are merged UNDER the slide props (mergeProps keeps both class lists /
 * style objects, later plain keys win), so the engine's classes, layout style, and
 * measurement ref always survive a consumer collision.
 */
function plainSlide(
  tag: string,
  attrs: Record<string, unknown> | undefined,
  slideProps: SlideElementProps,
  children?: VNodeArrayChildren,
): VNode {
  if (!attrs) return h(tag, slideProps, children);
  // mergeProps normalizes `style` into a fresh object; when the consumer
  // brought none, put the memoized one back so its identity survives.
  const merged = mergeProps(attrs, slideProps);
  if (attrs.style === undefined) merged.style = slideProps.style;
  return h(tag, merged, children);
}

// SlideRoot's own props. An <Item> attr by one of these names is taken as that prop and never
// reaches SlideRoot's element (Vue matches attr names to props camelized).
const SLIDE_ROOT_PROPS: ReadonlySet<string> = new Set(Object.keys(SlideRoot.props));

/** Whether any of these <Item> attrs would be taken as a SlideRoot prop. */
function shadowsSlideRootProp(attrs: Record<string, unknown>): boolean {
  for (const key in attrs) if (SLIDE_ROOT_PROPS.has(camelize(key))) return true;
  return false;
}

/**
 * Whether slot content holds a component (or Teleport, Suspense, KeepAlive): the only content
 * that can read useSurferSlide(), since only a component inside SlideRoot injects from it.
 * Elements, text, comments and fragments cannot.
 */
function holdsComponent(content: unknown): boolean {
  if (Array.isArray(content)) {
    for (const child of content) if (holdsComponent(child)) return true;
    return false;
  }
  if (!isVNode(content)) return false;
  const type = content.type;
  if (typeof type === 'object' || typeof type === 'function') return true;
  return holdsComponent(content.children);
}

// What an absent named slot contributes. Only ever spread or measured, never handed to Vue.
const NO_VNODES: VNode[] = [];

/** The wrapper's children: the slides themselves when neither named slot has content. */
function wrapperChildren(start: VNode[], slides: VNode[], end: VNode[]): VNodeArrayChildren {
  return start.length === 0 && end.length === 0 ? slides : [...start, ...slides, ...end];
}

/** One on() per core event name: for a :host that useSurferHost did not build. */
function onEachCoreEvent(
  host: ModuleHost,
  forward: (name: string, payload?: unknown) => void,
): () => void {
  const offs = CORE_EVENT_NAMES.map((name) => host.on(name, (payload) => forward(name, payload)));
  return () => offs.forEach((off) => off());
}

// oxlint-disable-next-line typescript/no-explicit-any -- module list is heterogeneous; consumers get typing via useSurferHost when they build the host themselves.
type AnyModuleList = readonly ModuleDef<string, any, any, any>[];

// Every flat engine param Surfer forwards to the host, in one place. They are
// declared as props so Vue consumes them (an undeclared prop would fall through
// onto the container as a DOM attribute) and setup() forwards each to the engine
// via a reactive getter. `default: undefined` keeps an unset prop out of the param
// payload (useSurferHost omits undefined), so the engine's own defaults apply —
// the same convention the original twelve props used. `breakpoints` is intentionally
// excluded: it is not a pure pass-through (the engine needs runtime dimension feeding
// via setBreakpointDimensions, which the kit does not wire), so exposing it as a prop
// would be a non-functional surface. ENGINE_KEYS below is derived from these keys.
const ENGINE_PROPS = {
  slidesPerView: { type: [Number, String] as PropType<number | 'auto'>, default: undefined },
  direction: { type: String as PropType<'horizontal' | 'vertical'>, default: undefined },
  rtl: { type: Boolean, default: undefined },
  loop: { type: [Boolean, Object] as PropType<boolean | LoopInput>, default: undefined },
  rewind: { type: Boolean, default: undefined },
  loopAdditionalSlides: { type: Number, default: undefined },
  virtual: { type: [Boolean, Object] as PropType<boolean | VirtualInput>, default: undefined },
  addSlidesBefore: { type: Number, default: undefined },
  addSlidesAfter: { type: Number, default: undefined },
  virtualAutoSlidesPerView: { type: Number, default: undefined },
  spaceBetween: { type: Number, default: undefined },
  speed: { type: Number, default: undefined },
  easing: { type: String, default: undefined },
  initialSlide: { type: Number, default: undefined },
  slidesPerGroup: { type: Number, default: undefined },
  slidesPerGroupSkip: { type: Number, default: undefined },
  slidesPerGroupAuto: { type: Boolean, default: undefined },
  centeredSlides: { type: Boolean, default: undefined },
  centerInsufficientSlides: { type: Boolean, default: undefined },
  centeredSlidesBounds: { type: Boolean, default: undefined },
  loopPreventsSliding: { type: Boolean, default: undefined },
  roundLengths: { type: Boolean, default: undefined },
  autoHeight: { type: Boolean, default: undefined },
  freeMode: { type: [Boolean, Object] as PropType<boolean | FreeModeInput>, default: undefined },
  freeModeMomentum: { type: Boolean, default: undefined },
  freeModeMomentumRatio: { type: Number, default: undefined },
  freeModeMomentumVelocityRatio: { type: Number, default: undefined },
  freeModeMomentumBounce: { type: Boolean, default: undefined },
  freeModeMomentumBounceRatio: { type: Number, default: undefined },
  freeModeSticky: { type: Boolean, default: undefined },
  freeModeMinimumVelocity: { type: Number, default: undefined },
  normalizeSlideIndex: { type: Boolean, default: undefined },
  allowTouchMove: { type: Boolean, default: undefined },
  allowSlideNext: { type: Boolean, default: undefined },
  allowSlidePrev: { type: Boolean, default: undefined },
  simulateTouch: { type: Boolean, default: undefined },
  touchRatio: { type: Number, default: undefined },
  touchAngle: { type: Number, default: undefined },
  touchReleaseOnEdges: { type: Boolean, default: undefined },
  threshold: { type: Number, default: undefined },
  resistance: { type: Boolean, default: undefined },
  resistanceRatio: { type: Number, default: undefined },
  followFinger: { type: Boolean, default: undefined },
  shortSwipes: { type: Boolean, default: undefined },
  longSwipes: { type: Boolean, default: undefined },
  longSwipesMs: { type: Number, default: undefined },
  longSwipesRatio: { type: Number, default: undefined },
  oneWayMovement: { type: Boolean, default: undefined },
  cssMode: { type: Boolean, default: undefined },
};

// Derived from the single ENGINE_PROPS source so a newly-added param prop is
// forwarded automatically — no second list to keep in sync.
const ENGINE_KEYS = Object.keys(ENGINE_PROPS) as (keyof EngineParamsInput)[];
// Every param prop Surfer forwards to the host, in payload order: the flat ENGINE_PROPS,
// then `breakpoints` (an object param, no flat ENGINE_PROPS entry) and the group-only keys
// centered/group/touch (the engine's normalizeParams flattens them).
const PARAM_KEYS: readonly string[] = [...ENGINE_KEYS, 'breakpoints', 'centered', 'group', 'touch'];

const Surfer = defineComponent({
  name: 'Surfer',
  emits: [...CORE_EVENT_NAMES],
  props: {
    host: { type: Object as PropType<ModuleHost>, default: undefined },
    modules: { type: Array as PropType<AnyModuleList>, default: undefined },
    config: { type: Object as PropType<Record<string, object>>, default: undefined },
    tag: { type: String, default: 'div' },
    wrapperTag: { type: String, default: 'div' },
    // Extra class(es) merged onto the wrapper element next to v-surfer-wrapper
    // (a class on <Surfer> itself lands on the container via attr fallthrough,
    // so the wrapper needs its own hook). Any Vue class value: string/array/object.
    wrapperClass: {
      type: [String, Array, Object] as PropType<string | unknown[] | Record<string, boolean>>,
      default: undefined,
    },
    onReady: { type: Function, default: undefined },
    grabCursor: { type: Boolean, default: false },
    /** How many slides past the visible ones the `isNear` slot flag reaches, on each side. */
    nearRange: { type: Number, default: 1 },
    /** A tap on a slide other than the active one moves there (frozen `slideToClickedSlide`). */
    slideToClickedSlide: { type: Boolean, default: false },
    // When true (default), snap transitions and stop autoplay while the OS
    // signals prefers-reduced-motion. Toggles the v-surfer-reduced-motion class
    // and a speed:0 engine param override. A behavior prop, not an engine param.
    reducedMotion: { type: Boolean, default: true },
    // DOM-glue, not an engine param: the engine is DOM-free and never sees e.target /
    // document.activeElement. A CSS selector for controls a gesture must not hijack —
    // dragging on a focused match drives the control instead of swiping. Mirrors the
    // frozen core `focusableElements` default.
    focusableElements: {
      type: String,
      default: 'input, select, option, textarea, button, video, label',
    },
    // DOM-glue group sugar. Accept either the flat boolean (back-compat) or an object
    // ({ enabled, class, selector } / { enabled, propagation }); the object is resolved at
    // event time and an explicit flat sibling prop (noSwipingClass etc.) still wins.
    noSwiping: { type: [Boolean, Object] as PropType<boolean | NoSwipingInput>, default: true },
    noSwipingClass: { type: String, default: 'v-surfer-no-swiping' },
    noSwipingSelector: { type: String, default: '' },
    preventClicks: {
      type: [Boolean, Object] as PropType<boolean | PreventClicksInput>,
      default: true,
    },
    preventClicksPropagation: { type: Boolean, default: true },
    // Kill pointer input on the slides while the strip is moving, so an app's own
    // `:hover` styles and mouseenter handlers cannot fire under a cursor the slides are
    // sliding past. Opt-in: a hover that follows the finger is sometimes wanted.
    preventHover: {
      type: [Boolean, Object] as PropType<boolean | PreventHoverInput>,
      default: false,
    },
    breakpoints: {
      type: Object as PropType<EngineParamsInput['breakpoints']>,
      default: undefined,
    },
    // 'window' (the default, frozen parity) matches breakpoint keys against the
    // viewport; 'container' matches against the surfer container's width.
    breakpointsBase: { type: String as PropType<'window' | 'container'>, default: 'window' },
    height: { type: Number as PropType<number | null>, default: null },
    width: { type: Number as PropType<number | null>, default: null },
    resizeObserver: { type: Boolean, default: true },
    touchMoveStopPropagation: { type: Boolean, default: false },
    touchStartPreventDefault: { type: Boolean, default: true },
    touchStartForcePreventDefault: { type: Boolean, default: false },
    // Engine-param group sugar with no flat ENGINE_PROPS entry of their own (their flat
    // fields are centeredSlides / slidesPerGroup* / allowTouchMove etc.). Forwarded to the
    // host as objects; the engine flattens them via normalizeParams (flat sibling wins).
    centered: {
      type: [Boolean, Object] as PropType<boolean | CenteredInput>,
      default: undefined,
    },
    group: { type: Object as PropType<GroupInput>, default: undefined },
    touch: { type: Object as PropType<TouchInput>, default: undefined },
    ...ENGINE_PROPS,
  },
  setup(props, ctx) {
    const { slots } = ctx;
    const emit = ctx.emit as (event: string, ...args: unknown[]) => void;
    // The host reads the param props through this one function, inside its params watcher,
    // so it reconfigures the engine itself when a param prop changes — no engine.setParams
    // wiring lives here. Unset (undefined) props are left out so engine defaults apply.
    const resolveProps = (): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const k of PARAM_KEYS) {
        const v = (props as Record<string, unknown>)[k];
        if (v !== undefined) out[k] = v;
      }
      return out;
    };

    // A host of our own keeps its bus tap here, not in tapHostBus's registry (see buildHost).
    const own =
      props.host == null ? buildHost(resolveProps, props.modules, props.config) : undefined;
    const host: ModuleHost = own ? own.host : (props.host as ModuleHost);
    provide(HOST_KEY, host);
    const {
      engine,
      state,
      containerEl,
      wrapperEl,
      slideEls,
      virtualTranslate,
      transitionOwner,
      effectClasses,
      effectOverflow,
      coreEmit,
      enabled,
    } = host;

    // Prefers-reduced-motion: resolved state = the reducedMotion prop AND the OS
    // media query. Mirrored onto the host (read-only for consumers + modules), and
    // driving a reactive `speed: 0` param override so the engine itself snaps every
    // transition (never entering `animating`); the v-surfer-reduced-motion class
    // (added in render) is the CSS safety net for explicit per-call speeds.
    const prefersReducedMotion = usePrefersReducedMotion();
    const reducedMotionActive = computed(() => props.reducedMotion && prefersReducedMotion.value);
    const applyReducedMotion = (active: boolean): void => {
      const overrides = { ...host.paramOverrides.value };
      if (active) overrides.speed = 0;
      else delete overrides.speed;
      host.paramOverrides.value = overrides;
    };
    if (inject(ssrContextKey, null)) {
      // Server render: what the two watchers below do on their first run, which is all they
      // ever do there (Vue stops a watcher that runs during SSR setup right after that run).
      // Vue's watcher closures are allocated in the old generation and hold this component,
      // so each such watcher would keep this <Surfer> alive through every young-generation GC
      // until a full one, long after the render that made it.
      host.reducedMotion.value = reducedMotionActive.value;
      applyReducedMotion(reducedMotionActive.value);
    } else {
      watchEffect(() => {
        host.reducedMotion.value = reducedMotionActive.value;
      });
      watch(reducedMotionActive, applyReducedMotion, { immediate: true });
    }

    // Motion state, as two container classes. `dragging` is a gesture that has actually
    // moved the strip — NOT the whole pointerdown window: allowClick stays true for a press
    // that never moved, and a tap must keep its slide hit-testable or a control inside it
    // would never see the click (hit-testing happens at mousedown/up, before click fires).
    // `animating` is any transition in flight: autoplay, nav, goTo. Emitted unconditionally
    // as styling hooks — at rest both are false, so SSR output is unchanged.
    const dragging = computed(() => state.value.touching && !state.value.allowClick);
    const animatingNow = computed(() => state.value.animating);
    // preventHover culls pointer input on the slides for the length of that motion (see
    // core.css). Resolved here rather than in CSS so the two halves stay independent
    // without a combinatorial pile of selectors.
    const noHoverActive = computed(() => {
      const p = props.preventHover;
      if (!p) return false;
      const wantDrag = p === true || p.dragging !== false;
      const wantAnimating = p === true || p.animating !== false;
      return (wantDrag && dragging.value) || (wantAnimating && animatingNow.value);
    });

    // Forward only CORE events from the host bus to Vue emit (engine events + DOM touch/resize
    // both land on the bus). Module events are NOT forwarded here — component separation.
    // One tap for all 47 names, in the bus slot the per-name subscriptions took, so the
    // emit order is unchanged. A host built some other way gets one on() per name.
    const forward = (name: string, payload?: unknown): void => {
      if (!CORE_EVENT_SET.has(name)) return;
      if (payload === undefined) emit(name);
      else emit(name, payload);
    };
    const offForwarders =
      (own ? own.tap(forward) : tapHostBus(host, forward)) ?? onEachCoreEvent(host, forward);

    // Harvested <Item> templates. A PLAIN holder (not a ref): it is written from
    // inside the render fn — where the slot IS invoked, so Vue tracks the slot's
    // reactive deps (e.g. a v-for list) and produces fresh vnodes — without the
    // during-render engine mutation that would loop. The engine push happens from
    // onUpdated/onMounted instead (mirrors frozen src/vue/surfer.ts's slidesRef +
    // onUpdated->updateSurfer). Invoking the slot in a watchEffect (outside render)
    // is what Vue warns against, so we do not.
    const harvested: { value: HarvestedItem[] } = { value: [] };

    // Whether an <Item> slot has read a slide's `progress`: until one has, the flags it is
    // handed carry progress as a getter that reports the first read. A plain flag for the
    // getter to test, since reading a ref there would make every reader depend on it, and a
    // ref for drawnState to follow.
    let progressRead = false;
    const progressReadSignal = shallowRef(false);
    const markProgressRead = (): void => {
      if (progressRead) return;
      progressRead = true;
      progressReadSignal.value = true;
    };
    const reportProgressRead = (flags: ItemFlags): void => {
      const progress = flags.progress;
      Object.defineProperty(flags, 'progress', {
        get() {
          markProgressRead();
          return progress;
        },
        enumerable: true,
        configurable: true,
      });
    };

    // The snapshot the render draws. In css mode the browser moves the strip, and a scroll
    // commits a snapshot on every event, but between slide boundaries nothing the render draws
    // changes (see cssModeDrawsAlike): the render keeps the snapshot it drew, and neither
    // <Surfer> nor its slides render again. Except:
    // - once a slot has read `progress`, every scroll renders, as outside css mode. The slot
    //   may hand its flags whole to a component that watches them.
    // - a param change renders: the render reads engine.params too, and every params change
    //   makes a new object.
    // useSurferSlide() follows every snapshot on its own (see liveSlideAt).
    // On the server nothing scrolls: the render draws the live snapshot, with no computed.
    let drawnParams = engine.params;
    const drawnState: Readonly<Ref<typeof state.value>> =
      typeof document === 'undefined'
        ? state
        : computed((prev) => {
            const next = state.value;
            const withProgress = progressReadSignal.value;
            const params = engine.params;
            if (
              prev !== undefined &&
              params === drawnParams &&
              cssModeDrawsAlike(prev, next, withProgress)
            ) {
              return prev;
            }
            drawnParams = params;
            return next;
          });
    // A slide's state in the live snapshot, for its useSurferSlide() consumers: they follow
    // every snapshot, with or without a render (see SlideRoot). By the layout position it was
    // drawn at, unless a reorder has moved it since and the render is still on its way.
    const liveSlideAt = (index: number, realIndex: number) => {
      const slides = state.value.slides;
      const at = slides[index];
      return at?.realIndex === realIndex ? at : slides.find((c) => c.realIndex === realIndex);
    };

    // Push the harvested slide data into the engine, but only when it actually
    // changed (by length + per-item identity) — an unconditional push would loop:
    // setSlides commits -> re-render -> onUpdated -> push -> ...
    let lastData: unknown[] = [];
    const pushSlides = (): void => {
      const items = harvested.value;
      // The unchanged set is the usual case (every re-render ends here): settle it without
      // building the data array.
      if (items.length === lastData.length) {
        let same = true;
        for (let i = 0; i < items.length; i += 1) {
          if (items[i]!.data !== lastData[i]) {
            same = false;
            break;
          }
        }
        if (same) return;
      }
      const data = items.map((it) => it.data);
      lastData = data;
      engine.setSlides(data.map((d) => ({ data: d })));
    };

    // SSR + first-paint seed: harvest the slot once here so the server render (and
    // the client's pre-measurement render) has slides. setup runs on both server and
    // client → hydration-stable. Dynamic updates still flow through the render-time
    // harvest + onUpdated. NOTE: invoking the slot in setup logs Vue's "Slot invoked
    // outside of the render function" dev warning for this one read — accepted as the
    // cost of SSR seeding (the frozen Vue Surfer does the same in getChildren).
    // On the server the render takes this harvest over (see there), so the slot runs once.
    let seed: HarvestResult | undefined = getItems(slots.default?.() ?? []);
    harvested.value = seed.items;
    pushSlides();

    let observer: ResizeObserver | undefined;
    let activePointerId: number | null = null;
    let boundDoc: Document | undefined;
    let firstMoveEmitted = false;
    let lastTapTime = 0;
    let lastTapTarget: EventTarget | null = null;
    let pointerDownTarget: EventTarget | null = null;

    // breakpointsBase: 'window' (the default, frozen parity via matchMedia min-width)
    // matches breakpoint keys against the viewport width; 'container' matches against
    // the surfer container's width. Geometry always uses the container.
    const breakpointDims = (el: HTMLElement): { width: number; height: number } =>
      props.breakpointsBase === 'window' && typeof window !== 'undefined'
        ? { width: window.innerWidth, height: window.innerHeight }
        : { width: el.clientWidth, height: el.clientHeight };

    // The container's size along the slide axis: its content box, which is the wrapper's
    // room (frozen updateSize subtracts the padding too) and what the ResizeObserver
    // watches. clientWidth/Height alone include the padding.
    const axisSize = (el: HTMLElement): number => {
      if (state.value.layout.direction === 'vertical') {
        if (props.height != null) return props.height;
        const { paddingTop, paddingBottom } = getComputedStyle(el);
        return el.clientHeight - (parseFloat(paddingTop) || 0) - (parseFloat(paddingBottom) || 0);
      }
      if (props.width != null) return props.width;
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      return el.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0);
    };

    // cssMode: the wrapper's scroll offset and the engine's translate are one position in two
    // conventions. The engine's own translate (what a scroll target carries) is <= 0 going
    // forward in every direction, while a scroll offset grows going forward, except a
    // horizontal RTL scroll, which runs from 0 into negatives. `state.translate` is mirrored
    // for horizontal RTL (the frozen convention), so from IT the offset is -translate everywhere.
    const rtlScroll = (): boolean =>
      engine.state.layout.rtl && engine.state.layout.direction !== 'vertical';
    const scrollOffsetOf = (engineTranslate: number): number =>
      rtlScroll() ? engineTranslate : -engineTranslate;
    const engineTranslateOf = (scrollOffset: number): number =>
      rtlScroll() ? scrollOffset : -scrollOffset;

    // cssMode: the wrapper's scroll position IS the slider's position. After a measure the
    // engine has re-snapped the strip onto its slide in the new grid, but the browser left
    // the scroll where the old layout had it (or moved it: re-snapped, clamped). Put it
    // where the engine has the strip, once the slides carry their new sizes: a scroll
    // written against the old widths would itself be snapped onto the wrong stop.
    const seatScroll = (): void => {
      const el = wrapperEl.value;
      const s = engine.state;
      if (!el || !s.layout.cssMode) return;
      const side = s.layout.direction === 'vertical' ? 'scrollTop' : 'scrollLeft';
      const pos = -s.translate; // see scrollOffsetOf: state.translate is already mirrored
      if (Math.abs(el[side] - pos) >= 1) el[side] = pos;
    };

    // The slides slideEls holds the elements of, in the same order: every slide, or under
    // virtual the rendered window only. Set with slideEls, from the render that made them.
    let slideElsSlides: readonly { index: number; realIndex: number; size: number }[] = [];

    const measure = (): void => {
      const el = containerEl.value;
      if (!el) return;
      const vertical = state.value.layout.direction === 'vertical';
      const size = axisSize(el);
      if (size <= 0) return;
      if (props.breakpoints) {
        engine.setBreakpointDimensions(breakpointDims(el));
      }
      if (props.slidesPerView === 'auto') {
        // setGeometry expects sizes keyed by REAL slide index: place each measured size at
        // the realIndex of the slide its element was rendered for. Under virtual the slides
        // outside the window have no element and get no size: the engine fills them in.
        const count = engine.state.slides.length;
        const sizes: (number | undefined)[] = engine.params.virtual
          ? Array.from<number | undefined>({ length: count })
          : Array.from<number>({ length: count }).fill(0);
        // An element the last render removed is still listed until the next commit of
        // slideEls; detached, it measures 0, so it is skipped.
        slideEls.value.forEach((s, i) => {
          const realIdx = slideElsSlides[i]?.realIndex;
          if (s?.isConnected && realIdx !== undefined)
            sizes[realIdx] = vertical ? s.offsetHeight : s.offsetWidth;
        });
        engine.setGeometry({ containerSize: size, sizes });
      } else {
        engine.setGeometry({ containerSize: size });
      }
      if (engine.state.layout.cssMode) void nextTick(seatScroll);
    };

    // measure() triggered by a resize source (RO / window) — bracket it with events.
    const measureFromResize = (): void => {
      coreEmit('beforeResize');
      measure();
      coreEmit('resize');
    };

    const onWindowResize = (): void => measureFromResize();

    // Subscribe to the SHARED page-level window 'resize' listener only while
    // breakpointsBase is 'window' (a fixed-width container won't trigger the container
    // ResizeObserver on a viewport change). One real listener serves every surfer on
    // the page (see window-resize.ts); this instance holds only its unsubscribe
    // handle. Idempotent + balanced so a runtime base switch can't double-bind/leak.
    let offWindowResize: (() => void) | null = null;
    const syncWindowResize = (): void => {
      const want =
        typeof window !== 'undefined' &&
        (props.breakpointsBase === 'window' || props.resizeObserver === false);
      if (want && !offWindowResize) {
        offWindowResize = subscribeWindowResize(onWindowResize);
      } else if (!want && offWindowResize) {
        offWindowResize();
        offWindowResize = null;
      }
    };

    // The RESOLVED cssMode — engine params after breakpoint merge — not the raw prop.
    // Every DOM-glue decision (wrapper styles, handler attachment, scroll targets) keys
    // off this so a breakpoint like `{ 1024: { cssMode: false } }` flips the whole
    // rendering mode, not just the engine internals. Raw props.cssMode is only read
    // by the engine param forwarding.
    const cssModeActive = computed(() => state.value.layout.cssMode);

    // Memo for the per-slide layout style objects. Vue's patchStyle writes every key of the
    // style object it is handed and only skips the call when the object's IDENTITY is
    // unchanged — so handing out the same object for the same values turns a drag's
    // per-commit size churn (one write per key per slide per commit) into nothing at all.
    //
    // The hit path has to be cheaper than the object literal it replaces, or a server
    // render (which never re-renders, so never collects the saving) pays for nothing: a
    // key built per slide costs more than the allocation it avoids. So the per-render
    // constants live in a generation string checked ONCE, and each slide's lookup is a
    // string compare against the previous slide's size — which hits for every slide after
    // the first, sizes being uniform under a numeric slidesPerView.
    let styleGeneration = '';
    let styleBySize = new Map<string, Record<string, string | number | undefined>>();

    const applyGrabCursor = (moving: boolean): void => {
      const el = wrapperEl.value;
      if (!el) return;
      if (!props.grabCursor || cssModeActive.value) {
        el.style.cursor = '';
        return;
      }
      el.style.cursor = moving ? 'grabbing' : 'grab';
    };

    // height / width: force fixed container dimensions (px). The kit writes the container
    // style directly (so the forced size also drives the measured clientWidth/Height);
    // frozen's updateSize only reads params.width/height as the geometry size.
    const applyForcedSize = (): void => {
      const el = containerEl.value;
      if (!el) return;
      el.style.height = props.height != null ? `${props.height}px` : '';
      el.style.width = props.width != null ? `${props.width}px` : '';
    };

    // autoHeight: size the wrapper to the tallest in-view slide. Height is written
    // imperatively (the render fn never sets wrapper height, so this persists across
    // patches); the v-surfer-autoheight CSS adds `height` to transition-property, so the
    // render's existing transitionDuration animates it (faithful to frozen, whose
    // no-arg updateAutoHeight() relies on the slide transition already in place).
    const applyAutoHeight = (): void => {
      const el = wrapperEl.value;
      if (!el) return;
      if (!props.autoHeight) {
        el.style.height = '';
        return;
      }
      const s = state.value;
      // Under virtual, slideEls holds only the rendered window (slides.slice(lo, hi+1))
      // in window-relative order, so a full-list position must be shifted by the window
      // start before indexing slideEls. lo === 0 for the non-virtual case.
      const lo = engine.params.virtual && s.virtual ? Math.max(0, s.virtual.from) : 0;
      const indices = autoHeightTargetIndices(s);
      const els = slideEls.value;
      let max = 0;
      for (const pos of indices) {
        const slideEl = els[pos - lo];
        if (slideEl && slideEl.offsetHeight > max) max = slideEl.offsetHeight;
      }
      el.style.height = `${max}px`;
    };

    // focusableElements: does `el` match the configured focusable selector? Empty
    // selector disables the feature (el.matches('') throws, so guard it). Non-Element
    // targets (document, etc.) never match.
    const matchesFocusable = (el: EventTarget | null): boolean => {
      const sel = props.focusableElements;
      return !!sel && el instanceof Element && el.matches(sel);
    };

    // Resolve the noSwiping / preventClicks DOM-glue groups at event time. Each accepts the
    // flat boolean (back-compat) or an object; a bare object means enabled. Unlike the engine
    // groups (whose flat siblings default to undefined, so flat-wins is unambiguous), the flat
    // siblings here carry real defaults (noSwipingClass = 'v-surfer-no-swiping', propagation =
    // true), so an object field WINS when present and otherwise falls back to the flat sibling.
    const resolveNoSwiping = (): { enabled: boolean; cls: string; sel: string } => {
      const ns = props.noSwiping;
      if (typeof ns === 'object' && ns !== null) {
        return {
          enabled: ns.enabled ?? true,
          cls: ns.class ?? props.noSwipingClass,
          sel: ns.selector ?? props.noSwipingSelector,
        };
      }
      return { enabled: ns, cls: props.noSwipingClass, sel: props.noSwipingSelector };
    };
    const resolvePreventClicks = (): { enabled: boolean; propagation: boolean } => {
      const pc = props.preventClicks;
      if (typeof pc === 'object' && pc !== null) {
        return {
          enabled: pc.enabled ?? true,
          propagation: pc.propagation ?? props.preventClicksPropagation,
        };
      }
      return { enabled: pc, propagation: props.preventClicksPropagation };
    };

    const onPointerDown = (e: PointerEvent): void => {
      // enabled gate (frozen surfer.enabled): a disabled surfer does not start drags.
      if (enabled.value === false) return;
      if (activePointerId !== null) return;
      // simulateTouch (port of onTouchStart's mouse gate): when off, mouse-initiated
      // drags are ignored. Read the engine's RESOLVED param (a real boolean, defaults +
      // grouped `touch.simulate` applied) rather than the raw prop, which is undefined
      // when the value arrives via the `touch` group.
      if (e.pointerType === 'mouse' && !engine.params.simulateTouch) return;
      // noSwiping (port of onTouchStart.ts:95-118): a gesture beginning inside a matched
      // element does not swipe. noSwipingSelector wins over the class form.
      const ns = resolveNoSwiping();
      if (ns.enabled) {
        const sel = ns.sel || (ns.cls ? `.${ns.cls}` : '');
        if (sel && e.target instanceof Element && e.target.closest(sel)) return;
      }
      // Never start a drag that begins on a <select> (its native picker owns the gesture)
      // or on a focusable control that is already focused (let the user interact with it).
      // Mirrors core onTouchStart: focusable target → no preventDefault; SELECT → isTouched
      // false. When enabled, preventDefault suppresses native text-selection / image-drag.
      const target = e.target;
      if (
        matchesFocusable(target) &&
        ((target as Element).nodeName === 'SELECT' || target === boundDoc?.activeElement)
      ) {
        return;
      }
      // touchStartPreventDefault / touchStartForcePreventDefault (port of onTouchStart.ts:152-177):
      // suppress native text-selection / image-drag while swiping. Skipped for focusable targets
      // (so native focus works) unless force is on, and never for contentEditable. NOTE: the
      // focusableElements guard above already returns for <select>/already-focused targets, so
      // force won't fire on those (a rare combo); the common path is exact.
      const shouldPreventDefault =
        !matchesFocusable(target) &&
        engine.params.allowTouchMove &&
        props.touchStartPreventDefault !== false;
      if (
        (props.touchStartForcePreventDefault === true || shouldPreventDefault) &&
        !(target instanceof HTMLElement && target.isContentEditable)
      ) {
        e.preventDefault();
      }
      activePointerId = e.pointerId;
      pointerDownTarget = e.target;
      bindDragListeners();
      // Grab-to-stop: hand the engine the wrapper's live rendered position so grabbing a
      // mid-flight strip catches it where the finger caught it (see Engine.pointerStart).
      // Only the wrapper's own transform carries that position. Under virtualTranslate the
      // wrapper is parked and the slides move instead, so it reads a perfectly parseable
      // identity matrix — 0 — which is not a measurement of anything: the engine would take
      // it for the live position and rewind the strip to the start on any pointerdown that
      // lands mid-transition (a click a moment after a swipe undoes the swipe). Withholding
      // it leaves the transition to run, and the first real move still interrupts it
      // (Engine.pointerMove) exactly as frozen does. Mirrors host.getTranslate().
      const liveTranslate = virtualTranslate.value
        ? undefined
        : readLiveTranslate(wrapperEl.value, state.value.layout.direction, state.value.layout.rtl);
      const wasAnimating = engine.state.animating;
      engine.pointerStart(
        { x: e.clientX, y: e.clientY, time: e.timeStamp },
        liveTranslate === undefined ? undefined : { liveTranslate },
      );
      // Frozen parity (onTouchMove.ts:201-210): interrupting a live transition dispatches
      // a synthetic transitionend on the wrapper — the cancelled CSS transition itself
      // only fires transitioncancel, so native listeners would never see it end. Our own
      // wrapper listener ignores it (no `transform` propertyName); the engine's transition
      // bookkeeping already ran inside pointerStart.
      if (wasAnimating && !engine.state.animating) {
        wrapperEl.value?.dispatchEvent(
          new CustomEvent('transitionend', {
            bubbles: true,
            cancelable: true,
            detail: { bySurferTouchStart: true },
          }),
        );
      }
      firstMoveEmitted = false;
      coreEmit('touchStart', e);
      applyGrabCursor(true);
    };
    const onPointerMove = (e: PointerEvent): void => {
      if (e.pointerId !== activePointerId) return;
      // touchMoveStopPropagation: stop propagation of the move. Placed right after the
      // pointerId guard (earlier than the oracle's onTouchMove.ts:168, which calls it after
      // scroll-detection); the !nested clause is moot — nested surfer instances are unsupported here.
      if (props.touchMoveStopPropagation) e.stopPropagation();
      // A gesture that focused a focusable control (e.g. the pointerdown focused an input)
      // should drive that control, not swipe — swallow the move. Mirrors core onTouchMove's
      // activeElement guard (the "swiping disabled on focused elements" behavior).
      const active = boundDoc?.activeElement ?? null;
      if (active === e.target && matchesFocusable(active)) return;
      coreEmit('touchMove', e);
      const outcome = engine.pointerMove({ x: e.clientX, y: e.clientY, time: e.timeStamp });
      if (outcome.scrolling) {
        coreEmit('touchMoveOpposite', e);
      } else if (outcome.moved) {
        if (!firstMoveEmitted) {
          firstMoveEmitted = true;
          coreEmit('sliderFirstMove', e);
        }
        coreEmit('sliderMove', e);
      }
    };
    // Port of frozen slideToClickedSlide. Under loop the tapped slide is addressed by its real
    // index, so the loop can rotate as it needs to; a tap while a loop move is still in flight
    // is ignored, as frozen does, since the layout it was aimed at is about to change.
    const slideToClicked = (pos: number): void => {
      const s = state.value;
      const slide = s.slides[pos];
      if (!slide || pos === s.activeIndex) return;
      if (s.layout.loop) {
        if (s.animating) return;
        engine.slideToLoop(slide.realIndex);
      } else {
        engine.slideTo(pos);
      }
    };
    const onPointerUp = (e: PointerEvent): void => {
      if (e.pointerId !== activePointerId) return;
      activePointerId = null;
      engine.pointerEnd({ x: e.clientX, y: e.clientY, time: e.timeStamp });
      coreEmit('touchEnd', e);
      if (state.value.allowClick) {
        // clickedSlide/clickedIndex (frozen updateClickedSlide): map the tapped element to its slide.
        // Use pointerDownTarget (captured at pointerdown) — pointerup fires on document, not the slide.
        const clickedEl = (
          pointerDownTarget instanceof Element ? pointerDownTarget.closest('.v-surfer-slide') : null
        ) as HTMLElement | null;
        const clickedPos = clickedEl ? slideEls.value.indexOf(clickedEl) : -1;
        host.clickedSlide.value = clickedPos >= 0 ? clickedEl : null;
        host.clickedIndex.value =
          clickedPos >= 0 ? (state.value.slides[clickedPos]?.index ?? -1) : -1;
        // Frozen order: updateClickedSlide moves to the tapped slide before tap/click emit.
        if (props.slideToClickedSlide && clickedPos >= 0) slideToClicked(clickedPos);
        coreEmit('tap', e);
        coreEmit('click', e);
        if (e.timeStamp - lastTapTime < 300 && lastTapTarget === e.target) {
          coreEmit('doubleTap', e);
          coreEmit('doubleClick', e);
          lastTapTime = 0;
          lastTapTarget = null;
        } else {
          lastTapTime = e.timeStamp;
          lastTapTarget = e.target;
        }
      }
      applyGrabCursor(false);
      unbindDragListeners();
    };

    // Document pointer listeners are DRAG-SCOPED: attached when a gesture is accepted
    // (onPointerDown) and detached on pointerup/pointercancel/unmount. A page can mount
    // dozens of surfers (lobby rows); permanent per-instance document listeners would
    // all be invoked on every pointer move anywhere on the page, so idle cost must be
    // zero — only the instance that owns the active drag listens, and only while it drags.
    let dragListenersBound = false;
    const bindDragListeners = (): void => {
      if (dragListenersBound || !boundDoc) return;
      boundDoc.addEventListener('pointermove', onPointerMove);
      boundDoc.addEventListener('pointerup', onPointerUp);
      boundDoc.addEventListener('pointercancel', onPointerUp);
      dragListenersBound = true;
    };
    const unbindDragListeners = (): void => {
      if (!dragListenersBound || !boundDoc) return;
      boundDoc.removeEventListener('pointermove', onPointerMove);
      boundDoc.removeEventListener('pointerup', onPointerUp);
      boundDoc.removeEventListener('pointercancel', onPointerUp);
      dragListenersBound = false;
    };
    // preventClicks (port of events/onClick.ts): a click synthesized by the browser at the
    // end of a swipe is suppressed. allowClick/animating come from the engine snapshot.
    const onContainerClick = (e: MouseEvent): void => {
      if (state.value.allowClick) return;
      const pc = resolvePreventClicks();
      if (pc.enabled) e.preventDefault();
      if (pc.propagation && state.value.animating) {
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
    const onWrapperTransitionEnd = (e: TransitionEvent): void => {
      if (e.target !== e.currentTarget || e.propertyName !== 'transform') return;
      engine.onTransitionEnd();
    };

    // virtualTranslate parks the wrapper and moves the slides instead, so the wrapper's
    // transform never changes and its transitionend — the only thing that calls
    // engine.onTransitionEnd() — never fires. `animating` would then stay true for good,
    // and loopPreventsSliding reads that as a loop transition still in flight and blocks
    // every later slideNext/slidePrev: one move and the slider is dead.
    //
    // The slides' own transitionend cannot stand in for it, because an effect may legally
    // move nothing at all on a given step (unconfigured `creative`) and then no property
    // transitions and no event ever arrives. The engine's duration is authoritative
    // instead: defineEffectModule writes exactly that duration onto every slide, so it IS
    // the CSS duration here, and a timer keyed to it settles when the slides really stop.
    let vtSettleTimer: ReturnType<typeof setTimeout> | undefined;
    const clearVtSettle = (): void => {
      if (vtSettleTimer === undefined) return;
      clearTimeout(vtSettleTimer);
      vtSettleTimer = undefined;
    };
    watch(
      () =>
        [
          virtualTranslate.value,
          state.value.animating,
          state.value.transitionDuration,
          // Re-arm for a move that starts while the previous one is still animating.
          state.value.activeIndex,
          transitionOwner.value,
        ] as const,
      ([vt, animating, duration, , owner]) => {
        clearVtSettle();
        // A frame-driver owns the whole transition, including ending it.
        if (!vt || !animating || owner) return;
        vtSettleTimer = setTimeout(
          () => {
            vtSettleTimer = undefined;
            // A gesture may have settled it already (grab-to-stop calls finishTransition).
            if (engine.state.animating) engine.onTransitionEnd();
          },
          Math.max(0, duration),
        );
      },
      { flush: 'post' },
    );

    // cssMode feedback: native scroll position → engine (port of core onScroll).
    const onWrapperScroll = (): void => {
      const el = wrapperEl.value;
      if (!el) return;
      // A resize moves the scroll before the ResizeObserver reports it in WebKit: the
      // browser re-snaps onto the slide at its new offset, or clamps a track that grew.
      // Read against the old grid, that position names another slide. So when the
      // container is no longer the size last measured, re-measure first, from the slide
      // the strip was on; measure() then seats the scroll on it.
      const container = containerEl.value;
      const size = container ? axisSize(container) : 0;
      if (size > 0 && engine.state.size > 0 && size !== engine.state.size) {
        measure();
        return;
      }
      const vertical = state.value.layout.direction === 'vertical';
      engine.setTranslate(engineTranslateOf(vertical ? el.scrollTop : el.scrollLeft));
    };

    // cssMode: when a programmatic move emits a scroll target, scroll the wrapper there.
    watch(
      () => state.value.scrollSnapTarget,
      (target) => {
        if (!cssModeActive.value || !target) return;
        const el = wrapperEl.value;
        if (!el) return;
        const vertical = state.value.layout.direction === 'vertical';
        const pos = scrollOffsetOf(target.translate);
        const side = vertical ? 'scrollTop' : 'scrollLeft';
        if (target.speed === 0) {
          el[side] = pos;
        } else {
          el.scrollTo({ [vertical ? 'top' : 'left']: pos, behavior: 'smooth' });
        }
      },
    );

    // The engine reconfigure (setParams) now lives in useSurferHost (driven by the
    // reactive param getters above). We still re-measure on param change, since a
    // direction flip changes which container dimension is the size, and auto-size
    // depends on slide box sizes.
    watch(
      () => ENGINE_KEYS.map((k) => (props as EngineParamsInput)[k]),
      () => nextTick(() => measure()),
    );
    // changeDirection drives the axis via a param override (not a prop), so re-measure
    // when the resolved direction flips — a direction change swaps which container
    // dimension is the size.
    watch(
      () => state.value.layout.direction,
      () => nextTick(() => measure()),
    );
    watch(
      () => props.breakpoints,
      () => nextTick(() => measure()),
      { deep: true },
    );
    watch(
      () => [props.grabCursor, cssModeActive.value],
      () => applyGrabCursor(false),
    );
    // A runtime flip INTO cssMode (breakpoint or prop): seed the wrapper's native
    // scroll position from the engine translate so the visual position is continuous.
    // Leaving cssMode needs nothing — the transform reads state.translate, which the
    // scroll feedback kept in sync. flush 'post' so the wrapper already carries its
    // overflow/scroll-snap styles when the position is written.
    watch(
      cssModeActive,
      (active) => {
        const el = wrapperEl.value;
        if (!el || !active) return;
        const s = state.value;
        const vertical = s.layout.direction === 'vertical';
        el[vertical ? 'scrollTop' : 'scrollLeft'] = -s.translate; // mirrored: see scrollOffsetOf
      },
      { flush: 'post' },
    );
    watch(
      () => props.breakpointsBase,
      () => {
        syncWindowResize();
        void nextTick(() => measure());
      },
    );

    // Re-measure on any engine state change (covers slideTo / update / resize /
    // controller — frozen's four updateAutoHeight call sites) and on slide-element
    // changes. flush:'post' so the DOM is laid out before we read offsetHeight.
    watch(state, () => applyAutoHeight(), { flush: 'post' });
    watch(slideEls, () => applyAutoHeight(), { flush: 'post' });
    // Virtual + 'auto': a slide entering the window was laid out with the size the engine
    // filled in for it (see setGeometry). Once the strip is at rest, measure the window if
    // any rendered slide's real size differs. Not mid-move: setGeometry re-seats the position
    // on the active slide and would cut the motion short. Checked when the window changes and
    // when the strip comes to rest: a far move can land on slides it drew on the way. Slides
    // that share a width never differ, so this measures nothing for them.
    watch(
      [slideEls, state],
      ([els, s]) => {
        if (!engine.params.virtual || props.slidesPerView !== 'auto') return;
        if (s.animating || s.touching) return;
        // A freeMode glide moves the strip without `animating`. (Under virtualTranslate the
        // wrapper is parked and its transform says nothing.)
        if (!virtualTranslate.value) {
          const live = readLiveTranslate(wrapperEl.value, s.layout.direction, s.layout.rtl);
          const at = rtlTranslate(s.layout.rtl, s.layout.direction) ? -s.translate : s.translate;
          if (live !== undefined && Math.abs(live - at) >= 0.5) return;
        }
        // Against the size the engine holds now, not the one the slide was drawn with: a
        // measurement updates the former at once, the latter only on the next render, so
        // comparing with that would measure again and again within one flush.
        const vertical = s.layout.direction === 'vertical';
        const now = s.slides;
        const n = Math.min(els.length, slideElsSlides.length);
        for (let i = 0; i < n; i++) {
          const el = els[i];
          const drawn = slideElsSlides[i]!;
          if (!el?.isConnected) continue;
          const held =
            now[drawn.index]?.realIndex === drawn.realIndex
              ? now[drawn.index]
              : now.find((x) => x.realIndex === drawn.realIndex);
          if (held && Math.abs((vertical ? el.offsetHeight : el.offsetWidth) - held.size) > 0.5) {
            measure();
            return;
          }
        }
      },
      { flush: 'post' },
    );
    watch(
      () => props.autoHeight,
      () => applyAutoHeight(),
      { flush: 'post' },
    );
    watch(
      () => [props.height, props.width],
      () => {
        applyForcedSize();
        void nextTick(() => measure());
      },
      { flush: 'post' },
    );

    onMounted(() => {
      // Guarantee slides are set before onReady. The first render already populated
      // harvested.value (the slot is invoked in render); push it now so the engine
      // has slides before onReady fires at the end of this hook.
      pushSlides();
      void nextTick(() => measure());
      applyGrabCursor(false);
      applyForcedSize();
      applyAutoHeight();
      if (
        props.resizeObserver !== false &&
        typeof ResizeObserver !== 'undefined' &&
        containerEl.value
      ) {
        observer = new ResizeObserver(() => measureFromResize());
        observer.observe(containerEl.value);
      }
      syncWindowResize();
      // Resolved here for the focusable/activeElement checks; drag listeners attach
      // per-gesture (bindDragListeners), never at mount.
      boundDoc = containerEl.value?.ownerDocument;
      if (typeof props.onReady === 'function') (props.onReady as (h: ModuleHost) => void)(host);
    });

    // After every re-render (incl. dynamic <Item v-for> list changes, which re-run
    // the render fn and refresh harvested.value), push the latest slide set to the
    // engine. Guarded by pushSlides so an unchanged set is a no-op (no loop).
    onUpdated(pushSlides);

    onBeforeUnmount(() => {
      const wEl = wrapperEl.value;
      if (wEl) wEl.style.height = '';
      offWindowResize?.();
      offWindowResize = null;
      observer?.disconnect();
      offForwarders();
      clearVtSettle();
      unbindDragListeners(); // no-op unless unmounted mid-drag
      boundDoc = undefined;
      // If we built the host (no :host prop), dispose its module scope.
      if (!props.host) host.dispose();
    });

    return () => {
      // Draw from drawnState only: a read of `state` here would render on every scroll.
      const s = drawnState.value;
      const vertical = s.layout.direction === 'vertical';
      const dir: Direction = vertical ? 'vertical' : 'horizontal';
      const { x: tx, y: ty } = renderTransform(s.translate, dir);

      // Resolved (post-breakpoint) values, not raw props: a breakpoint may flip cssMode
      // or change spaceBetween, and the DOM must follow the engine. Reading engine.params
      // here is render-safe — any param change recommits state, which re-runs this render
      // (same pattern as engine.params.virtual below).
      const cssMode = s.layout.cssMode;
      const gap = engine.params.spaceBetween ?? 0;

      const vw = engine.params.virtual ? s.virtual : null;
      const lo = vw ? Math.max(0, vw.from) : 0;
      const hi = vw ? Math.min(s.slides.length - 1, vw.to) : s.slides.length - 1;
      const rendered = vw ? s.slides.slice(lo, hi + 1) : s.slides;
      // Position the clamped (non-wrapping) window where its slides sit in the full strip: the
      // rendered subset starts at order-index `lo`, so it shifts by the cumulative size of the
      // hidden slides before it — slide `lo`'s layout offset. This makes virtual rendering
      // positionally identical to non-virtual. Not slidesGrid[lo]: that is the snap coordinate,
      // which centeredSlides and centerInsufficientSlides move off the layout position (it
      // starts negative when centered). Frozen's ported `vw.offset` assumes a wrapping render
      // and over-shifts under loop.
      const slideOffset = vw ? (s.slides[lo]?.offset ?? 0) : 0;

      // Allocate a fresh staging array each render cycle so ref callbacks can
      // write to it without reading slideEls.value (which would register slideEls
      // as a render dep and cause a reactive loop when the ref writes it back).
      // After all ref callbacks fire, the staging array is committed to slideEls
      // in one shot via queueMicrotask (outside the patch).
      // The commit is scheduled unconditionally so that when rendered.length === 0,
      // slideEls.value is reset to [] rather than retaining stale element refs.
      // Ref callbacks (below) only write into newEls — they never schedule their own
      // commit — so this single microtask is the only commit path. By microtask time
      // newEls is fully populated by all ref callbacks that fired during the patch.
      // SSR has no DOM: skip the per-slide ref staging entirely (the refs collect slide
      // elements for client-side measurement, which never runs on the server). This drops a
      // per-slide closure allocation + Vue's per-slide normalizeRef, plus the staging array
      // and the commit microtask, on every server render. Emitted HTML is identical (refs
      // never serialize), so hydration is unaffected.
      const ssr = typeof document === 'undefined';
      // Whether the slides' flags need the css-mode scroll machinery: the progress getter
      // (drawnState) and the live slide (useSurferSlide()). Not on the server, where nothing
      // scrolls, nor outside css mode, where every snapshot draws: the flags stay plain there.
      const liveFlags = cssMode && !ssr;
      // Only the client's slide refs write into it (and the microtask below reads it).
      const newEls: (HTMLElement | null)[] = ssr
        ? []
        : Array.from<HTMLElement | null>({ length: rendered.length }).fill(null);
      if (!ssr) {
        queueMicrotask(() => {
          slideElsSlides = rendered;
          slideEls.value = newEls.slice(0, rendered.length);
        });
      }

      // Per-slide layout style. For slidesPerView:'auto' every slide's style is identical,
      // so build ONE shared object and reuse it across all slide vnodes (cuts per-slide
      // allocation → less GC). Vue only reads the style object, never mutates it.
      const dimKey = vertical ? 'height' : 'width';
      const sideKey = vertical ? 'top' : 'left';
      const offsetStyle =
        slideOffset !== 0 ? { position: 'relative' as const, [sideKey]: `${slideOffset}px` } : null;
      // Everything these objects depend on except the size itself. A direction flip, a
      // virtual window moving, an offset appearing: the generation changes, every object is
      // re-minted, and Vue — seeing a different object — patches it, clearing whatever key
      // the old one carried that the new one does not (`width`, after a flip to vertical).
      const generation = `${dimKey}|${sideKey}|${slideOffset}`;
      if (generation !== styleGeneration) {
        styleGeneration = generation;
        styleBySize = new Map();
      } else if (styleBySize.size > 8) {
        // A resize sweep mints an object per intermediate size; only the last few are ever
        // reused, so cap the map rather than letting it grow for the slider's lifetime.
        styleBySize.clear();
      }
      let lastSize: string | undefined;
      let lastStyle: Record<string, string | number | undefined> | undefined;
      const layoutStyle = (
        size: string | undefined,
      ): Record<string, string | number | undefined> => {
        if (lastStyle !== undefined && size === lastSize) return lastStyle;
        const key = size ?? '';
        let style = styleBySize.get(key);
        if (style === undefined) {
          style = { [dimKey]: size, flexShrink: 0, ...offsetStyle };
          styleBySize.set(key, style);
        }
        lastSize = size;
        lastStyle = style;
        return style;
      };
      // The same lookup keyed by the grid's number, so a slide of the previous one's size
      // never builds its `${px}px` string just to compare it.
      let lastPx: number | undefined;
      let pxStyle: Record<string, string | number | undefined> | undefined;
      const layoutStyleOfPx = (
        px: number | undefined,
      ): Record<string, string | number | undefined> => {
        if (pxStyle !== undefined && px === lastPx) return pxStyle;
        lastPx = px;
        pxStyle = layoutStyle(px ? `${px}px` : undefined);
        return pxStyle;
      };
      // For slidesPerView:'auto' every slide's style is identical, so they all share one.
      const autoStyle = props.slidesPerView === 'auto' ? layoutStyle('auto') : null;
      // The `isNear` span, worked out on the first slide that has a slot to hand it to.
      let near: NearWindow | undefined;
      // Classes contributed through host.moduleClasses (Thumbs marks a thumbs surfer this way).
      // Usually none: then this is one empty-object read per render and no per-slide work.
      const contributed = host.moduleClasses.value;
      const slideExtras: ReadonlyMap<number, string>[] = [];
      // The container's classes, in render order. Both builders return a fresh array, so
      // this one is ours to push onto.
      const containerClass = surferContainerClassNames(s);
      if (reducedMotionActive.value) containerClass.push('v-surfer-reduced-motion');
      if (dragging.value) containerClass.push('v-surfer-dragging');
      if (animatingNow.value) containerClass.push('v-surfer-animating');
      if (noHoverActive.value) containerClass.push('v-surfer-no-hover');
      for (const cls of effectClasses.value) containerClass.push(cls);
      for (const key in contributed) {
        const c = contributed[key]!;
        if (c.slides) slideExtras.push(c.slides);
        if (c.container) for (const cls of c.container) containerClass.push(cls);
      }

      // Invoke the slot HERE (inside render): Vue tracks the slot's reactive deps
      // and the vnodes are fresh (required — Vue forbids reusing vnode instances).
      // One harvest yields both the <Item> templates (stored in the plain holder for
      // onUpdated/onMounted to push to the engine) and the chrome (nav/pagination).
      // The server renders once and tracks nothing, so it uses setup's harvest as is:
      // those vnodes have not been rendered anywhere, and this is their one use.
      const harvest = ssr && seed ? seed : getItems(slots.default?.() ?? []);
      seed = undefined;
      const { items, chrome } = harvest;
      harvested.value = items;

      // Named positional slots (frozen parity): container-start / container-end (around the
      // wrapper, inside the container) + wrapper-start / wrapper-end (inside the wrapper,
      // around the slides). Invoked here in render so Vue tracks their reactive deps.
      const namedSlot = (name: string): VNode[] => {
        const fn = slots[name as keyof typeof slots];
        return fn ? (fn() as VNode[]) : NO_VNODES;
      };

      // The wrapper's style outside css mode, keys in the order they are emitted.
      let flowStyle: Record<string, string> | undefined;
      if (!cssMode) {
        flowStyle = {
          display: 'flex',
          flexDirection: vertical ? 'column' : 'row',
          [vertical ? 'rowGap' : 'columnGap']: `${gap}px`,
        };
        if (!virtualTranslate.value) {
          flowStyle.transform = `translate3d(${tx}px, ${ty}px, 0px)`;
          // Frame-driven: each position IS the animation, so a CSS
          // duration would interpolate between frames and lag behind.
          flowStyle.transitionDuration = transitionOwner.value
            ? '0ms'
            : `${s.transitionDuration}ms`;
          // Only when asked for: an empty value would serialize as a bare
          // `transition-timing-function:;` into every SSR payload, and the
          // curve belongs to the stylesheet until `easing` says otherwise.
          if (s.transitionTimingFunction) {
            flowStyle.transitionTimingFunction = s.transitionTimingFunction;
          }
        }
      }

      return h(
        props.tag,
        {
          ref: containerEl,
          dir: props.rtl ? 'rtl' : undefined,
          class: containerClass,
          style: {
            // `clip`, not `hidden`: the wrapper's layout spans every slide, so a `hidden`
            // container is a scroll container. Focusing a control low in that strip (a nav
            // button, a link in a slide) let the browser scroll-into-view the container and
            // carry the whole slider out of frame — A11y's focus handler only resets that
            // for focus inside a slide. A clip box has no scrollport, so nothing can.
            // An effect may open this up (see EffectDescriptor.overflow) when its geometry
            // has to leave the box.
            overflow: effectOverflow.value ?? 'clip',
            userSelect: 'none',
            touchAction: vertical ? 'pan-x' : 'pan-y',
          },
          onPointerdown: cssMode ? undefined : onPointerDown,
          onClick: cssMode ? undefined : onContainerClick,
        },
        [
          ...namedSlot('container-start'),
          h(
            props.wrapperTag,
            {
              ref: wrapperEl,
              class: props.wrapperClass
                ? ['v-surfer-wrapper', props.wrapperClass]
                : 'v-surfer-wrapper',
              onTransitionend: cssMode ? undefined : onWrapperTransitionEnd,
              onScroll: cssMode ? onWrapperScroll : undefined,
              style: cssMode
                ? {
                    display: 'flex',
                    flexDirection: vertical ? 'column' : 'row',
                    [vertical ? 'rowGap' : 'columnGap']: `${gap}px`,
                    [vertical ? 'overflowY' : 'overflowX']: 'scroll',
                    scrollSnapType: `${vertical ? 'y' : 'x'} mandatory`,
                    ...(s.cssModeCenteredOffset
                      ? {
                          '--v-surfer-centered-offset-before': `${s.cssModeCenteredOffset.before}px`,
                          '--v-surfer-centered-offset-after': `${s.cssModeCenteredOffset.after}px`,
                        }
                      : {}),
                  }
                : flowStyle!,
            },
            wrapperChildren(
              namedSlot('wrapper-start'),
              rendered.map((cs, pos) => {
                const item = harvested.value[cs.realIndex];
                // Shared per-slide attrs — identical whether the slide has content or not.
                const slideClass = slideClassNames(cs);
                for (const extra of slideExtras) {
                  const cls = extra.get(cs.realIndex);
                  if (cls) slideClass.push(cls);
                }
                // Loop mode: tag each slide with its real (original) index so consumers
                // (navigation, a11y, external code) can identify slides by real position.
                // Mirrors frozen's data-v-surfer-slide-index set in loopCreate (src/core/loop/loopCreate.ts:22)
                // and the Vue v-surfer-slide component (src/vue/v-surfer-slide.ts:112).
                // Note: virtual-mode slide indexing is not yet handled (known gap — frozen also sets
                // this attribute for virtual slides; the kit will when virtual-mode modules are exposed).
                const slideDataIndex = s.layout.loop ? cs.realIndex : undefined;
                // No ref on the server (no DOM to collect); on the client the callback writes
                // into the per-render staging array (no reactive read → slideEls not tracked
                // as a render dep), committed once via the microtask above.
                const slideRef = ssr
                  ? undefined
                  : (el: unknown) => {
                      newEls[pos] = (el as HTMLElement) ?? null;
                    };
                const slideStyle = autoStyle ?? layoutStyleOfPx(s.slidesSizesGrid[cs.index]);

                // A slide with no <Item> render fn has no descendants to resolve a slide,
                // so it stays a plain element — no ItemFlags allocation, no SlideRoot instance.
                if (!item?.render)
                  return plainSlide(item?.tag ?? 'div', item?.attrs, {
                    key: cs.realIndex,
                    class: slideClass,
                    'data-v-surfer-slide-index': slideDataIndex,
                    ref: slideRef,
                    style: slideStyle,
                  });
                // Content slides render through SlideRoot, whose single root div both
                // carries these (fall-through) attrs AND provides the slide's flags for
                // useSurferSlide(). The <Item> slot still receives `flags` positionally,
                // so <Item v-slot> access is unchanged. Single root → no SSR fragment anchors.
                near ??= nearWindow({
                  slides: s.slides,
                  activeIndex: s.activeIndex,
                  slidesPerView: engine.params.slidesPerView,
                  centeredSlides: engine.params.centeredSlides,
                  loop: s.layout.loop,
                  range: props.nearRange,
                });
                const flags: ItemFlags = {
                  index: cs.index,
                  realIndex: cs.realIndex,
                  isActive: cs.isActive,
                  isPrev: cs.isPrev,
                  isNext: cs.isNext,
                  isVisible: cs.isVisible,
                  isFullyVisible: cs.isFullyVisible,
                  isNear: isNearIndex(near, cs.index),
                  progress: cs.progress,
                  data: item.data,
                };
                if (liveFlags && !progressRead) reportProgressRead(flags);
                // On the server the slot runs here, once. Content with no component in it cannot
                // read useSurferSlide(), so it skips SlideRoot (a component instance per slide)
                // for the same element; the client hydrates SlideRoot onto it. The slot runs in
                // the same context either way: SlideRoot's slot is wrapped with this render's
                // instance.
                let content: VNodeArrayChildren | undefined;
                if (ssr) {
                  const raw = item.render(flags);
                  content = (Array.isArray(raw) ? raw : [raw]) as VNodeArrayChildren;
                  // An attr SlideRoot would take as a prop keeps the slide on SlideRoot, so
                  // the server renders what the client hydrates.
                  if (
                    !holdsComponent(content) &&
                    !(item.attrs && shadowsSlideRootProp(item.attrs))
                  ) {
                    return plainSlide(
                      item.tag ?? 'div',
                      item.attrs,
                      {
                        key: cs.realIndex,
                        class: slideClass,
                        'data-v-surfer-slide-index': slideDataIndex,
                        ref: slideRef,
                        style: slideStyle,
                      },
                      content,
                    );
                  }
                }
                // Same merge rule as the plain path: <Item> attrs go UNDER the slide props, and
                // undeclared ones (class/style/id/listeners) fall through to SlideRoot's root
                // element.
                const slideProps = {
                  key: cs.realIndex,
                  class: slideClass,
                  'data-v-surfer-slide-index': slideDataIndex,
                };
                // mergeProps returns untyped Data; the merge keeps every slideProps key
                // (later wins), so the cast back to the declared shape is sound.
                const merged = (
                  item.attrs ? mergeProps(item.attrs, slideProps) : slideProps
                ) as typeof slideProps & { [SLIDE_DATA]: SlideRootData };
                // The rest goes under a symbol key, after the merge (mergeProps copies with
                // for...in, which skips symbols): no reactive prop write per slide per render.
                // `layout`, not `style`: the memoized object reaches SlideRoot's root element
                // with its identity intact, where a fall-through style would be rebuilt by
                // mergeProps on every render (see SlideRootData.layout).
                merged[SLIDE_DATA] = {
                  flags,
                  ref: slideRef,
                  tag: item.tag ?? 'div',
                  layout: slideStyle,
                  // Only where it is read: css mode on the client.
                  live: liveFlags ? liveSlideAt : undefined,
                };
                return h(SlideRoot, merged, {
                  default: content ? () => content : () => item.render!(flags),
                });
              }),
              namedSlot('wrapper-end'),
            ),
          ),
          ...chrome,
          ...namedSlot('container-end'),
        ],
      );
    };
  },
});

export default Surfer;
