import type { VirtualWindow } from './virtual';

/** Raw consumer-supplied params (all optional); normalized by `normalizeParams`. */
export interface EngineParamsInput {
  slidesPerView?: number | 'auto';
  direction?: 'horizontal' | 'vertical';
  rtl?: boolean;
  loop?: boolean;
  rewind?: boolean;
  loopAdditionalSlides?: number;
  virtual?: boolean;
  addSlidesBefore?: number;
  addSlidesAfter?: number;
  /**
   * For `slidesPerView: 'auto'` + `virtual` only: the estimated number of slides the
   * consumer expects to be visible, used as the virtual window's slidesPerView until the
   * slides are measured (the server and the first client render have no measurement).
   * After that the window counts the slides that fit. 0 = fall back to 1.
   */
  virtualAutoSlidesPerView?: number;
  spaceBetween?: number;
  speed?: number;
  /**
   * CSS timing function for every transition the engine drives — the curve to the
   * `speed` it already reports. Empty (the default) leaves it to the stylesheet, which
   * is where the `--v-surfer-*-transition-timing-function` vars live. Any timing
   * function will do: `'ease-out'`, `'cubic-bezier(0.05, 0.9, 0.1, 1)'`, `'steps(4)'`.
   * The engine never interprets it; it travels with the duration to whoever renders.
   */
  easing?: string;
  initialSlide?: number;
  slidesPerGroup?: number;
  slidesPerGroupSkip?: number;
  slidesPerGroupAuto?: boolean;
  centeredSlides?: boolean;
  centerInsufficientSlides?: boolean;
  centeredSlidesBounds?: boolean;
  loopPreventsSliding?: boolean;
  roundLengths?: boolean;
  autoHeight?: boolean;
  freeMode?: boolean;
  freeModeMomentum?: boolean;
  freeModeMomentumRatio?: number;
  freeModeMomentumVelocityRatio?: number;
  freeModeMomentumBounce?: boolean;
  freeModeMomentumBounceRatio?: number;
  freeModeSticky?: boolean;
  freeModeMinimumVelocity?: number;
  normalizeSlideIndex?: boolean;
  allowTouchMove?: boolean;
  allowSlideNext?: boolean;
  allowSlidePrev?: boolean;
  simulateTouch?: boolean;
  touchRatio?: number;
  touchAngle?: number;
  touchReleaseOnEdges?: boolean;
  threshold?: number;
  resistance?: boolean;
  resistanceRatio?: number;
  followFinger?: boolean;
  shortSwipes?: boolean;
  longSwipes?: boolean;
  longSwipesMs?: number;
  longSwipesRatio?: number;
  oneWayMovement?: boolean;
  cssMode?: boolean;
  /** Responsive overrides keyed by min-width px ("640") or height-ratio ("@0.75"). */
  breakpoints?: { [key: string]: BreakpointParams };
}

/** One-level-nested group inputs — collapsed to the flat fields by `flattenGroups`. */
export interface LoopInput {
  enabled?: boolean;
  /**
   * Extra REAL slides kept in the loop rotation buffer (frozen `loopAdditionalSlides`).
   * Draws from the existing slide set — it does not duplicate slides — so every extra
   * buffer slide RAISES the minimum slide count loop mode needs (≈ visible + buffer).
   */
  additionalSlides?: number;
  preventsSliding?: boolean;
}
export interface FreeModeInput {
  enabled?: boolean;
  momentum?: boolean;
  momentumRatio?: number;
  momentumVelocityRatio?: number;
  momentumBounce?: boolean;
  momentumBounceRatio?: number;
  sticky?: boolean;
  minimumVelocity?: number;
}
export interface VirtualInput {
  enabled?: boolean;
  addSlidesBefore?: number;
  addSlidesAfter?: number;
  autoSlidesPerView?: number;
}
export interface CenteredInput {
  enabled?: boolean;
  insufficientSlides?: boolean;
  bounds?: boolean;
}
export interface GroupInput {
  perGroup?: number;
  skip?: number;
  auto?: boolean;
}
export interface TouchInput {
  allow?: boolean;
  simulate?: boolean;
  ratio?: number;
  angle?: number;
  releaseOnEdges?: boolean;
  threshold?: number;
  followFinger?: boolean;
}

