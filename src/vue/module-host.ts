import {
  shallowRef,
  reactive,
  computed,
  inject,
  effectScope,
  getCurrentScope,
  onScopeDispose,
  watch,
  toValue,
  type ShallowRef,
  type ComputedRef,
  type InjectionKey,
  type MaybeRefOrGetter,
} from 'vue';
import { createEngine } from '../headless/engine';
import type {
  Engine,
  EngineState,
  EngineParamsInput,
  EngineParams,
  GroupedParamsInput,
} from '../headless/types';
import {
  minTranslate as minTranslateFn,
  maxTranslate as maxTranslateFn,
} from '../headless/translate';
import { slidesPerViewDynamic as slidesPerViewDynamicFn } from '../headless/slides-per-view-dynamic';
import { rtlTranslate } from '../headless/direction';
import { readLiveTranslate } from './live-translate';
import type { CoreEvents } from './core-events';
import { useEngine } from './use-engine';

/**
 * A type-scoped emitter: callable only with the event names of `E`, each with its declared
 * payload (no payload when the payload type is `void`). At runtime all scoped emitters call
 * the same private `busEmit`; the scoping is purely a compile-time guard.
 */
export type ScopedEmit<E extends object> = <K extends keyof E>(
  name: K,
  ...payload: E[K] extends void ? [] : [E[K]]
) => void;

/**
 * Engine params accepted by `useSurferHost`, each as a raw value, a ref, or a
 * getter (`MaybeRefOrGetter`). Reactive entries are resolved with `toValue` and
 * re-applied to the engine via `setParams` whenever they change, so a consumer
 * can hand the host live refs instead of wiring `engine.setParams` themselves.
 */
export type ReactiveEngineParams = {
  [K in keyof GroupedParamsInput]?: MaybeRefOrGetter<GroupedParamsInput[K]>;
};

