/**
 * Pure math for a slot-wheel spin — several turns of the strip, landing on a chosen symbol.
 *
 * A single `slideTo` cannot express this: it resolves an index against the snap grid, so a
 * beyond-count index clamps, and under loop the translate only ever spans one strip while
 * the order rotates underneath. A spin is therefore a DISTANCE, driven frame by frame, with
 * `engine.loopWrap()` rotating the strip under it — the same thing a finger does when it
 * drags a looped wheel round and round.
 *
 * The distance is a sum of the slides actually passed, not `turns × strip`: on a wheel of
 * unequal symbols (`slidesPerView: 'auto'`) an averaged distance would land between two.
 */

export interface SpinTravelInput {
  /** Where the wheel is now. */
  fromRealIndex: number;
  /** The symbol it must land on. */
  toRealIndex: number;
  /** How many symbols the wheel has. */
  count: number;
  /** Whole revolutions before the landing walk. */
  turns: number;
  /** Which way it turns. */
  direction: 'next' | 'prev';
  /** Each symbol's size along the axis, indexed by realIndex (= slidesSizesGrid). */
  sizes: number[];
  /** spaceBetween: the snap grid steps by size + gap. */
  gap: number;
}

export interface SpinTravel {
  /** Slides to pass: whole turns plus the walk to the target. */
  steps: number;
  /** How far that is, in px. */
  distance: number;
}

/** Positive modulo — `-1 % 12` is `-1` in JS, and a wheel has no negative positions. */
const wrapIndex = (i: number, count: number): number => ((i % count) + count) % count;

export function spinTravel(input: SpinTravelInput): SpinTravel {
  const { fromRealIndex, toRealIndex, count, turns, direction, sizes, gap } = input;
  if (!(count > 0)) return { steps: 0, distance: 0 };

  const walk =
    direction === 'next'
      ? wrapIndex(toRealIndex - fromRealIndex, count)
      : wrapIndex(fromRealIndex - toRealIndex, count);
  const steps = Math.max(0, Math.floor(turns)) * count + walk;

  // The snap grid steps by (size + gap), so the travel is the sum of those steps over the
  // slides left behind: going next that is `from`, from+1, …; going prev it is from-1, ….
  // A missing size (a strip measured before layout) falls back to the first known one so a
  // spin still travels rather than freezing at 0.
  const fallback = sizes.find((n) => n > 0) ?? 0;
  let distance = 0;
  for (let i = 0; i < steps; i += 1) {
    const at =
      direction === 'next'
        ? wrapIndex(fromRealIndex + i, count)
        : wrapIndex(fromRealIndex - i - 1, count);
    distance += (sizes[at] ?? fallback) + gap;
  }
  return { steps, distance };
}

/**
 * The default spin curve: the distance covered by a wheel that is shoved, coasts, then
 * slows to a stop — the integral of a trapezoidal velocity profile.
 *
 *   velocity   0 →1 over the first ACCEL, flat, then 1→0 over the last DECEL
 *   distance   this function, normalised so t=1 lands exactly on the target
 *
 * Written as a profile rather than a hand-picked bezier because the three phases are the
 * thing being described: a curve that reaches 40% of the distance in the first tenth has
 * no wind-up at all, whatever its shape looks like plotted. The long DECEL is what reads
 * as momentum — most of the duration is spent arriving.
 *
 * Any `(t: number) => number` works instead; only t=0 → 0 and t=1 → 1 are required.
 */
const ACCEL = 0.12;
const DECEL = 0.55;
const COAST = 1 - ACCEL - DECEL;
/** Area under the velocity profile: the trapezoid's two ramps plus its flat top. */
const SPIN_AREA = ACCEL / 2 + COAST + DECEL / 2;

export const EASE_SPIN = (t: number): number => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (t < ACCEL) return (t * t) / (2 * ACCEL) / SPIN_AREA;
  if (t < ACCEL + COAST) return (ACCEL / 2 + (t - ACCEL)) / SPIN_AREA;
  const u = t - ACCEL - COAST;
  return (ACCEL / 2 + COAST + (u - (u * u) / (2 * DECEL))) / SPIN_AREA;
};