/**
 * The public param input: the flat `EngineParamsInput` plus one-level-nested group
 * sugar (loop/freeMode/virtual/centered/group/touch). `flattenGroups` collapses the
 * nested groups to the flat fields before normalization, so the engine's hot path only
 * ever reads the flat, fully-resolved `EngineParams`. Flat fields and nested groups can
 * be mixed; an explicit flat field wins over a nested-derived one. A group given as a
 * bare `boolean` (or `{}`) is the `enabled` shorthand.
 */
export type GroupedParamsInput = Omit<EngineParamsInput, 'loop' | 'freeMode' | 'virtual'> & {
  loop?: boolean | LoopInput;
  freeMode?: boolean | FreeModeInput;
  virtual?: boolean | VirtualInput;
  centered?: boolean | CenteredInput;
  group?: GroupInput;
  touch?: TouchInput;
};

/** A breakpoint's overrides — flat layout params only; loop/direction/breakpoints excluded. */
export type BreakpointParams = Omit<
  Partial<EngineParamsInput>,
  'loop' | 'direction' | 'breakpoints'
>;

/** Fully-resolved params (every field present). `breakpoints` is layered separately, not a resolved field. */
export type EngineParams = Required<Omit<EngineParamsInput, 'breakpoints'>>;

/** A consumer slide: arbitrary data plus an optional stable id. */
export interface SlideInput<T> {
  id?: string;
  data: T;
}

/** A slide handed back to the consumer, annotated with computed state. */
export interface ComputedSlide<T> {
  data: T;
  index: number;
  realIndex: number;
  size: number;
  offset: number;
  progress: number;
  isActive: boolean;
  isPrev: boolean;
  isNext: boolean;
  isVisible: boolean;
  isFullyVisible: boolean;
}