/** The engine-backed core — what a module's `setup` receives as `host`. */
export interface CoreHost {
  engine: Engine<unknown>;
  state: ShallowRef<EngineState<unknown>>;
  activeIndex: ComputedRef<number>;
  realIndex: ComputedRef<number>;
  count: ComputedRef<number>;
  previousIndex: ComputedRef<number>;
  snapIndex: ComputedRef<number>;
  progress: ComputedRef<number>;
  isBeginning: ComputedRef<boolean>;
  isEnd: ComputedRef<boolean>;
  isLocked: ComputedRef<boolean>;
  translate: ComputedRef<number>;
  animating: ComputedRef<boolean>;
  swipeDirection: ComputedRef<'prev' | 'next' | undefined>;
  touches: ComputedRef<EngineState<unknown>['touches']>;
  slides: ComputedRef<EngineState<unknown>['slides']>;
  slidesGrid: ComputedRef<number[]>;
  snapGrid: ComputedRef<number[]>;
  slidesSizesGrid: ComputedRef<number[]>;
  /** The fully-resolved params (= frozen surfer.params). */
  params: EngineParams;
  /** Container width in px (= frozen surfer.width). 0 before mount. */
  width: number;
  /** Container height in px (= frozen surfer.height). 0 before mount. */
  height: number;
  goTo(index: number, opts?: { speed?: number; easing?: string }): void;
  next(opts?: { speed?: number; easing?: string }): void;
  prev(opts?: { speed?: number; easing?: string }): void;
  // --- Navigation methods (Spec 1) ---
  slideToLoop(realIndex: number, opts?: { speed?: number; easing?: string }): void;
  slideToClosest(opts?: { speed?: number; easing?: string }): void;
  slideReset(opts?: { speed?: number; easing?: string }): void;
  // --- Translate methods (Spec 1) ---
  /** Frozen getSwiperTranslate: the wrapper's LIVE rendered translate (canonical sign;
   *  mid-transition it is the interpolated position). cssMode/virtualTranslate/SSR fall
   *  back to committed state. At rest equals `state.translate` (modulo rtl mirroring). */
  getTranslate(): number;
  setTranslate(translate: number): void;
  translateTo(translate: number, speed?: number): void;
  minTranslate(): number;
  maxTranslate(): number;
  /** `speed` is accepted for frozen signature parity but ignored (free-scrub has no transition). */
  setProgress(progress: number, speed?: number): void;
  // --- Control methods (Spec 1) ---
  update(): void;
  updateSize(): void;
  updateSlides(): void;
  updateProgress(): void;
  updateSlidesClasses(): void;
  updateAutoHeight(): void;
  slidesPerViewDynamic(view?: 'current' | 'previous', exact?: boolean): number;
  setGrabCursor(): void;
  unsetGrabCursor(): void;
  /** Flip the layout direction via a param override; no arg toggles the current resolved direction. */
  changeDirection(direction?: 'horizontal' | 'vertical'): void;
  /** Interaction gate (frozen `surfer.enabled`). While false, drags do not start. */
  enabled: ShallowRef<boolean>;
  enable(): void;
  disable(): void;
  /**
   * Resolved `prefers-reduced-motion` state (Surfer's `reducedMotion` prop AND the
   * OS media query). Read-only for consumers; written by <Surfer>. When true, the
   * kit snaps transitions (via a `speed: 0` param override) and autoplay stops.
   */
  reducedMotion: ShallowRef<boolean>;
  containerEl: ShallowRef<HTMLElement | null>;
  wrapperEl: ShallowRef<HTMLElement | null>;
  slideEls: ShallowRef<(HTMLElement | null)[]>;
  /** Logical index of the last tapped slide; -1 when none (= frozen surfer.clickedIndex). */
  clickedIndex: ShallowRef<number>;
  /** The last tapped slide element; null when none (= frozen surfer.clickedSlide). */
  clickedSlide: ShallowRef<HTMLElement | null>;
  virtualTranslate: ShallowRef<boolean>;
  effectClasses: ShallowRef<string[]>;
  paramOverrides: ShallowRef<Partial<EngineParamsInput>>;
  /**
   * Container `overflow` an effect needs, or null for the default clip. The container's
   * overflow is written inline, so a stylesheet rule can never reach it — a 3D effect that
   * has to spill out of its box (a canted drum, a flipping cube) publishes it here.
   */
  effectOverflow: ShallowRef<EffectOverflow | null>;
  /**
   * Set while something other than CSS is driving the strip frame by frame (the tween
   * module). The renderer then writes `transition-duration: 0` — the position it is given
   * each frame IS the animation — and the virtualTranslate settle timer stands down,
   * because whoever owns the frames closes the transition itself. Null = CSS drives.
   */
  transitionOwner: ShallowRef<string | null>;
  /**
   * Extra classes for this surfer's container and slides, keyed by contributor so that
   * contributors never overwrite each other; <Surfer> renders the union. A module of
   * ANOTHER surfer may write here: Thumbs marks the thumbs surfer this way. Replace the
   * record (and the maps in it) rather than mutating them, or the render won't see it.
   */
  moduleClasses: ShallowRef<Readonly<Record<string, ModuleClasses>>>;
  /** Subscribe to a bus event by name. Returns an unsubscribe fn. Typed fully on TypedModuleHost. */
  on(name: string, handler: (payload?: unknown) => void): () => void;
  /** The core layer's scoped emitter (used by Surfer to push DOM touch/resize events). */
  coreEmit: ScopedEmit<CoreEvents>;
}

/** Container overflow an effect may ask for. */
export type EffectOverflow = 'clip' | 'hidden' | 'visible';

/** Classes one contributor puts on a surfer: on its container, and on slides by real index. */
export interface ModuleClasses {
  container?: readonly string[];
  slides?: ReadonlyMap<number, string>;
}

export interface ModuleDef<
  K extends string = string,
  Config extends object = object,
  Api = void,
  Events extends object = Record<never, never>,
> {
  key: K;
  setup?: (ctx: { host: CoreHost; config: Config; emit: ScopedEmit<Events> }) => Api;
}

/** Define a typed module. Config + Events explicit; key + api inferred. */
export function defineSurferModule<
  Config extends object,
  Events extends object = Record<never, never>,
>() {
  return <K extends string, Api = void>(
    key: K,
    setup?: (ctx: { host: CoreHost; config: Config; emit: ScopedEmit<Events> }) => Api,
  ): ModuleDef<K, Config, Api, Events> => ({ key, setup });
}

