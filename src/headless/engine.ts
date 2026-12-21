import type {
  Engine,
  EngineDeps,
  EngineParams,
  EngineState,
  GroupedParamsInput,
  PointerSample,
  SlideInput,
} from './types';
import { normalizeParams } from './params';
import { computeGeometry } from './slides-geometry';
import { minTranslate, maxTranslate } from './translate';
import { computeProgress, computeLoopProgress, activeIndexByTranslate } from './active-index';
import { freeModeRelease, type FreeModeInput } from './free-mode';
import { computeSlideFlags } from './slide-state';
import { slidesPerViewDynamic } from './slides-per-view-dynamic';
import { resolveSlideTo, resolveSlidePrev } from './slide-to';
import {
  createGestureState,
  gestureStart,
  gestureMove,
  gestureEnd,
  type GestureEnv,
} from './gestures';
import { createStore } from './state';
import { rtlTranslate } from './direction';
import { computeLoopFix, loopSupported, loopedSlidesCount, slideToLoopTarget } from './loop';
import { resolveBreakpoint, mergeBreakpointParams } from './breakpoints';
import type { BreakpointParams } from './types';
import { closestSlideIndex } from './slide-to-closest';
import { virtualWindow, type VirtualWindow } from './virtual';
import { diffEvents, snapIndexOf } from './events';

