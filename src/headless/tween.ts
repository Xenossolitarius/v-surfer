/**
 * Frame maths for a JS-driven transition — the pure half of the tween module.
 *
 * A CSS transition can only follow a cubic bezier. Anything else — a spring, a bounce
 * that oscillates, a curve you wrote yourself — has to be driven a frame at a time, and
 * that means turning elapsed time into a position. This does exactly that, and nothing
 * else: no timers, no DOM, no engine.
 */

/** A move to interpolate: where it started, where it lands, and how long it may take. */
export interface TweenPlan {
  from: number;
  to: number;
  /** Milliseconds. Zero (or less) means there is nothing to animate. */
  duration: number;
}

/** The default curve: fast away, gentle in — a JS twin of `ease-out`. */
export const EASE_OUT_CUBIC = (t: number): number => 1 - (1 - t) ** 3;

/**
 * Where the strip should sit `elapsed` ms into `plan`, following `ease`.
 *
 * The final frame is the plan's own target, never the curve's value there: an easing
 * that overshoots (or one that simply does not end at 1) must still leave the strip on
 * the slide, and a broken easing must not strand it — a non-finite result holds position
 * rather than throwing the translate away.
 */
export function tweenAt(
  plan: TweenPlan,
  elapsed: number,
  ease: (t: number) => number,
): { value: number; done: boolean } {
  const { from, to, duration } = plan;
  if (!(duration > 0) || elapsed >= duration) return { value: to, done: true };
  const t = Math.max(0, elapsed / duration);
  const eased = ease(t);
  if (!Number.isFinite(eased)) return { value: from, done: false };
  return { value: from + (to - from) * eased, done: false };
}