// oxlint-disable-next-line typescript/no-explicit-any -- module-list element types are heterogeneous; the public API re-narrows via the mapped types below.
type ModuleList = readonly ModuleDef<string, any, any, any>[];
// A host built without modules loops over this, not a fresh array.
const NO_MODULES: ModuleList = [];
type ConfigOf<D> = D extends ModuleDef<string, infer C, unknown, object> ? C : never;
type ApiOf<D> = D extends ModuleDef<string, object, infer A, object> ? A : never;
type EventsOf<D> = D extends ModuleDef<string, object, unknown, infer E> ? E : never;

// Merge every module's Events map (by event name) into one object type.
type UnionToIntersection<U> = (U extends unknown ? (k: U) => void : never) extends (
  k: infer I,
) => void
  ? I
  : never;
type MergedModuleEvents<M extends ModuleList> = UnionToIntersection<EventsOf<M[number]>>;

/** Every event a host of module-list M can emit: core events + all modules' declared events. */
export type HostEvents<M extends ModuleList> = CoreEvents & MergedModuleEvents<M>;

type ConfigInput<M extends ModuleList> = { [D in M[number] as D['key']]?: Partial<ConfigOf<D>> };
type ConfigState<M extends ModuleList> = { [D in M[number] as D['key']]: ConfigOf<D> };
type ModuleApiMap<M extends ModuleList> = {
  [D in M[number] as [ApiOf<D>] extends [void] ? never : D['key']]: ApiOf<D>;
};

export interface ModuleHost extends CoreHost {
  // `object` (not Record<string, unknown>) so a TypedModuleHost<M> — whose
  // ConfigState values are specific config interfaces (which lack an index
  // signature and so are NOT assignable to Record<string, unknown>) — is a
  // proper subtype of ModuleHost and can be passed to <Surfer :host>.
  config: Record<string, object>;
  modules: Record<string, unknown>;
  dispose(): void;
}

export type TypedModuleHost<M extends ModuleList> = Omit<CoreHost, 'on'> & {
  config: ConfigState<M>;
  modules: ModuleApiMap<M>;
  dispose(): void;
  on<E extends keyof HostEvents<M>>(
    name: E,
    handler: (payload: HostEvents<M>[E]) => void,
  ): () => void;
};

export const HOST_KEY: InjectionKey<ModuleHost> = Symbol('surferHost');

type BusListener = (name: string, payload?: unknown) => void;

// One raw tap per host built by useSurferHost, keyed by the host object it returns.
const busTaps = new WeakMap<object, (listener: BusListener) => () => void>();

/**
 * Internal, not exported from the package: subscribe one listener to every event on the bus of
 * a host built by useSurferHost. It joins the same ordered listener list as `on()`, so it fires
 * in subscription order with every other listener. Returns undefined for any other host object.
 */
export function tapHostBus(host: object, listener: BusListener): (() => void) | undefined {
  return busTaps.get(host)?.(listener);
}

export function useSurferHost<const M extends ModuleList = []>(
  opts: ReactiveEngineParams & { modules?: M; config?: ConfigInput<M> } = {},
): TypedModuleHost<M> {
  const { modules: moduleList, config: configInput, ...engineParams } = opts;
  // Resolve the (possibly reactive) param entries to plain values. Keys whose
  // resolved value is undefined are omitted so engine defaults apply.
  const paramKeys = Object.keys(engineParams);
  const resolveBase = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const key of paramKeys) {
      const v = toValue((engineParams as Record<string, MaybeRefOrGetter<unknown>>)[key]);
      if (v !== undefined) out[key] = v;
    }
    return out;
  };
  return createHost(resolveBase, moduleList, configInput);
}

/**
 * Internal, not exported from the package: a host with its base params read by one
 * function, and its bus tap handed back rather than registered. <Surfer> builds its own
 * host this way: it passes a function that reads its own props, so it builds no getter
 * per param, and it keeps the tap itself. A host registered in `busTaps` stays alive
 * through every young-generation GC until a full one (a WeakMap's values are kept by a
 * scavenge even when the key is dead), and with it the <Surfer> that tapped its bus.
 */