/** The immutable snapshot consumers read. */
export interface EngineState<T> {
  translate: number;
  transitionDuration: number;
  /**
   * The timing function this transition asked for — `easing` (per call, else the param).
   * Empty means unspecified: assign it as-is and the stylesheet decides.
   */
  transitionTimingFunction: string;
  activeIndex: number;
  realIndex: number;
  /** The activeIndex value from before the most recent change (= frozen surfer.previousIndex). */
  previousIndex: number;
  progress: number;
  /**
   * Continuous loop progress (= frozen `surfer.progressLoop`). Unlike `progress`,
   * it does not reset when a loop wrap repositions the translate. Equals `progress`
   * when `loop` is off.
   */
  progressLoop: number;
  /** Render window when `virtual` is enabled (frozen `surfer.virtual`); null otherwise. */
  virtual: VirtualWindow | null;
  /**
   * cssMode only: the absolute target translate a programmatic move wants the
   * adapter to scroll to (speed 0 = jump, >0 = smooth). Non-null ONLY on the
   * snapshot emitted by that move; null on every other snapshot (incl. scroll
   * feedback) so the adapter scrolls once per move and a scroll echo never re-fires.
   */
  scrollSnapTarget: { translate: number; speed: number } | null;
  /**
   * cssMode + centeredSlides only: the centered scroll offsets (frozen
   * --v-surfer-centered-offset-before/after) for the adapter's CSS vars. Null otherwise.
   */
  cssModeCenteredOffset: { before: number; after: number } | null;
  /**
   * Resolved param flags consumers derive UI from (container classes via addClasses,
   * plus navigation enable/disable). Carries no measurement, so it is correct before
   * geometry (SSR-safe). `loop`/`rewind` let nav modules stay enabled under loop even
   * when isBeginning/isEnd are true (frozen navigation returns early under loop).
   */
  layout: {
    direction: 'horizontal' | 'vertical';
    rtl: boolean;
    cssMode: boolean;
    centeredSlides: boolean;
    freeMode: boolean;
    virtual: boolean;
    loop: boolean;
    rewind: boolean;
    autoHeight: boolean;
    slidesPerView: number | 'auto';
  };
  /** Container size along the active axis (= frozen `surfer.size`). 0 before measurement. */
  size: number;
  /** Total content size along the active axis (= frozen `surfer.virtualSize`). 0 before measurement. */
  virtualSize: number;
  isBeginning: boolean;
  isEnd: boolean;
  touching: boolean;
  /** True while a `speed > 0` slide transition is in flight (= frozen `surfer.animating`). */
  animating: boolean;
  /** False after a drag that actually translated, until the next pointerStart (= frozen `surfer.allowClick`). Consumed by preventClicks. */
  allowClick: boolean;
  /** The engine `translate` captured at the most recent pointerStart (0 before any drag). Used by the cards effect. */
  startTranslate: number;
  /** snapGrid index nearest the current translate (= frozen surfer.snapIndex). */
  snapIndex: number;
  /** Direction of the last drag; persists until the next pointerStart (= frozen surfer.swipeDirection). */
  swipeDirection: 'prev' | 'next' | undefined;
  /** Live pointer coordinates of the current/last gesture (= frozen surfer.touches subset). */
  touches: { startX: number; startY: number; currentX: number; currentY: number; diff: number };
  /** Content fits — snapGrid has <=1 stop (kit lock proxy; = frozen surfer.isLocked). */
  isLocked: boolean;
  /** Active breakpoint key (= frozen surfer.currentBreakpoint); undefined when none applies. */
  breakpoint: string | undefined;
  slidesSizesGrid: number[];
  slidesGrid: number[];
  snapGrid: number[];
  slides: ComputedSlide<T>[];
}

/** A single pointer sample forwarded by the consumer. */
export interface PointerSample {
  x: number;
  y: number;
  time: number;
}

export interface EngineDeps {
  /**
   * Defer a loop wrap's *final* commit so the reposition baseline paints first.
   * Production default is a double `requestAnimationFrame`; tests inject a
   * synchronous flush (`fn => fn()`) to keep assertions deterministic.
   */
  scheduler?: (fn: () => void) => void;
  /**
   * Where the strip is on screen right now, in the engine's canonical sign (the wrapper's
   * live transform, rtl un-mirrored), or `undefined` when that cannot be read. Under
   * `virtual`, a timed move commits the target translate at once while the strip animates
   * there from where it was; with this reader the render window follows the strip, one read
   * a frame, so the slides it passes are drawn. Without it the window moves to the target
   * at once, as frozen's does, and a far move shows nothing until the strip gets there.
   */
  liveTranslate?: () => number | undefined;
  /** Frame source for that following. Default `requestAnimationFrame`; tests inject one. */
  frame?: (fn: () => void) => void;
}

