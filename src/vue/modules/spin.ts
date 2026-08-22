import { defineComponent, onBeforeUnmount, reactive, watch, type PropType } from 'vue';
import { defineSurferModule, injectHost, type ScopedEmit } from '../module-host';
import { spinTravel, EASE_SPIN } from '../../headless/spin';

export interface SpinConfig {
  /** Whole revolutions before the landing walk. */
  turns?: number;
  /** How long the whole spin takes, ms. */
  duration?: number;
  /** Which way the wheel turns. */
  direction?: 'next' | 'prev';
  /** Distance travelled as a function of elapsed fraction. Defaults to `EASE_SPIN`. */
  ease?: (t: number) => number;
}

export interface SpinOptions extends SpinConfig {
  /** The symbol to land on (a realIndex). Defaults to wherever the wheel already is. */
  to?: number;
}

export interface SpinEvents {
  spinStart: { to: number; turns: number; duration: number; direction: 'next' | 'prev' };
  spinEnd: { at: number };
}

export interface SpinApi {
  emit: ScopedEmit<SpinEvents>;
  /** True from the first frame until it lands (or is stopped). */
  spinning: boolean;
  /**
   * Turn the wheel and land on `to`. Resolves with the realIndex it actually landed on —
   * the target, unless it was stopped or a finger took over.
   */
  spin(options?: SpinOptions): Promise<number>;
  /** Give up now and settle on the nearest symbol, wherever the wheel got to. */
  stop(): void;
}

export const SpinModule = defineSurferModule<SpinConfig, SpinEvents>()(
  'spin',
  ({ emit }): SpinApi =>
    reactive({
      emit,
      spinning: false,
      spin: () => Promise.resolve(0),
      stop: () => {},
    }) as SpinApi,
);

/**
 * A slot wheel: several turns of the strip, landing on a symbol you choose.
 *
 * No single engine move can do this. `slideTo` resolves an index against the snap grid, so
 * a beyond-count index clamps; under loop the translate only ever spans one strip while the
 * order rotates underneath; and an effect's angle follows `slide.progress`, which is bounded
 * to the strip. So a spin is a DISTANCE — `turns × strip` plus the walk to the target —
 * driven frame by frame, with `engine.loopWrap()` rotating the strip as it passes. That is
 * the same path a finger takes when it drags a looped wheel round and round, which is why
 * the drum and cylinder roll continuously through it without knowing a spin is happening.
 *
 * The landing is exact: the distance is computed up front from the sizes of the symbols
 * actually passed, so the wheel stops on the chosen one rather than wherever momentum ran
 * out. Without `loop` there is nothing to spin, so it degrades to the plain move.
 */