export function buildHost<const M extends ModuleList = []>(
  resolveBase: () => Record<string, unknown>,
  moduleList?: M,
  configInput?: ConfigInput<M>,
): { host: TypedModuleHost<M>; tap: (listener: BusListener) => () => void } {
  const virtualTranslate = shallowRef(false);
  const effectClasses = shallowRef<string[]>([]);
  const paramOverrides = shallowRef<Partial<EngineParamsInput>>({});
  const effectOverflow = shallowRef<EffectOverflow | null>(null);
  const transitionOwner = shallowRef<string | null>(null);
  const moduleClasses = shallowRef<Readonly<Record<string, ModuleClasses>>>({});
  const enabled = shallowRef(true);
  const reducedMotion = shallowRef(false);

  // paramOverrides are merged LAST so they take precedence over base params. resolveBase
  // (both of its callers) returns a fresh object each call, so the overrides go onto it.
  const resolveParams = (): GroupedParamsInput =>
    Object.assign(resolveBase(), paramOverrides.value) as GroupedParamsInput;

  // The host event bus: one synchronous string-keyed channel. Every emitter (engine bridge,
  // coreEmit, each module's ScopedEmit) calls busEmit; on() subscribers filter by name.
  const listeners = new Set<BusListener>();
  const busEmit = (name: string, payload?: unknown): void => {
    // oxlint-disable-next-line unicorn/no-useless-spread -- spread needed to prevent mutation-during-iteration when handlers unsubscribe
    for (const l of [...listeners]) l(name, payload);
  };
  const on = (name: string, handler: (payload?: unknown) => void): (() => void) => {
    const wrapped = (n: string, p?: unknown): void => {
      if (n === name) handler(p);
    };
    listeners.add(wrapped);
    return () => listeners.delete(wrapped);
  };
  const coreEmit = ((name: string, payload?: unknown) =>
    busEmit(name, payload)) as ScopedEmit<CoreEvents>;

  const wrapperEl = shallowRef<HTMLElement | null>(null);
  // Under virtual the engine follows the strip through a timed move with this (see
  // EngineDeps.liveTranslate). Only the wrapper's own transform carries that position: under
  // virtualTranslate the wrapper is parked and reads 0, which measures nothing.
  const engine: Engine<unknown> = createEngine<unknown>(resolveParams(), {
    liveTranslate: () =>
      virtualTranslate.value
        ? undefined
        : readLiveTranslate(wrapperEl.value, engine.params.direction, engine.params.rtl),
  });
  const containerEl = shallowRef<HTMLElement | null>(null);
  const slideEls = shallowRef<(HTMLElement | null)[]>([]);
  const clickedIndex = shallowRef(-1);
  const clickedSlide = shallowRef<HTMLElement | null>(null);
  const config = reactive<Record<string, Record<string, unknown>>>({});
  const modules: Record<string, unknown> = {};
  const scope = effectScope();

  const core = scope.run(() => {
    const state = useEngine(engine);
    // Bridge the engine's named-event channel into the host bus (one-directional). The engine
    // stays DOM-free; the host owns the unified surface. Torn down with the scope.
    const offEngineBridge = engine.onEvent((name, arg) => busEmit(name, arg));
    onScopeDispose(() => {
      offEngineBridge();
      listeners.clear();
    });
    // Re-apply params to the engine when any reactive entry changes. Not immediate:
    // createEngine already consumed the initial values above. Owned by this scope,
    // so dispose()/scope.stop() tears it down.
    watch(resolveParams, (next) => engine.setParams(next));
    const activeIndex = computed(() => state.value.activeIndex);
    const realIndex = computed(() => state.value.realIndex);
    const count = computed(() => state.value.slides.length);
    const previousIndex = computed(() => state.value.previousIndex);
    const snapIndex = computed(() => state.value.snapIndex);
    const progress = computed(() => state.value.progress);
    const isBeginning = computed(() => state.value.isBeginning);
    const isEnd = computed(() => state.value.isEnd);
    const isLocked = computed(() => state.value.isLocked);
    const translate = computed(() => state.value.translate);
    const animating = computed(() => state.value.animating);
    const swipeDirection = computed(() => state.value.swipeDirection);
    const touches = computed(() => state.value.touches);
    const slides = computed(() => state.value.slides);
    const slidesGrid = computed(() => state.value.slidesGrid);
    const snapGrid = computed(() => state.value.snapGrid);
    const slidesSizesGrid = computed(() => state.value.slidesSizesGrid);
    // The keys before the accessors and the ones after are written here; hostObject puts
    // them around the accessors (see there). Same keys, order and descriptors as the single
    // literal this was.
    const head = {
      engine,
      state,
      activeIndex,
      realIndex,
      count,
      previousIndex,
      snapIndex,
      progress,
      isBeginning,
      isEnd,
      isLocked,
      translate,
      animating,
      swipeDirection,
      touches,
      slides,
      slidesGrid,
      snapGrid,
      slidesSizesGrid,
    } satisfies Partial<HostCore>;
    const tail: Omit<HostCore, keyof typeof head | HostAccessorKey> = {
      goTo: (index, o) => engine.slideTo(index, o),
      next: (o) => engine.slideNext(o),
      prev: (o) => engine.slidePrev(o),
      slideToLoop: (realIndex, o) => engine.slideToLoop(realIndex, o),
      slideToClosest: (o) => engine.slideToClosest(o),
      slideReset: (o) => engine.slideTo(state.value.activeIndex, o),
      // Port of frozen getSwiperTranslate (core/translate/getTranslate.ts): virtualTranslate
      // → canonical stored; cssMode → stored verbatim (frozen quirk: rtl-mirrored space);
      // otherwise the wrapper's LIVE rendered translate — mid-transition this is the
      // interpolated position, not the committed target. No measurement (SSR, unmounted)
      // falls back to the canonical stored value.
      getTranslate: () => {
        const s = state.value;
        const canonicalStored = rtlTranslate(s.layout.rtl, s.layout.direction)
          ? -s.translate
          : s.translate;
        if (virtualTranslate.value) return canonicalStored || 0;
        if (s.layout.cssMode) return s.translate;
        const live = readLiveTranslate(wrapperEl.value, s.layout.direction, s.layout.rtl);
        return (live === undefined ? canonicalStored : live) || 0;
      },
      setTranslate: (t) => engine.setTranslate(t),
      translateTo: (t, speed) => engine.setTranslate(t, { speed }),
      minTranslate: () => minTranslateFn(state.value.snapGrid),
      maxTranslate: () => maxTranslateFn(state.value.snapGrid),
      // engine.setProgress has no speed arg (free-scrub is instant); `speed` ignored.
      setProgress: (progress) => engine.setProgress(progress),
      update: () => engine.recompute(),
      // The kit derives progress / classes / auto-height reactively from the snapshot,
      // so one recompute covers all five frozen update* entry points.
      updateSize: () => engine.recompute(),
      updateSlides: () => engine.recompute(),
      updateProgress: () => engine.recompute(),
      updateSlidesClasses: () => engine.recompute(),
      updateAutoHeight: () => engine.recompute(),
      slidesPerViewDynamic: (view = 'current', exact = false) => {
        const s = state.value;
        return slidesPerViewDynamicFn(view, exact, {
          slidesPerView: s.layout.slidesPerView,
          centeredSlides: s.layout.centeredSlides,
          slidesGrid: s.slidesGrid,
          slidesSizesGrid: s.slidesSizesGrid,
          containerSize: s.size,
          activeIndex: s.activeIndex,
        });
      },
      setGrabCursor: () => {
        if (wrapperEl.value) wrapperEl.value.style.cursor = 'grab';
      },
      unsetGrabCursor: () => {
        if (wrapperEl.value) wrapperEl.value.style.cursor = '';
      },
      changeDirection: (direction) => {
        const next =
          direction ?? (state.value.layout.direction === 'horizontal' ? 'vertical' : 'horizontal');
        paramOverrides.value = { ...paramOverrides.value, direction: next };
      },
      enabled,
      enable: () => {
        enabled.value = true;
      },
      disable: () => {
        enabled.value = false;
      },
      reducedMotion,
      containerEl,
      wrapperEl,
      slideEls,
      clickedIndex,
      clickedSlide,
      virtualTranslate,
      transitionOwner,
      moduleClasses,
      effectClasses,
      paramOverrides,
      effectOverflow,
      on,
      coreEmit,
      config,
      modules,
      dispose: () => scope.stop(),
    };
    const c: HostCore = hostObject(head, engine, containerEl, tail);
    for (const m of moduleList ?? NO_MODULES) {
      config[m.key] = { ...(configInput as Record<string, object> | undefined)?.[m.key] };
      if (m.setup) {
        modules[m.key] = m.setup({
          host: c,
          // oxlint-disable-next-line typescript/no-explicit-any -- reactive child proxy typed via ConfigState at the public boundary.
          config: config[m.key] as any,
          // Each module's emitter is name/payload-scoped to its own Events at the type level;
          // at runtime every scoped emitter funnels into the same busEmit.
          emit: coreEmit as unknown as ScopedEmit<object>,
        });
      }
    }
    return c;
  })!;

  if (getCurrentScope()) onScopeDispose(() => scope.stop());

  // The modules' host is the public host: same object, same key order as the copy it replaces.
  const host = core as unknown as TypedModuleHost<M>;
  const tap = (listener: BusListener): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return { host, tap };
}