/** The headless engine: pushed-in commands/measurements, snapshot + subscribe out. */
export interface Engine<T> {
  setSlides(slides: SlideInput<T>[]): void;
  /**
   * Push container size and (for slidesPerView:'auto') per-slide sizes. `sizes` is
   * keyed by REAL slide index (sizes[realIndex] = size), NOT layout position — the
   * engine reorders it through the current loop order internally.
   *
   * Under `virtual`, only the rendered slides can be measured: leave the others
   * `undefined`. Such a slide keeps the size last measured for it (while the container
   * size and the slides stay the same), or else takes the average of the measured ones.
   */
  setGeometry(geometry: { containerSize: number; sizes?: ReadonlyArray<number | undefined> }): void;
  setParams(params: GroupedParamsInput): void;
  setBreakpointDimensions(dims: { width: number; height?: number }): void;
  insertSlides(at: number, slides: SlideInput<T> | SlideInput<T>[]): void;
  removeSlides(indexes: number | number[]): void;
  clearSlides(): void;
  appendSlide(slides: SlideInput<T> | SlideInput<T>[]): void;
  prependSlide(slides: SlideInput<T> | SlideInput<T>[]): void;
  addSlide(index: number, slides: SlideInput<T> | SlideInput<T>[]): void;
  removeSlide(indexes: number | number[]): void;
  removeAllSlides(): void;
  slideTo(index: number, opts?: { speed?: number; runCallbacks?: boolean; easing?: string }): void;
  slideNext(opts?: { speed?: number; easing?: string }): void;
  slidePrev(opts?: { speed?: number; easing?: string }): void;
  slideToLoop(realIndex: number, opts?: { speed?: number; easing?: string }): void;
  /**
   * Rotate the loop under the CURRENT free position, preserving what is on screen, and
   * return the translate delta it rebased by — or `null` when no rotation is due (so a
   * frame driver can simply ask every frame).
   *
   * `slideTo` resolves an index against the snap grid, so it clamps at the strip's end and
   * one move can never span a revolution. This is the seam that makes unbounded travel
   * possible — the same rotation a drag performs, which is why a finger can spin a looped
   * strip forever. Built for a spin: the position between two snaps survives the wrap,
   * where a `slideTo`-driven rotation would reposition onto the nearest snap.
   */
  loopWrap(direction: 'next' | 'prev'): { translateDelta: number } | null;
  /** Free-scrub to a logical progress fraction (0 = beginning, 1 = end); no snap, no transition. */
  setProgress(progress: number): void;
  /**
   * Re-run geometry from the engine's cached container size / slide sizes / params and
   * commit a fresh snapshot — the DOM-free analog of frozen `surfer.update()` /
   * `updateSlides()` / `updateSize()`. No DOM measurement happens here; the kit's
   * ResizeObserver feeds real size changes via setGeometry.
   */
  recompute(): void;
  /**
   * Set an absolute translate (verbatim, NOT clamped — matching frozen's slave
   * setTranslate, which the controller calls without clamping so the slave can
   * follow a master into drag-overshoot) with an optional transition duration,
   * recompute activeIndex, and commit/emit. Used by the controller link.
   */
  setTranslate(translate: number, opts?: { speed?: number; easing?: string }): void;
  /** Snap the current (possibly free) position to the closest slide. `threshold` overrides the frozen 0.5 rule. */
  slideToClosest(opts?: {
    speed?: number;
    runCallbacks?: boolean;
    threshold?: number;
    easing?: string;
  }): void;
  /**
   * Begin a drag. `opts.liveTranslate` is the wrapper's LIVE rendered translate in the
   * engine's canonical sign (the DOM layer reads the computed transform and un-mirrors
   * rtl). When it differs from the committed translate mid-flight — a slide transition
   * or a freeMode momentum glide — the engine stops the strip right there (grab-to-stop);
   * a release without a real move then settles to the closest snap.
   */
  pointerStart(sample: PointerSample, opts?: { liveTranslate?: number }): void;
  pointerMove(sample: PointerSample): { moved: boolean; scrolling: boolean };
  pointerEnd(sample: PointerSample): void;
  onTransitionEnd(): void;
  readonly state: EngineState<T>;
  /** The fully-resolved params currently in effect (= frozen surfer.params). */
  readonly params: EngineParams;
  /**
   * True while a loop wrap's deferred final commit is still scheduled — between a
   * wrapping slideNext/slidePrev returning and the scheduler settling it. That settle
   * commit is a continuation of the nav call, not new (external) navigation.
   */
  readonly hasPendingWrap: boolean;
  subscribe(listener: (state: EngineState<T>) => void): () => void;
  /** Named-event channel (frozen-ported events). Returns an unsubscribe fn. */
  onEvent(listener: (name: string, arg?: number) => void): () => void;
  destroy(): void;
}