const SurferSpin = defineComponent({
  name: 'SurferSpin',
  props: {
    turns: { type: Number, default: undefined },
    duration: { type: Number, default: undefined },
    direction: { type: String as PropType<'next' | 'prev'>, default: undefined },
    ease: { type: Function as PropType<((t: number) => number) | undefined>, default: undefined },
  },
  setup(props) {
    const host = injectHost();
    const cfg = host.config.spin as SpinConfig | undefined;

    const api =
      (host.modules.spin as SpinApi | undefined) ??
      ({
        emit: () => {},
        spinning: false,
        spin: () => Promise.resolve(0),
        stop: () => {},
      } as SpinApi);

    const setting = <K extends keyof SpinConfig>(
      key: K,
      call: SpinOptions | undefined,
      fallback: NonNullable<SpinConfig[K]>,
    ): NonNullable<SpinConfig[K]> =>
      (call?.[key] ?? cfg?.[key] ?? props[key] ?? fallback) as NonNullable<SpinConfig[K]>;

    let frame: number | undefined;
    /** Absolute travel origin, rebased every time the strip rotates under the spin. */
    let origin = 0;
    let distance = 0;
    let sign = 1;
    let duration = 0;
    let startTime = 0;
    let target = 0;
    let ease: (t: number) => number = EASE_SPIN;
    let resolveFlight: ((at: number) => void) | null = null;

    const cancelFrame = (): void => {
      if (frame === undefined) return;
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      frame = undefined;
    };

    /** Settle on the nearest symbol and hand the promise its answer. */
    const finish = (): void => {
      cancelFrame();
      api.spinning = false;
      host.engine.slideToClosest({ speed: 0 });
      if (host.engine.state.animating) host.engine.onTransitionEnd();
      const at = host.engine.state.realIndex;
      const done = resolveFlight;
      resolveFlight = null;
      api.emit('spinEnd', { at });
      done?.(at);
    };

    /**
     * Rotate the strip as many times as it is due. Each rotation moves one batch of slides
     * across and rebases the translate to keep the picture still, so the origin this spin
     * measures from has to move with it. Bounded: a rotation that keeps coming due would
     * otherwise spin this loop forever.
     */
    const rotate = (direction: 'next' | 'prev'): void => {
      for (let guard = 0; guard < 64; guard += 1) {
        const wrap = host.engine.loopWrap(direction);
        if (!wrap) return;
        origin += wrap.translateDelta;
      }
    };

    const step = (): void => {
      if (typeof requestAnimationFrame !== 'function') {
        host.engine.setTranslate(origin + sign * distance, { speed: 0 });
        finish();
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (!api.spinning) return;
        const elapsed = performance.now() - startTime;
        const t = duration > 0 ? elapsed / duration : 1;
        if (t >= 1) {
          // land on the exact computed position, then let the engine name the symbol
          host.engine.setTranslate(origin + sign * distance, { speed: 0 });
          finish();
          return;
        }
        host.engine.setTranslate(origin + sign * distance * ease(t), { speed: 0 });
        rotate(sign < 0 ? 'next' : 'prev');
        step();
      });
    };

    api.spin = (options?: SpinOptions): Promise<number> => {
      if (api.spinning) api.stop();
      const s = host.engine.state;
      const count = s.slides.length;
      const direction = setting('direction', options, 'next');
      const turns = setting('turns', options, 4);
      duration = setting('duration', options, 2600);
      ease = setting('ease', options, EASE_SPIN);
      target = options?.to ?? s.realIndex;

      api.emit('spinStart', { to: target, turns, duration, direction });

      // Nothing to spin on a strip that does not loop: the wheel would run off its end, so
      // hand the move to the engine and report where it lands.
      if (!s.layout.loop || count === 0) {
        host.engine.slideTo(target, { speed: duration > 0 ? duration : 0 });
        const at = host.engine.state.realIndex;
        api.emit('spinEnd', { at });
        return Promise.resolve(at);
      }

      // Sizes by realIndex, not by order position: the order rotates during the spin, and
      // on an 'auto' wheel the symbols are different widths.
      const sizes: number[] = [];
      for (const slide of s.slides) sizes[slide.realIndex] = slide.size;

      const travel = spinTravel({
        fromRealIndex: s.realIndex,
        toRealIndex: target,
        count,
        turns,
        direction,
        sizes,
        gap: host.engine.params.spaceBetween ?? 0,
      });
      distance = travel.distance;
      // Translate runs negative as the strip advances in LTR, and the other way under rtl.
      sign = (direction === 'next' ? -1 : 1) * (s.layout.rtl ? -1 : 1);
      origin = s.translate;
      startTime = performance.now();
      api.spinning = true;

      return new Promise<number>((resolve) => {
        resolveFlight = resolve;
        if (distance === 0) {
          finish();
          return;
        }
        step();
      });
    };

    api.stop = () => {
      if (!api.spinning) return;
      finish();
    };

    // A finger on the wheel wins: the gesture drives the strip from here, so let go where
    // it got to rather than fighting it for the position.
    watch(
      () => host.state.value.touching,
      (touching) => {
        if (touching && api.spinning) {
          cancelFrame();
          api.spinning = false;
          const at = host.engine.state.realIndex;
          const done = resolveFlight;
          resolveFlight = null;
          api.emit('spinEnd', { at });
          done?.(at);
        }
      },
    );

    onBeforeUnmount(() => {
      cancelFrame();
      api.spinning = false;
      resolveFlight?.(host.engine.state.realIndex);
      resolveFlight = null;
    });

    return () => null;
  },
});

export default SurferSpin;