/**
 * Internal, not exported from the package: the host behind useSurferHost, with its base
 * params read by one function. Its bus tap is registered for tapHostBus.
 */
export function createHost<const M extends ModuleList = []>(
  resolveBase: () => Record<string, unknown>,
  moduleList?: M,
  configInput?: ConfigInput<M>,
): TypedModuleHost<M> {
  const { host, tap } = buildHost(resolveBase, moduleList, configInput);
  busTaps.set(host, tap);
  return host;
}

type HostCore = CoreHost & Pick<ModuleHost, 'config' | 'modules' | 'dispose'>;
type HostAccessorKey = 'params' | 'width' | 'height';

/**
 * The host object: `head`'s keys, the `params` / `width` / `height` accessors, then
 * `tail`'s keys. Made out here so each getter's closure holds only what it reads: `head`,
 * `engine` and `tail` are never closed over, so they stay out of it.
 *
 * Why: V8 allocates the record behind every accessor property in the old generation, and
 * a young-generation GC keeps alive everything an old object points to. A getter closed
 * over createHost's scope would keep the host, its engine, every bus listener and the
 * <Surfer> they reach alive until the next full GC, long after they were dropped. On a
 * server that is every <Surfer> of every past render, promoted on each scavenge.
 *
 * `params` reads through the engine's own `params` getter (taken once here), which holds
 * only the engine's small state cell. Holding the engine object itself would hold
 * everything again, through its methods' scope.
 *
 * The result is what one literal in createHost made: same keys in the same order, the
 * accessors getter-only, enumerable, configurable, a fresh function per host, named
 * `get params` etc.
 */
function hostObject<H extends object, Tl extends object>(
  head: H,
  engine: Engine<unknown>,
  containerEl: ShallowRef<HTMLElement | null>,
  tail: Tl,
): H & Pick<CoreHost, HostAccessorKey> & Tl {
  // oxlint-disable-next-line typescript/unbound-method -- the engine's getter reads its state cell, never `this`; binding it to the engine would hold the engine again.
  const engineParams = Object.getOwnPropertyDescriptor(engine, 'params')?.get as () => EngineParams;
  return {
    ...head,
    get params() {
      return engineParams();
    },
    get width() {
      return containerEl.value?.clientWidth ?? 0;
    },
    get height() {
      return containerEl.value?.clientHeight ?? 0;
    },
    ...tail,
  };
}

/** Inject the provided host. For <Item> and module components. */
export function injectHost(): ModuleHost {
  const host = inject(HOST_KEY);
  if (!host) throw new Error('Must be used inside a <Surfer>');
  return host;
}

/** Ergonomic public alias for injectHost(): grab the live host (state, methods, events)
 * from anywhere inside a <Surfer> subtree. The Vue-native analog of Surfer's useSurfer(). */
export const useSurfer = injectHost;
