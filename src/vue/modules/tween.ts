import { defineComponent, onMounted, onBeforeUnmount, reactive, watch, type PropType } from 'vue';
import { defineSurferModule, injectHost, type ScopedEmit } from '../module-host';
import { tweenAt, EASE_OUT_CUBIC, type TweenPlan } from '../../headless/tween';

export interface TweenConfig {
  enabled?: boolean;
  /**
   * The curve, as a function of elapsed fraction (0 → 1) returning travelled fraction.
   * It may leave 0…1 on the way — an overshoot sails past the slide and comes back — and
   * the landing frame is always the slide itself, whatever the curve says there.
   */
  ease?: (t: number) => number;
}

/** No events of its own: the engine's transitionStart/transitionEnd already bracket a tween. */
export interface TweenEvents {}

export interface TweenApi {
  emit: ScopedEmit<TweenEvents>;
  enabled: boolean;
  /** True while frames are being driven. */
  tweening: boolean;
  enable(): void;
  disable(): void;
  /** Abandon the tween and stay where it got to. */
  stop(): void;
}

export const TweenModule = defineSurferModule<TweenConfig, TweenEvents>()(
  'tween',
  ({ emit }): TweenApi =>
    reactive({
      emit,
      enabled: false,
      tweening: false,
      enable: () => {},
      disable: () => {},
      stop: () => {},
    }) as TweenApi,
);

/**
 * Drive a programmatic move frame by frame instead of handing it to a CSS transition, so
 * the curve can be any function — a spring, a bounce that oscillates, whatever you write.
 * A cubic-bezier (the `easing` param, or the `--v-surfer-*-transition-timing-function`
 * vars) covers everything CSS can express and stays on the compositor; reach for this only
 * when the curve is not one of those.
 *
 * It does not intercept anything. The engine commits the move exactly as always — start
 * events, destination, `animating` — and this takes the position over from there: the
 * renderer writes no CSS duration while `host.transitionOwner` is claimed, so the strip
 * sits still until a frame moves it. The move ends when the last frame lands, which is
 * where `engine.onTransitionEnd()` fires, so `animating` covers the flight and the end
 * events arrive on arrival. Anything the engine drives is covered — nav buttons, autoplay,
 * pagination, keyboard, a loop wrap's deferred step, the release of a drag.
 */
const SurferTween = defineComponent({
  name: 'SurferTween',
  props: {
    enabled: { type: Boolean, default: true },
    ease: {
      type: Function as PropType<((t: number) => number) | undefined>,
      default: undefined,
    },
  },
  setup(props) {
    const host = injectHost();
    const cfg = host.config.tween as TweenConfig | undefined;

    const api =
      (host.modules.tween as TweenApi | undefined) ??
      ({
        emit: () => {},
        enabled: true,
        tweening: false,
        enable: () => {},
        disable: () => {},
        stop: () => {},
      } as TweenApi);

    const resolveEnabled = (): boolean => cfg?.enabled ?? props.enabled ?? true;
    const resolveEase = (): ((t: number) => number) => cfg?.ease ?? props.ease ?? EASE_OUT_CUBIC;

    api.enabled = resolveEnabled();
    api.enable = () => {
      api.enabled = true;
    };
    api.disable = () => {
      api.enabled = false;
    };

    // The strip's last settled position. Tracked from the snapshot STREAM rather than a
    // Vue watcher because several commits can share one flush — a loop wrap repositions
    // and then moves — and the tween must start from the last of them, not the first.
    // Read-only on purpose: mutating the engine inside a subscriber would hand every
    // other subscriber the snapshots out of order.
    let resting = host.engine.state.translate;
    let offSnapshots: (() => void) | null = null;

    let plan: TweenPlan | null = null;
    let targetIndex = 0;
    let startTime = 0;
    let current = 0;
    let frame: number | undefined;

    const cancelFrame = (): void => {
      if (frame === undefined) return;
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      frame = undefined;
    };

    /** Close the engine's transition, whether the tween finished it or gave it up. */
    const settle = (): void => {
      if (host.engine.state.animating) host.engine.onTransitionEnd();
    };

    const clear = (): void => {
      cancelFrame();
      plan = null;
      api.tweening = false;
    };

    /** Land on the slide itself: the position first, then the index the engine committed. */
    const land = (): void => {
      const to = plan?.to ?? host.engine.state.translate;
      const index = targetIndex;
      clear();
      host.engine.setTranslate(to, { speed: 0 });
      host.engine.slideTo(index, { speed: 0 });
      settle();
    };

    const step = (): void => {
      if (typeof requestAnimationFrame !== 'function') {
        land();
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (!plan) return;
        const { value, done } = tweenAt(plan, performance.now() - startTime, resolveEase());
        if (done) {
          land();
          return;
        }
        current = value;
        host.engine.setTranslate(value, { speed: 0 });
        step();
      });
    };

    const abort = (): void => {
      if (!plan) return;
      clear();
      settle();
    };
    api.stop = abort;

    // A move the engine has just committed: it holds the destination, `animating` and the
    // duration, so there is nothing to resolve — only a curve to walk it back along.
    // Four sources, compared one by one, so a snapshot that changes none of them (most of a
    // drag: progress, flags) does not run the callback. One getter returning a fresh array
    // would differ on every snapshot.
    watch(
      [
        () => host.state.value.animating,
        () => host.state.value.transitionDuration,
        () => host.state.value.translate,
        () => host.state.value.activeIndex,
      ],
      ([animating, duration, translate, activeIndex]) => {
        // duration 0 is either a drag, a jump, or one of this tween's own frames.
        if (!api.enabled || !animating || duration <= 0) return;
        // Catch a re-navigation mid-flight where the strip is, the way a drag would.
        const from = plan ? current : resting;
        if (translate === from) return;
        plan = { from, to: translate, duration };
        targetIndex = activeIndex;
        startTime = performance.now();
        current = from;
        api.tweening = true;
        // Back to the start before anything paints: the engine's own commit and this one
        // share a task, so the strip never appears at the destination first.
        host.engine.setTranslate(from, { speed: 0 });
        cancelFrame();
        step();
      },
      { flush: 'post' },
    );

    // A drag takes over: let go where it got to rather than fighting the finger.
    watch(
      () => host.state.value.touching,
      (touching) => {
        if (touching) abort();
      },
    );

    watch(
      () => resolveEnabled(),
      (on) => {
        api.enabled = on;
        host.transitionOwner.value = on ? 'tween' : null;
        if (!on) abort();
      },
    );

    onMounted(() => {
      resting = host.engine.state.translate;
      offSnapshots = host.engine.subscribe((s) => {
        if (!s.animating) resting = s.translate;
      });
      if (api.enabled) host.transitionOwner.value = 'tween';
    });

    onBeforeUnmount(() => {
      offSnapshots?.();
      offSnapshots = null;
      abort();
      host.transitionOwner.value = null;
    });

    return () => null;
  },
});

export default SurferTween;