export function createEngine<T>(
  paramsInput: GroupedParamsInput = {},
  deps: EngineDeps = {},
): Engine<T> {
  const { breakpoints: bpInit, ...baseInit } = paramsInput;
  let baseParams: GroupedParamsInput = baseInit;
  let breakpoints: Record<string, BreakpointParams> | undefined = bpInit;
  let currentBreakpoint: string | undefined = undefined;
  let currentDims: { width: number; height?: number } | null = null;
  let params: EngineParams = normalizeParams(baseParams);
  let containerSize = 0;
  let slides: SlideInput<T>[] = [];
  let loopOrder: number[] = [];
  let loopInsufficientWarned = false;

  let translate = 0;
  let transitionDuration = 0;
  // Travels with transitionDuration: the CSS timing function this transition asked for.
  // '' = unspecified, so the renderer assigns it verbatim and the stylesheet decides.
  let transitionEasing = '';
  let activeIndex = params.initialSlide;
  let previousIndex = 0;
  let touching = false;
  let animating = false;
  let allowClick = true;
  let startTranslate = 0;
  let lastTransitionDir: 'next' | 'prev' | 'reset' | null = null;
  // The current gesture began by catching a mid-flight strip (grab-to-stop). A release
  // without a real move must settle to the closest snap instead of stranding mid-position.
  let grabbedMidTransition = false;
  // Under virtual, a timed move commits the target translate at once while the strip
  // animates there from where it was, and the window is the target's. When that window does
  // not hold what is on screen (a far move), `flightWindow` replaces it until the strip lands.
  // `flightAt` is where the strip is (each frame's live reading). See beginFlight.
  let flying = false;
  let flightWindow: VirtualWindow | undefined;
  let flightAt = 0;
  let following = false;
  const frame =
    deps.frame ?? (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : undefined);

  // Per-slide measured sizes for slidesPerView:'auto', keyed by REAL slide index
  // (measuredSizes[realIndex] = that slide's size). rebuildGrid() maps it through
  // loopOrder so loop rotation never mis-aligns sizes. Numeric slidesPerView ignores it.
  // Under virtual only the rendered window is measured, so this is sparse: it keeps each
  // slide's last measured size until the container size or the slides change, and
  // `sizesKnown` says whether it holds any (see autoSizes).
  let measuredSizes: (number | undefined)[] = [];
  let sizesKnown = false;
  // The index the last slideTo asked for and the translate it resolved to. Under virtual +
  // 'auto' a move to slides never rendered is resolved on estimated sizes; when their real
  // sizes arrive and nothing has moved the strip since, the move is resolved again on them
  // (see setGeometry), so it lands where it would have with every size known.
  let slideToRequest: { index: number; translate: number } | null = null;
  let slidesSizesGrid: number[] = [];
  let slidesGrid: number[] = [0];
  let snapGrid: number[] = [0];
  let offsetsGrid: number[] = [0];
  let virtualSize = 0;

  let pendingBounce: { afterBouncePosition: number; settleSpeed: number } | null = null;
  let scrollSnapTargetPending: { translate: number; speed: number } | null = null;
  let cssModeCenteredOffset: { before: number; after: number } | null = null;

  const gesture = createGestureState();

  const defaultScheduler = (fn: () => void): void => {
    if (typeof requestAnimationFrame === 'function') {
      // Two frames: the reposition paints on the first, the final transitions on the next.
      requestAnimationFrame(() => requestAnimationFrame(fn));
    } else {
      fn();
    }
  };
  const scheduler = deps.scheduler ?? defaultScheduler;

  // A loop wrap commits the reposition inline, then defers the final commit so the
  // baseline paints first. `wrapGen` invalidates a scheduled final if a newer nav
  // (or a flush) supersedes it; `flushPending` settles an in-flight wrap synchronously
  // before any new nav so rapid clicks can't strand it. The pending final lives in
  // `live.pendingFinal` (declared with the store below), where `hasPendingWrap` reads it.
  let wrapGen = 0;
  function scheduleFinal(fn: () => void): void {
    const gen = ++wrapGen;
    live.pendingFinal = fn;
    scheduler(() => {
      if (gen === wrapGen) {
        live.pendingFinal = null;
        fn();
      }
    });
  }
  function flushPending(): void {
    if (live.pendingFinal) {
      wrapGen += 1; // invalidate the already-scheduled callback
      const fn = live.pendingFinal;
      live.pendingFinal = null;
      fn();
    }
  }

  // The render window under `virtual`, built around the slide the strip is really at.
  function computeVirtualWindow(): VirtualWindow | null {
    if (!params.virtual) return null;
    // Mid-drag the stored activeIndex is frozen (it only advances on release), but the window
    // must follow the live translate or the rendered slides scroll off-screen and the viewport
    // goes blank. Mirrors frozen's virtual.update(), which calls updateActiveIndex() on every
    // setTranslate. At rest translate is snapped to -slidesGrid[activeIndex], so this equals
    // activeIndex. Mid-flight, see beginFlight.
    if (touching && slidesGrid.length > 0) {
      return windowAround(activeIndexByTranslate(translate, slidesGrid, params));
    }
    return flightWindow ?? windowAround(activeIndex);
  }

  function windowAround(index: number): VirtualWindow {
    return virtualWindow({
      activeIndex: index,
      slidesGrid,
      slidesLength: loopOrder.length,
      // 'auto' has no numeric slidesPerView for the window math. Frozen's virtual
      // module forces every slide to one fixed size (slidesPerViewAutoSlideSize) and
      // divides the container by it; here the slides keep their css sizes, and the
      // window counts the ones that fit, or uses the consumer's estimate before anything
      // is measured (incl. SSR). See virtualAutoSlidesPerView.
      slidesPerView:
        typeof params.slidesPerView === 'number'
          ? params.slidesPerView
          : virtualAutoSlidesPerView(index),
      slidesPerGroup: params.slidesPerGroup,
      centeredSlides: params.centeredSlides,
      loop: params.loop,
      addSlidesBefore: params.addSlidesBefore,
      addSlidesAfter: params.addSlidesAfter,
    });
  }

  // A timed move has just committed: the strip animates from `from` to `translate` over
  // `duration` ms. The target's window holds the start of a short move, and then nothing
  // changes. A far one would show nothing until the strip got there, so when the renderer can
  // say where the strip is (deps.liveTranslate), follow it each frame and render what it shows.
  function beginFlight(from: number, duration: number): void {
    if (!(duration > 0) || from === translate || !params.virtual || params.cssMode) return;
    if (!frame || slidesGrid.length === 0) return;
    // A move that starts mid-flight goes on from the last live reading: where the strip is.
    if (!flying) {
      // Short: the target's window holds the whole way, as it did before following existed.
      const way = spanOnScreen(from, translate);
      if (way === null || holds(windowAround(activeIndex), way)) return;
      if (deps.liveTranslate?.() === undefined) return;
      flightAt = from;
    }
    flying = true;
    placeFlightWindow();
    if (following) return;
    following = true;
    const step = (): void => {
      if (flying) {
        const live = deps.liveTranslate?.();
        if (live === undefined || Math.abs(live - translate) < 0.5) {
          // Unreadable, or landed: the target's window.
          flying = false;
          flightWindow = undefined;
        } else {
          flightAt = live;
          placeFlightWindow();
        }
        const shown = store.get().virtual;
        const next = computeVirtualWindow();
        if (!shown || !next || shown.from !== next.from || shown.to !== next.to) commit();
      }
      if (flying) frame(step);
      else following = false;
    };
    frame(step);
  }

  // The window that holds the slides on screen now and up to a container further toward the
  // target. What is drawn this frame can be shown later than the strip's position says: the
  // compositor runs a transform transition ahead of a busy main thread, and some browsers
  // step a transition every other frame. In order of preference: the target's own window
  // (what the move renders without following), the window already shown, a new one.
  function placeFlightWindow(): void {
    const ahead =
      flightAt + Math.max(-containerSize, Math.min(containerSize, translate - flightAt));
    const need = spanOnScreen(flightAt, ahead);
    if (need === null || holds(windowAround(activeIndex), need)) {
      flightWindow = undefined;
      return;
    }
    const shown = store.get().virtual;
    if (shown && holds(shown, need)) {
      flightWindow = shown;
      return;
    }
    const a = windowAround(activeIndexByTranslate(flightAt, slidesGrid, params));
    const b = windowAround(activeIndexByTranslate(ahead, slidesGrid, params));
    const first = a.from <= b.from ? a : b;
    flightWindow = { from: first.from, to: Math.max(a.to, b.to), offset: first.offset };
  }

  // The first and last slide (layout positions) on screen with the strip at either translate.
  function spanOnScreen(t1: number, t2: number): [number, number] | null {
    const n = offsetsGrid.length;
    // Slide i is on screen at translate t when offset + size > -t and offset < containerSize - t.
    const lo = -Math.max(t1, t2);
    const hi = containerSize - Math.min(t1, t2);
    let left = 0;
    let right = n;
    while (left < right) {
      const mid = (left + right) >> 1;
      if ((offsetsGrid[mid] ?? 0) + (slidesSizesGrid[mid] ?? 0) > lo) right = mid;
      else left = mid + 1;
    }
    let last = left - 1;
    while (last + 1 < n && (offsetsGrid[last + 1] ?? 0) < hi) last += 1;
    return last < left ? null : [left, last];
  }

  // Whether `w`, as the renderer clamps it, draws every slide of `span`.
  function holds(w: VirtualWindow, span: [number, number]): boolean {
    return Math.max(0, w.from) <= span[0] && Math.min(loopOrder.length - 1, w.to) >= span[1];
  }

  function buildSnapshot(): EngineState<T> {
    const { progress, isBeginning, isEnd } = computeProgress(translate, snapGrid);
    const progressLoop = params.loop
      ? computeLoopProgress(translate, slidesGrid, loopOrder, slides.length)
      : progress;
    // In centered mode the wrapper starts pushed right so slide 0 centers; that
    // origin (minTranslate) shifts every slide's progress. Zero when not centered.
    const centeredOrigin = params.centeredSlides ? minTranslate(snapGrid) : 0;
    const { spaceBetween } = params;
    // One scratch input for every slide: computeSlideFlags destructures it synchronously
    // and never retains it.
    const flagsInput = { index: 0, offset: 0, size: 0, translate, containerSize, activeIndex };
    const computedSlides = loopOrder.map((realIdx, pos) => {
      const offset = offsetsGrid[pos] ?? 0;
      const size = slidesSizesGrid[pos] ?? 0;
      const denom = size + spaceBetween;
      flagsInput.index = pos;
      flagsInput.offset = offset;
      flagsInput.size = size;
      const flags = computeSlideFlags(flagsInput);
      return {
        data: slides[realIdx]!.data,
        index: pos,
        realIndex: realIdx,
        isActive: flags.isActive,
        isPrev: flags.isPrev,
        isNext: flags.isNext,
        isVisible: flags.isVisible,
        isFullyVisible: flags.isFullyVisible,
        size,
        offset,
        progress: denom === 0 ? 0 : (-translate + centeredOrigin - offset) / denom,
      };
    });
    const virtual = computeVirtualWindow();
    const snapshotTranslate = rtlTranslate(params.rtl, params.direction)
      ? -translate || 0
      : translate;
    return {
      translate: snapshotTranslate,
      transitionDuration,
      transitionTimingFunction: transitionEasing,
      activeIndex,
      realIndex: loopOrder[activeIndex] ?? activeIndex,
      previousIndex,
      progress,
      progressLoop,
      size: containerSize,
      virtualSize,
      isBeginning,
      isEnd,
      touching,
      animating,
      allowClick,
      startTranslate,
      snapIndex: snapIndexOf(snapGrid, translate), // the engine's own translate: rtl mirrors only the snapshot's
      swipeDirection: gesture.swipeDirection,
      touches: {
        startX: gesture.startX,
        startY: gesture.startY,
        currentX: gesture.currentX,
        currentY: gesture.currentY,
        diff: gesture.diff,
      },
      isLocked: snapGrid.length <= 1,
      breakpoint: currentBreakpoint,
      slidesSizesGrid,
      slidesGrid,
      snapGrid,
      slides: computedSlides,
      virtual,
      scrollSnapTarget: scrollSnapTargetPending,
      cssModeCenteredOffset,
      layout: {
        direction: params.direction,
        rtl: params.rtl,
        cssMode: params.cssMode,
        centeredSlides: params.centeredSlides,
        freeMode: params.freeMode,
        virtual: params.virtual,
        loop: params.loop,
        rewind: params.rewind,
        autoHeight: params.autoHeight,
        slidesPerView: params.slidesPerView,
      },
    };
  }

  const store = createStore<T>(buildSnapshot());
  // What the state / params / hasPendingWrap accessors read (see engineObject). `state`
  // is the object the store holds (Object.freeze freezes in place), set before the store
  // notifies; `params` follows every assignment to the `params` variable.
  const live: EngineLive<T> = { state: store.get(), params, pendingFinal: null };
  const eventListeners = new Set<(name: string, arg?: number) => void>();
  const emitEvent = (name: string, arg?: number): void => {
    for (const l of eventListeners) l(name, arg);
  };
  let lastEmitted: EngineState<T> | null = null;
  let suppressDiff = false;
  const commit = (): void => {
    // Not in flight: a drag (whose translate is live), or no transition left to watch.
    if (touching || transitionDuration === 0) {
      flying = false;
      flightWindow = undefined;
    }
    const snap = buildSnapshot();
    live.state = snap;
    store.set(snap);
    const prev = lastEmitted;
    lastEmitted = snap;
    if (!suppressDiff) for (const ev of diffEvents(prev, snap)) emitEvent(ev.name, ev.arg);
  };

  // Rebuild the geometry grids only (NO active/translate re-snap). Called both from
  // recompute() and directly after a loop reorder, where the caller's applySlideTo
  // does the snap. For 'auto', measuredSizes is keyed by real slide index, so reorder
  // it to layout positions via loopOrder; numeric slidesPerView ignores sizes.
  function rebuildGrid(): void {
    cssModeCenteredOffset = null;
    if (containerSize > 0 && slides.length > 0) {
      const orderedSizes = params.slidesPerView === 'auto' ? autoSizes() : undefined;
      const g = computeGeometry(slides.length, containerSize, params, orderedSizes);
      slidesSizesGrid = g.slidesSizesGrid;
      slidesGrid = g.slidesGrid;
      snapGrid = g.snapGrid;
      offsetsGrid = g.offsetsGrid;
      virtualSize = g.virtualSize;
      // Port of updateSlides.ts centered+cssMode: shift grids to origin and expose
      // the centered offsets for the adapter's CSS vars.
      if (params.cssMode && params.centeredSlides && slidesSizesGrid.length > 0) {
        const before = -snapGrid[0];
        const after = containerSize / 2 - slidesSizesGrid[slidesSizesGrid.length - 1] / 2;
        const addSnap = -snapGrid[0];
        const addSlides = -slidesGrid[0];
        snapGrid = snapGrid.map((v) => v + addSnap);
        slidesGrid = slidesGrid.map((v) => v + addSlides);
        cssModeCenteredOffset = { before, after };
      }
    } else {
      slidesSizesGrid = [];
      slidesGrid = [];
      snapGrid = [0];
      offsetsGrid = [0];
      virtualSize = 0;
    }
  }

  // 'auto' sizes in layout order. Not virtual: every slide is rendered and measured, and a
  // missing size counts as 0. Virtual: only the rendered window is measured, so a slide with
  // no size of its own takes the average of the measured ones. That is exact when the slides
  // share a width, as they do when it comes from the CSS (px, vw, container units), and
  // an estimate otherwise until the slide is rendered and measured.
  function autoSizes(): number[] {
    if (!params.virtual) return loopOrder.map((realIdx) => measuredSizes[realIdx] ?? 0);
    let sum = 0;
    let known = 0;
    for (const size of measuredSizes) {
      if (size !== undefined) {
        sum += size;
        known += 1;
      }
    }
    const fill = known > 0 ? sum / known : 0;
    return loopOrder.map((realIdx) => measuredSizes[realIdx] ?? fill);
  }

  // Under virtual + 'auto', sizes are kept per slide (see measuredSizes); a new set of
  // slides shifts or replaces the real indices they are keyed by.
  function forgetVirtualSizes(): void {
    if (params.virtual && params.slidesPerView === 'auto') {
      measuredSizes = [];
      sizesKnown = false;
    }
  }

  // The virtual window's slidesPerView for 'auto', which has no number. Once slides are
  // measured: how many fit in the container from the window's active slide. Before that (the
  // server, the first client render): the consumer's estimate.
  function virtualAutoSlidesPerView(at: number): number {
    if (!sizesKnown || containerSize <= 0 || slidesGrid.length === 0) {
      return params.virtualAutoSlidesPerView || 1;
    }
    if (params.centeredSlides) {
      // The active slide sits mid-container and the window spans floor(spv / 2) slides on each
      // side of it, so count the slides in view on its busier side: near either end of the
      // strip one side has few or none, and the other still shows its share.
      const n = offsetsGrid.length;
      const center = (offsetsGrid[at] ?? 0) + (slidesSizesGrid[at] ?? 0) / 2;
      const half = containerSize / 2;
      let before = 0;
      while (
        at - before - 1 >= 0 &&
        (offsetsGrid[at - before - 1] ?? 0) + (slidesSizesGrid[at - before - 1] ?? 0) >
          center - half
      ) {
        before += 1;
      }
      let after = 0;
      while (at + after + 1 < n && (offsetsGrid[at + after + 1] ?? 0) < center + half) after += 1;
      return 2 * Math.max(before, after) + 1;
    }
    const fit = (from: number): number => {
      const start = slidesGrid[from] ?? 0;
      let count = 1;
      for (let i = from + 1; i < slidesGrid.length && slidesGrid[i]! - start < containerSize; i++) {
        count += 1;
      }
      return count;
    };
    // A move back by one group starts with the strip where the slide a group further on is
    // active, and what is in view from there stays on screen until the strip has moved. With
    // sizes that differ, more can fit from there than from `at`.
    const back = Math.min(at + params.slidesPerGroup, slidesGrid.length - 1);
    return Math.max(fit(at), fit(back));
  }

  function recompute(index = activeIndex): void {
    rebuildGrid();
    warnIfLoopInsufficient();
    // Re-snap the current active index onto the new grid.
    const target = resolveSlideTo(index, { params, snapGrid, slidesGrid });
    activeIndex = target.slideIndex;
    translate = target.translate;
    transitionDuration = 0;
  }

  // Once per engine: frozen's "not enough slides for loop mode" warning (loopFix.ts:88-94),
  // raised at config time (slides/geometry/params) rather than per fix attempt. Below this
  // minimum computeLoopFix bails and the loop degrades to plain clamped sliding. Virtual
  // loop wraps by snap index, not order rotation — exempt.
  function warnIfLoopInsufficient(): void {
    if (loopInsufficientWarned || !params.loop || params.virtual || slides.length === 0) return;
    if (params.slidesPerView === 'auto' && containerSize <= 0) return; // geometry not in yet
    const spv = loopSlidesPerView();
    if (loopSupported(params, spv, slides.length)) return;
    loopInsufficientWarned = true;
    console.warn(
      `v-surfer: ${slides.length} slide(s) is not enough for loop mode ` +
        `(needs at least ${Math.ceil(spv) + loopedSlidesCount(params, spv)} for the current ` +
        `slidesPerView and loopAdditionalSlides). Loop rotation is disabled — add or ` +
        `duplicate slides, or lower slidesPerView / loop.additionalSlides.`,
    );
  }

  function slideCtx() {
    return { params, snapGrid, slidesGrid };
  }

  // Direction locks (port of frozen allowSlideNext/allowSlidePrev, slideTo.ts:73-91):
  // a programmatic move is blocked when it would travel toward a disabled direction.
  // Resolving the target slideIndex makes this clamp-aware (a move that lands on the
  // current slide is "no movement" and always allowed) and rtl-safe (direction is
  // index-based, not translate-based, so the rtl translate sign-flip is irrelevant).
  function directionAllowed(targetIndex: number): boolean {
    if (params.allowSlideNext && params.allowSlidePrev) return true;
    const { slideIndex } = resolveSlideTo(targetIndex, slideCtx());
    if (slideIndex === activeIndex) return true;
    return slideIndex > activeIndex ? params.allowSlideNext : params.allowSlidePrev;
  }

  function loopSlidesPerView(): number {
    if (typeof params.slidesPerView === 'number') return Math.ceil(params.slidesPerView);
    // Port of frozen loopFix.ts: 'auto' uses the actual visible slide count so the
    // loop fix triggers early enough to keep the active slide flush with the left edge.
    return Math.ceil(slidesPerViewDynamic('current', false, spvCtx()));
  }
  function applyLoopFix(direction: 'next' | 'prev'): boolean {
    const fix = computeLoopFix({
      order: loopOrder,
      activeIndex,
      slidesGrid,
      slidesPerView: loopSlidesPerView(),
      params,
      direction,
    });
    if (!fix) return false;
    emitEvent('beforeLoopFix');
    loopOrder = fix.order;
    rebuildGrid(); // grid must follow the rotated order ('auto' has variable widths)
    emitEvent('loopFix');
    suppressDiff = true;
    applySlideTo(fix.repositionIndex, 0); // commit 1: reposition baseline (duration 0)
    suppressDiff = false;
    return true;
  }

  function spvCtx() {
    return {
      slidesPerView: params.slidesPerView,
      centeredSlides: params.centeredSlides,
      slidesGrid,
      slidesSizesGrid,
      containerSize,
      activeIndex,
    };
  }

  function gestureEnv(): GestureEnv {
    const { isBeginning, isEnd } = computeProgress(translate, snapGrid);
    return {
      params,
      translate,
      minTranslate: minTranslate(snapGrid),
      maxTranslate: maxTranslate(snapGrid),
      slidesGrid,
      slidesSizesGrid,
      activeIndex,
      loopOrder,
      slidesLength: slides.length,
      isBeginning,
      isEnd,
    };
  }

  // Settle the in-flight transition's bookkeeping and emit its end events (the shared
  // core of onTransitionEnd, also fired when a gesture interrupts a transition — the
  // engine analog of frozen's synthetic transitionend). No commit: callers commit.
  function finishTransition(): void {
    animating = false;
    const dir = lastTransitionDir;
    lastTransitionDir = null;
    if (dir) {
      emitEvent('transitionEnd');
      if (dir === 'reset') {
        emitEvent('slideResetTransitionEnd');
      } else {
        emitEvent('slideChangeTransitionEnd');
        emitEvent(dir === 'next' ? 'slideNextTransitionEnd' : 'slidePrevTransitionEnd');
      }
    }
  }

  // Before the first measurement (a surfer mounted in a hidden tab or modal) there is no
  // grid: snapGrid is [0], so the translate reads as both edges at once and there is no
  // previous snap to step back to. Navigation then runs on indexes alone, kept within the
  // slide count, and the first measurement snaps the strip to wherever it got to.
  function measured(): boolean {
    return slidesGrid.length > 0;
  }
  function atBeginning(): boolean {
    return measured() ? computeProgress(translate, snapGrid).isBeginning : activeIndex <= 0;
  }
  function atEnd(): boolean {
    return measured()
      ? computeProgress(translate, snapGrid).isEnd
      : activeIndex >= slides.length - 1;
  }

  function applySlideTo(index: number, speed: number, easing?: string): void {
    pendingBounce = null;
    const prevActive = activeIndex;
    const target = resolveSlideTo(index, slideCtx());
    if (!measured())
      target.slideIndex = Math.min(target.slideIndex, Math.max(slides.length - 1, 0));
    slideToRequest = { index, translate: target.translate };
    const moved = target.translate !== translate;
    const isTransition = speed > 0 && moved;
    const emitTransition = isTransition && !params.cssMode;
    const changed = target.slideIndex !== prevActive;
    if (emitTransition) {
      lastTransitionDir = changed ? (target.slideIndex > prevActive ? 'next' : 'prev') : 'reset';
      emitEvent('beforeTransitionStart');
      emitEvent('transitionStart');
      if (changed) emitEvent('beforeSlideChangeStart');
    }
    previousIndex = prevActive;
    const from = translate;
    translate = target.translate;
    activeIndex = target.slideIndex;
    transitionDuration = speed;
    transitionEasing = easing ?? params.easing;
    if (isTransition) {
      animating = true;
      beginFlight(from, speed);
    }
    if (params.cssMode) scrollSnapTargetPending = { translate: target.translate, speed };
    commit();
    if (params.cssMode) scrollSnapTargetPending = null;
    if (emitTransition) {
      if (changed) {
        emitEvent('slideChangeTransitionStart');
        emitEvent(
          lastTransitionDir === 'next' ? 'slideNextTransitionStart' : 'slidePrevTransitionStart',
        );
      } else {
        emitEvent('slideResetTransitionStart');
      }
    }
  }

  // cssMode non-loop: resolve the target snap and emit it for the adapter to scroll
  // to, WITHOUT committing translate/activeIndex — the scroll feedback (setTranslate)
  // is the sole committer (faithful to frozen slideTo's cssMode branch).
  function emitScrollTarget(index: number, speed: number): void {
    const target = resolveSlideTo(index, slideCtx());
    scrollSnapTargetPending = { translate: target.translate, speed };
    commit();
    scrollSnapTargetPending = null;
  }

  function applyFreeTranslate(nextTranslate: number, duration: number, easing?: string): void {
    const from = translate;
    translate = nextTranslate;
    transitionDuration = duration;
    transitionEasing = easing ?? params.easing;
    previousIndex = activeIndex;
    activeIndex = activeIndexByTranslate(translate, slidesGrid, params);
    beginFlight(from, duration);
    commit();
  }

  function buildFreeModeInput(endTime: number): FreeModeInput {
    return {
      velocities: gesture.velocities.map((v) => ({ ...v })),
      endTime,
      touchStartTime: gesture.touchStartTime,
      translate,
      minTranslate: minTranslate(snapGrid),
      maxTranslate: maxTranslate(snapGrid),
      snapGrid,
      slidesGrid,
      slidesSizesGrid,
      slidesLength: slides.length,
      activeIndex,
      swipeDirection: gesture.swipeDirection,
      params,
    };
  }

  function toBatch(input: SlideInput<T> | SlideInput<T>[]): SlideInput<T>[] {
    return Array.isArray(input) ? input.slice() : [input];
  }

  // Splice the data set, reset loop order to identity over the new set, recompute
  // geometry, and re-snap to the preserved active slide. Loop re-derivation lands
  // in Task 4; this non-loop form generalizes setSlides.
  function applyMutation(nextSlides: SlideInput<T>[], nextActive: number): void {
    flushPending();
    touching = false;
    pendingBounce = null;
    slides = nextSlides;
    loopOrder = slides.map((_, i) => i);
    forgetVirtualSizes();
    recompute();
    if (slides.length === 0) {
      // Preserve nextActive so that a subsequent insert can re-snap to the same position,
      // matching the frozen oracle's removeAllSlides → appendSlide round-trip behavior.
      // Under loop, the oracle calls slideTo(newActiveIndex + loopedSlidesCount) after
      // recalcSlidesAndUpdate. The engine's nextActive is derived from the real slide
      // index (loopOrder[activeIndex]), which already encodes the loop offset — so
      // nextActive directly equals the oracle's (newActiveIndex + loopedSlidesCount)
      // and no further adjustment is needed. Using nextActive for both loop and
      // non-loop keeps the formula uniform and oracle-verified.
      activeIndex = nextActive;
      translate = 0;
      transitionDuration = 0;
      commit();
      return;
    }
    const clamped = Math.min(Math.max(nextActive, 0), slides.length - 1);
    // Mirror the oracle's mutation path: after recalcSlidesAndUpdate, the oracle
    // calls slideTo(newActiveIndex + loopedSlides) — a standard snap, no loop
    // rotation. applySlideTo (via resolveSlideTo) handles end-clamping
    // (e.g. slidesPerView > 1) exactly as the oracle does, for both loop and
    // non-loop. loopOrder was reset to identity above, so position === real index.
    applySlideTo(clamped, 0);
  }

  // Insert `items` at `pos`. `includeEqual` chooses the active-shift boundary:
  // true → shift when pos <= active (insertSlides/prepend), false → shift when
  // pos < active (addSlide's strict frozen rule).
  // When inserting into an empty slides array the insertion position is always 0
  // and there is no meaningful "before/after active" split, so we skip the shift
  // and just re-snap to the existing activeIndex (mirrors the oracle's update()
  // call after appendSlide on an initially-empty surfer).
  function insertAt(pos: number, items: SlideInput<T>[], includeEqual: boolean): void {
    if (items.length === 0) return;
    const baseActive = params.loop ? (loopOrder[activeIndex] ?? activeIndex) : activeIndex;
    const next = slides.slice();
    next.splice(pos, 0, ...items);
    const shift = slides.length > 0 && (includeEqual ? pos <= baseActive : pos < baseActive);
    applyMutation(next, shift ? baseActive + items.length : baseActive);
  }

  // Each slide at least partly in view, by real index, and where it is drawn.
  function inView(): Map<number, number> {
    const seen = new Map<number, number>();
    for (let i = 0; i < offsetsGrid.length; i += 1) {
      const x = translate + (offsetsGrid[i] ?? 0);
      if (x < containerSize - 0.5 && x + (slidesSizesGrid[i] ?? 0) > 0.5)
        seen.set(loopOrder[i]!, x);
    }
    return seen;
  }

  // Whether snapping to `held` in the current (rotated) order draws every slide of `view`
  // where it was.
  function keepsView(held: number, view: Map<number, number>): boolean {
    const to = resolveSlideTo(loopOrder.indexOf(held), slideCtx()).translate;
    for (const [real, x] of view) {
      if (Math.abs(to + (offsetsGrid[loopOrder.indexOf(real)] ?? 0) - x) > 0.5) return false;
    }
    return true;
  }

  // The rotation core of slideToLoop. Separated so that the public slideToLoop
  // method can flush any pending wrap first (flushPending) before delegating here.
  // Has exactly one caller: the public slideToLoop method.
  function slideToLoopInternal(realIndex: number, speed: number, easing?: string): void {
    if (!params.loop) {
      applySlideTo(realIndex, speed, easing);
      return;
    }
    const spv = loopSlidesPerView();
    const tgt = slideToLoopTarget(realIndex, {
      order: loopOrder,
      activeIndex,
      slidesPerView: spv,
      params,
    });
    let fixed = false;
    if (tgt.needFix) {
      const fix = computeLoopFix({
        order: loopOrder,
        activeIndex,
        slidesGrid,
        slidesPerView: spv,
        params,
        direction: tgt.direction,
        activeSlideIndex: tgt.activeSlideIndex,
        slideRealIndex: tgt.direction === 'next' ? loopOrder[activeIndex] : undefined,
      });
      if (fix) {
        // DIVERGENCE from frozen: the reposition holds the slide in view where it is. Frozen
        // repositions a 'prev' rotation off the activeSlideIndex override, which is not the
        // slide in view, so the strip jumped before the move started. And when the rotation
        // leaves that slide too near the end of the order to be shown where it is (a larger
        // loop buffer: 'auto', loopAdditionalSlides), rotate instead so the move's first slide
        // (the slide in view going forward, the target going back) is first in the order.
        const held = loopOrder[activeIndex]!;
        const view = inView();
        const first = loopOrder.indexOf(tgt.direction === 'next' ? held : realIndex);
        const tight = [...loopOrder.slice(first), ...loopOrder.slice(0, first)];
        loopOrder = fix.order;
        rebuildGrid(); // grid must follow the rotated order ('auto' has variable widths)
        if (!keepsView(held, view)) {
          loopOrder = tight;
          rebuildGrid();
          if (!keepsView(held, view)) {
            loopOrder = fix.order; // no better: keep frozen's rotation
            rebuildGrid();
          }
        }
        suppressDiff = true;
        applySlideTo(loopOrder.indexOf(held), 0);
        suppressDiff = false;
        fixed = true;
      }
    }
    const target = loopOrder.indexOf(realIndex);
    if (fixed) scheduleFinal(() => applySlideTo(target, speed, easing));
    else applySlideTo(target, speed, easing);
  }

  // The methods before the accessors and the ones after are written here; engineObject
  // puts them around the accessors (see there). Same keys, order and descriptors as the
  // single literal this was.
  const head: Omit<Engine<T>, AccessorKey | TailKey> = {
    setSlides(next) {
      slides = next.slice();
      loopOrder = slides.map((_, i) => i);
      forgetVirtualSizes();
      recompute();
      commit();
    },
    // `sizes` (slidesPerView:'auto' only) is keyed by REAL slide index, not layout
    // position: sizes[realIndex] = that slide's measured size. The engine reorders it
    // through loopOrder internally, so callers feed a stable real-index array that
    // never goes stale when loop rotation changes the layout order.
    setGeometry({ containerSize: size, sizes }) {
      let index = activeIndex;
      if (params.virtual && params.slidesPerView === 'auto') {
        // Only the rendered window has sizes; keep the rest (see measuredSizes). A new
        // container size makes them stale: css widths may follow the container.
        if (size !== containerSize) forgetVirtualSizes();
        else if (slideToRequest?.translate === translate) index = slideToRequest.index;
        sizes?.forEach((v, i) => {
          if (v !== undefined) {
            measuredSizes[i] = v;
            sizesKnown = true;
          }
        });
      } else {
        measuredSizes = sizes ? sizes.slice() : [];
      }
      containerSize = size;
      recompute(index);
      if (slideToRequest?.index === index) slideToRequest.translate = translate;
      commit();
      emitEvent('update');
    },
    recompute() {
      recompute();
      commit();
    },
    setParams(next) {
      const { breakpoints: bp, ...rest } = next;
      if (bp !== undefined) breakpoints = bp;
      baseParams = { ...baseParams, ...rest };
      currentBreakpoint = currentDims ? resolveBreakpoint(breakpoints, currentDims) : undefined;
      const applied = currentBreakpoint && breakpoints ? breakpoints[currentBreakpoint] : undefined;
      live.params = params = normalizeParams(mergeBreakpointParams(baseParams, applied));
      recompute();
      commit();
    },
    setBreakpointDimensions(dims) {
      currentDims = dims;
      const key = resolveBreakpoint(breakpoints, dims);
      if (key === currentBreakpoint) return;
      currentBreakpoint = key;
      const applied = key && breakpoints ? breakpoints[key] : undefined;
      live.params = params = normalizeParams(mergeBreakpointParams(baseParams, applied));
      recompute();
      commit();
    },
    insertSlides(at, input) {
      const pos = Math.min(Math.max(at, 0), slides.length);
      insertAt(pos, toBatch(input), true);
    },
    removeSlides(indexes) {
      const list = (Array.isArray(indexes) ? indexes : [indexes]).filter(
        (i) => Number.isInteger(i) && i >= 0 && i < slides.length,
      );
      if (list.length === 0) return;
      const remove = new Set(list);
      const baseActive = params.loop ? (loopOrder[activeIndex] ?? activeIndex) : activeIndex;
      // Use a shifting comparison (like the frozen oracle's removeSlide loop) so that
      // removing multiple slides below the active index produces the same nextActive as
      // the oracle's sequential decrement against the current newActiveIndex.
      let nextActive = baseActive;
      remove.forEach((i) => {
        if (i < nextActive) nextActive -= 1;
      });
      applyMutation(
        slides.filter((_, i) => !remove.has(i)),
        Math.max(nextActive, 0),
      );
    },
    clearSlides() {
      // Always resets activeIndex to 0 (hard reset), unlike removeAllSlides which
      // preserves the oracle's running-decrement value. The empty-state activeIndex
      // is read by insertAt on the next re-add, so the two methods leave the surfer
      // in a different position after a subsequent batch appendSlide.
      applyMutation([], 0);
    },
    appendSlide(input) {
      insertAt(slides.length, toBatch(input), true);
    },
    prependSlide(input) {
      insertAt(0, toBatch(input), true);
    },
    addSlide(index, input) {
      if (index <= 0) {
        insertAt(0, toBatch(input), true);
        return;
      }
      if (index >= slides.length) {
        insertAt(slides.length, toBatch(input), true);
        return;
      }
      insertAt(index, toBatch(input), false); // strict: shift only when index < active
    },
    removeSlide(indexes) {
      this.removeSlides(indexes);
    },
    removeAllSlides() {
      // Delegate to removeSlides so that the activeIndex shifting algorithm matches
      // the frozen oracle's removeAllSlides → removeSlide([0..n]) → slideTo path.
      this.removeSlides(slides.map((_, i) => i));
    },
    slideTo(index, opts) {
      flushPending();
      if (!directionAllowed(index)) return;
      const speed = opts?.speed ?? params.speed;
      const easing = opts?.easing;
      if (params.cssMode && !params.loop) {
        emitScrollTarget(index, speed);
        return;
      }
      applySlideTo(index, speed, easing);
    },
    slideNext(opts) {
      flushPending();
      // loopPreventsSliding (port of slideNext.ts:25 / slidePrev.ts:23): a loop transition
      // in flight blocks further nav until it settles. Virtual is exempt (frozen `!isVirtual`).
      if (params.loop && !params.virtual && params.loopPreventsSliding && animating) return;
      const speed = opts?.speed ?? params.speed;
      const easing = opts?.easing;
      // WARNING: rewind is intended mutually-exclusive with loop (spec-deferred combo).
      // With both set, this checks isEnd before applyLoopFix while the frozen oracle
      // checks after its loopFix — unsupported; expect unexpected behavior / oracle drift.
      if (params.rewind && atEnd()) {
        // rewind from the end jumps back to slide 0 — a "prev"-direction move.
        if (!directionAllowed(0)) return;
        if (params.cssMode) emitScrollTarget(0, speed);
        else applySlideTo(0, speed, easing);
        return;
      }
      // A normal slideNext is unconditionally "next"; bail before any loopFix work.
      if (!params.allowSlideNext) return;
      const fixed = params.loop ? applyLoopFix('next') : false;
      let perGroup = params.slidesPerGroup;
      if (
        params.slidesPerView === 'auto' &&
        params.slidesPerGroup === 1 &&
        params.slidesPerGroupAuto
      ) {
        perGroup = Math.max(slidesPerViewDynamic('current', true, spvCtx()), 1);
      }
      const increment = activeIndex < params.slidesPerGroupSkip ? 1 : perGroup;
      const target = activeIndex + increment;
      if (params.cssMode && !params.loop) {
        emitScrollTarget(target, speed);
        return;
      }
      if (fixed) scheduleFinal(() => applySlideTo(target, speed, easing));
      else applySlideTo(target, speed, easing);
    },
    slidePrev(opts) {
      flushPending();
      // loopPreventsSliding (port of slideNext.ts:25 / slidePrev.ts:23): a loop transition
      // in flight blocks further nav until it settles. Virtual is exempt (frozen `!isVirtual`).
      if (params.loop && !params.virtual && params.loopPreventsSliding && animating) return;
      const speed = opts?.speed ?? params.speed;
      const easing = opts?.easing;
      // WARNING: rewind+loop is unsupported (see slideNext) — may diverge from the oracle.
      if (params.rewind && atBeginning()) {
        // rewind from the beginning jumps to the last slide — a "next"-direction move.
        if (!directionAllowed(slides.length - 1)) return;
        if (params.cssMode) emitScrollTarget(slides.length - 1, speed);
        else applySlideTo(slides.length - 1, speed, easing);
        return;
      }
      // A normal slidePrev is unconditionally "prev"; bail before any loopFix work.
      if (!params.allowSlidePrev) return;
      const fixed = params.loop ? applyLoopFix('prev') : false;
      let prevIndex = resolveSlidePrev(translate, slideCtx());
      if (!measured()) {
        // slideNext's index step, backwards: one at a time through the skipped lead.
        const skip = params.slidesPerGroupSkip;
        prevIndex = Math.max(
          activeIndex <= skip
            ? activeIndex - 1
            : Math.max(activeIndex - params.slidesPerGroup, skip),
          0,
        );
      } else if (
        params.slidesPerView === 'auto' &&
        params.slidesPerGroup === 1 &&
        params.slidesPerGroupAuto
      ) {
        // Page back so the slide right before the active one ends up fully in view.
        // slidesPerViewDynamic('previous') counts the slides that fit ending at the active
        // one, so step from activeIndex: stepping from the previous snap's index (as the
        // frozen oracle did) overshoots by one and cuts that slide off. Always move back at
        // least one, for slides wider than the view (Swiper #8235). Running it with no
        // previous snap is harmless: that's activeIndex 0, which clamps to 0.
        const prevSlidesInView = slidesPerViewDynamic('previous', true, spvCtx()) - 1;
        prevIndex = Math.max(activeIndex - Math.max(prevSlidesInView, 1), 0);
      }
      if (params.cssMode && !params.loop) {
        emitScrollTarget(prevIndex, speed);
        return;
      }
      if (fixed) scheduleFinal(() => applySlideTo(prevIndex, speed, easing));
      else applySlideTo(prevIndex, speed, easing);
    },
    slideToLoop(realIndex, opts) {
      flushPending();
      slideToLoopInternal(realIndex, opts?.speed ?? params.speed, opts?.easing);
    },
    loopWrap(direction) {
      // The third way to rotate the loop, and the only one fit for a move that is mid-slide
      // when it wraps: `applyLoopFix` repositions onto a snap (right for slideTo, a jolt
      // for a spin), while the drag path rebases its own origin by `translateDelta` and
      // keeps the fractional position. This is that second behaviour, made public — a
      // frame-driven spin needs it to travel further than the one strip a translate spans.
      // Declines (null) when no rotation is due, so a driver can just ask every frame.
      // The loop guard is ours to make: computeLoopFix answers on counts alone (the drag
      // path checks params.loop separately), and without it a non-loop strip would rotate.
      if (!params.loop) return null;
      flushPending();
      const fix = computeLoopFix({
        order: loopOrder,
        activeIndex,
        slidesGrid,
        slidesPerView: loopSlidesPerView(),
        params,
        direction,
      });
      if (!fix) return null;
      emitEvent('beforeLoopFix');
      loopOrder = fix.order;
      rebuildGrid(); // the grid follows the rotated order ('auto' has variable widths)
      emitEvent('loopFix');
      // The rotation moved a batch of slides across, so every remaining slide's offset
      // shifted by exactly this much; move the translate with them and nothing on screen
      // changes. Free, not snapped: the position between two snaps is preserved.
      const delta = -fix.translateDelta;
      suppressDiff = true;
      applyFreeTranslate(translate + delta, 0);
      suppressDiff = false;
      return { translateDelta: delta };
    },
    setProgress(progress) {
      flushPending();
      pendingBounce = null;
      const min = minTranslate(snapGrid);
      const max = maxTranslate(snapGrid);
      const p = Math.max(0, Math.min(1, progress));
      applyFreeTranslate(min + (max - min) * p, 0);
    },
    setTranslate(nextTranslate, opts) {
      flushPending();
      pendingBounce = null;
      applyFreeTranslate(nextTranslate, opts?.speed ?? 0, opts?.easing);
    },
    slideToClosest(opts) {
      flushPending();
      const index = closestSlideIndex({
        activeIndex,
        translate,
        snapGrid,
        slidesGrid,
        slidesPerGroup: params.slidesPerGroup,
        slidesPerGroupSkip: params.slidesPerGroupSkip,
        threshold: opts?.threshold,
      });
      applySlideTo(index, opts?.speed ?? params.speed, opts?.easing);
    },
    pointerStart(sample: PointerSample, opts?: { liveTranslate?: number }) {
      if (params.cssMode) return;
      // Only the drag *start* flushes a pending wrap: beginning a gesture settles any
      // in-flight programmatic wrap first, so pointerEnd can never meet a strand. When
      // drag-loop lands (loopFix on release), that release path must add its own
      // flush/guard — the asymmetry here is intentional for the programmatic-only scope.
      flushPending();
      pendingBounce = null;
      grabbedMidTransition = false;
      // Grab-to-stop (intentional divergence from frozen, which halts only on first
      // move): when the DOM layer measured the wrapper's live rendered translate and it
      // is mid-flight — a slide transition (animating) or a freeMode momentum glide
      // (transitionDuration > 0 without animating) — freeze the strip right where it
      // was caught. A release without a real move settles via pointerEnd's closest-snap.
      if (
        opts?.liveTranslate !== undefined &&
        (animating || transitionDuration > 0) &&
        Math.abs(translate - opts.liveTranslate) >= 1
      ) {
        translate = opts.liveTranslate;
        transitionDuration = 0;
        if (animating) finishTransition();
        grabbedMidTransition = true;
      }
      touching = true;
      allowClick = true;
      startTranslate = translate;
      gestureStart(gesture, sample);
      commit();
    },
    pointerMove(sample: PointerSample) {
      if (params.cssMode) return { moved: false, scrolling: false };
      const firstMovePending = !gesture.isMoved;
      const r = gestureMove(gesture, sample, gestureEnv());
      if (r === null) return { moved: false, scrolling: !!gesture.isScrolling };
      // First committed move while a slide transition is still animating (a pointerStart
      // without a measured liveTranslate didn't interrupt it): finish it now, like
      // frozen's synthetic transitionend in onTouchMove. The move's commit follows below.
      if (firstMovePending && animating) finishTransition();
      if (gesture.isMoved) allowClick = false;
      if (r.order) {
        emitEvent('beforeLoopFix');
        const activeReal = loopOrder[activeIndex];
        const activeOffset = slidesGrid[activeIndex] ?? 0;
        loopOrder = r.order;
        // A drag wrap rotates the order, so the grid must follow it (as every other reorder
        // path does — slideToLoop, nav). Else for 'auto' the slide sizes/positions — and the
        // visibility flags derived from them — go stale. Only the geometry is rebuilt; the
        // drag translate (r.translate) is preserved below.
        rebuildGrid();
        // The rotation is a coordinate-frame teleport: the active slide keeps its place on
        // screen, at a new layout position. Re-point activeIndex at it (frozen's loopFix
        // slideTo does the same), else it names whichever slide now sits at the old position,
        // and commit that frame silently, as applyLoopFix does: listeners hear only the
        // drag's real changes, not a realIndex jump mid-drag and nothing on release (#8015).
        if (activeReal !== undefined) {
          activeIndex = loopOrder.indexOf(activeReal);
          translate -= (slidesGrid[activeIndex] ?? 0) - activeOffset;
          suppressDiff = true;
          commit();
          suppressDiff = false;
        }
        emitEvent('loopFix');
      }
      if (!r.hold) {
        translate = r.translate;
        transitionDuration = 0;
        transitionEasing = '';
      }
      commit();
      return { moved: !r.hold, scrolling: false };
    },
    pointerEnd(sample: PointerSample) {
      if (params.cssMode) return;
      touching = false;
      const wasGrab = grabbedMidTransition;
      grabbedMidTransition = false;
      if (params.freeMode) {
        pendingBounce = null;
        const r = freeModeRelease(buildFreeModeInput(sample.time));
        gesture.velocities.length = 0;
        if (r.kind === 'slideTo') {
          applySlideTo(r.index, r.speed);
        } else if (r.kind === 'static') {
          applyFreeTranslate(translate, 0);
        } else if (r.kind === 'momentum') {
          applyFreeTranslate(r.translate, r.transitionDuration);
        } else {
          pendingBounce = {
            afterBouncePosition: r.afterBouncePosition,
            settleSpeed: r.settleSpeed,
          };
          applyFreeTranslate(r.translate, r.transitionDuration);
        }
        return;
      }
      const target = gestureEnd(gesture, gestureEnv(), sample.time);
      if (target === null) {
        // A grab that stopped a mid-flight transition and never really moved: settle to
        // the closest snap (< half-way returns, past half-way continues) instead of
        // stranding the strip between slides.
        if (wasGrab) {
          const index = closestSlideIndex({
            activeIndex,
            translate,
            snapGrid,
            slidesGrid,
            slidesPerGroup: params.slidesPerGroup,
            slidesPerGroupSkip: params.slidesPerGroupSkip,
          });
          applySlideTo(index, params.speed);
          return;
        }
        commit();
        return;
      }
      applySlideTo(target, params.speed);
    },
    onTransitionEnd() {
      flying = false;
      flightWindow = undefined;
      finishTransition();
      if (!pendingBounce) {
        commit();
        return;
      }
      emitEvent('momentumBounce');
      const settle = pendingBounce;
      pendingBounce = null;
      applyFreeTranslate(settle.afterBouncePosition, settle.settleSpeed);
    },
  };
  return engineObject(head, live, {
    subscribe(listener) {
      return store.subscribe(listener);
    },
    onEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    destroy() {
      flying = false;
      flightWindow = undefined;
      slides = [];
      store.clear();
      eventListeners.clear();
    },
  });
}

