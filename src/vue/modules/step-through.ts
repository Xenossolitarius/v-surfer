import { defineComponent, onMounted, onBeforeUnmount, reactive, watch, type PropType } from 'vue';
import { defineSurferModule, injectHost, type ScopedEmit } from '../module-host';
import { stepWalk } from '../../headless/step-through';

export interface StepThroughConfig {
  enabled?: boolean;
  /** Speed of each hop, in ms. Defaults to the slider's own `speed`. */
  speed?: number;
  /** Hops to take at most; a longer jump goes straight there. 0 = no limit. */
  maxSteps?: number;
}

export interface StepThroughEvents {
  /** A walk began; payload is the number of hops it will take. */
  walkStart: number;
  /** The walk reached its target. */
  walkEnd: void;
}
export const STEP_THROUGH_EVENT_NAMES = ['walkStart', 'walkEnd'] as const;

export interface StepThroughApi {
  emit: ScopedEmit<StepThroughEvents>;
  enabled: boolean;
  /** True while a walk is in flight. */
  walking: boolean;
  enable(): void;
  disable(): void;
  /** Abandon the walk and stay where it got to. */
  stop(): void;
}

export const StepThroughModule = defineSurferModule<StepThroughConfig, StepThroughEvents>()(
  'stepThrough',
  ({ emit }): StepThroughApi =>
    reactive({
      emit,
      enabled: false,
      walking: false,
      enable: () => {},
      disable: () => {},
      stop: () => {},
    }) as StepThroughApi,
);

/**
 * Walk a multi-slide jump one position at a time instead of sliding straight to the
 * target, so a stacked effect reads as a shuffle rather than a teleport.
 *
 * This wraps `slideTo`/`slideToLoop` on the engine for as long as the component is
 * mounted, which is what lets pagination, a11y and the host's own `goTo` all walk without
 * knowing anything about it — a jump has to be caught on the way IN, since by the time a
 * snapshot lands the move has already been committed. The originals are restored on
 * unmount, and `slideNext`/`slidePrev` are left alone: they are single hops already.
 */
const SurferStepThrough = defineComponent({
  name: 'SurferStepThrough',
  props: {
    enabled: { type: Boolean, default: true },
    speed: { type: Number as PropType<number | undefined>, default: undefined },
    maxSteps: { type: Number as PropType<number | undefined>, default: undefined },
  },
  emits: [...STEP_THROUGH_EVENT_NAMES],
  setup(props, ctx) {
    const host = injectHost();
    const cfg = host.config.stepThrough as StepThroughConfig | undefined;

    const api =
      (host.modules.stepThrough as StepThroughApi | undefined) ??
      ({
        emit: () => {},
        enabled: true,
        walking: false,
        enable: () => {},
        disable: () => {},
        stop: () => {},
      } as StepThroughApi);

    const resolveEnabled = () => cfg?.enabled ?? props.enabled ?? true;
    const resolveSpeed = () => cfg?.speed ?? props.speed;
    const resolveMaxSteps = () => cfg?.maxSteps ?? props.maxSteps ?? 0;

    api.enabled = resolveEnabled();
    api.enable = () => (api.enabled = true);
    api.disable = () => (api.enabled = false);

    const offForwarders = STEP_THROUGH_EVENT_NAMES.map((name) =>
      host.on(name, (p) => (p === undefined ? ctx.emit(name) : ctx.emit(name, p))),
    );

    // The walk in flight: how many hops are left and which way they go.
    let remaining = 0;
    let direction: 'next' | 'prev' = 'next';
    let stopWatchingSettle: (() => void) | null = null;

    const clearWalk = (): void => {
      remaining = 0;
      stopWatchingSettle?.();
      stopWatchingSettle = null;
      if (api.walking) {
        api.walking = false;
        api.emit('walkEnd');
      }
    };
    api.stop = clearWalk;

    // Captured on mount so the walk itself, and every caller, reach the real engine.
    let originalSlideTo: typeof host.engine.slideTo | null = null;
    let originalSlideToLoop: typeof host.engine.slideToLoop | null = null;

    /** Take one hop, then wait for it to settle before taking the next. */
    const advance = (): void => {
      if (remaining <= 0) {
        clearWalk();
        return;
      }
      remaining -= 1;
      const speed = resolveSpeed();
      const opts = speed === undefined ? undefined : { speed };
      // slideNext/slidePrev, never slideTo: they are the only pair that can cross the join
      // under loop, where the hop past the first slide has no index to name.
      if (direction === 'next') host.engine.slideNext(opts);
      else host.engine.slidePrev(opts);

      stopWatchingSettle?.();
      stopWatchingSettle = watch(
        () => host.state.value.animating,
        (animating) => {
          if (animating) return;
          stopWatchingSettle?.();
          stopWatchingSettle = null;
          if (remaining > 0) advance();
          else clearWalk();
        },
      );
    };

    const walkTo = (target: number, fallback: () => void): void => {
      const state = host.state.value;
      const plan = stepWalk({
        from: state.activeIndex,
        to: target,
        total: state.slides.length,
        loop: state.layout.loop,
        maxSteps: resolveMaxSteps(),
      });

      if (!plan) {
        clearWalk();
        fallback();
        return;
      }

      clearWalk();
      remaining = plan.steps;
      direction = plan.dir;
      api.walking = true;
      api.emit('walkStart', plan.steps);
      advance();
    };

    const bind = (): void => {
      if (originalSlideTo) return;
      const engine = host.engine;
      originalSlideTo = engine.slideTo.bind(engine);
      originalSlideToLoop = engine.slideToLoop.bind(engine);

      engine.slideTo = (index, opts) => {
        // A walk's own hops, and any explicit speed-0 jump, must go straight through.
        if (!api.enabled || api.walking || opts?.speed === 0) {
          originalSlideTo!(index, opts);
          return;
        }
        walkTo(index, () => originalSlideTo!(index, opts));
      };
      engine.slideToLoop = (realIndex, opts) => {
        if (!api.enabled || api.walking || opts?.speed === 0) {
          originalSlideToLoop!(realIndex, opts);
          return;
        }
        // Resolve the real index to a rendered position, so the walk counts hops the same
        // way the fallback would move.
        const rendered = host.state.value.slides.findIndex((s) => s.realIndex === realIndex);
        if (rendered < 0) {
          originalSlideToLoop!(realIndex, opts);
          return;
        }
        walkTo(rendered, () => originalSlideToLoop!(realIndex, opts));
      };
    };

    const unbind = (): void => {
      clearWalk();
      if (!originalSlideTo) return;
      host.engine.slideTo = originalSlideTo;
      host.engine.slideToLoop = originalSlideToLoop!;
      originalSlideTo = null;
      originalSlideToLoop = null;
    };

    onMounted(bind);

    watch(
      () => resolveEnabled(),
      (on) => {
        api.enabled = on;
        if (!on) clearWalk();
      },
    );

    // A drag takes over: abandon the rest of the walk rather than fighting the finger.
    watch(
      () => host.state.value.touching,
      (touching) => {
        if (touching) clearWalk();
      },
    );

    onBeforeUnmount(() => {
      offForwarders.forEach((off) => off());
      unbind();
    });

    return () => null;
  },
});

export default SurferStepThrough;