type AccessorKey = 'state' | 'params' | 'hasPendingWrap';
type TailKey = 'subscribe' | 'onEvent' | 'destroy';

/** The engine state its three accessors read. */
interface EngineLive<T> {
  state: EngineState<T>;
  params: EngineParams;
  pendingFinal: (() => void) | null;
}

/**
 * The engine object: `head`'s methods, the `state` / `params` / `hasPendingWrap`
 * accessors, then `tail`'s methods. Made out here so each getter's closure holds only
 * `live`: `head` and `tail` are only spread, never closed over, so they stay out of it.
 *
 * Why: V8 allocates the record behind every accessor property in the old generation,
 * and a young-generation GC keeps alive everything an old object points to. A getter
 * closed over createEngine's scope would keep the whole engine alive, and through its
 * event listeners whatever drives it (a Vue <Surfer>, every slide), until the next full
 * GC, long after it was dropped. On a server that is every <Surfer> of every past render,
 * promoted on each scavenge.
 *
 * The result is what one literal in createEngine made: same keys in the same order, the
 * methods as plain data properties, the accessors getter-only, enumerable, configurable,
 * a fresh function per engine, named `get state` etc.
 */
function engineObject<T>(
  head: Omit<Engine<T>, AccessorKey | TailKey>,
  live: EngineLive<T>,
  tail: Pick<Engine<T>, TailKey>,
): Engine<T> {
  return {
    ...head,
    get state() {
      return live.state;
    },
    get params() {
      return live.params;
    },
    get hasPendingWrap() {
      return live.pendingFinal !== null;
    },
    ...tail,
  };
}
