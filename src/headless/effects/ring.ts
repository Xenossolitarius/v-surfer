/**
 * Shared helper for effects that lay their slides around a CLOSED loop — the drum's
 * cylinder, the deck's fan.
 */

/**
 * A slide's progress folded onto the ring, so the slide half a list away sits at the far
 * side of the loop rather than trailing off one shoulder of the front one.
 *
 * The fold is over the SLIDE COUNT, not over the effect's own period: it is the list that
 * closes the loop. Whatever arc is left over lands at the back, where it cannot be seen,
 * instead of piling the surplus slides up on one side.
 *
 * The result runs over `[-count / 2, count / 2)`. The odd slide of an even list lands on
 * the negative side; that is the seam, and it sits at the back of the loop.
 */
export function wrapRingProgress(progress: number, slideCount: number): number {
  if (slideCount <= 0) return progress;
  return progress - slideCount * Math.round(progress / slideCount);
}

/** Where a wrapped progress sits on the ring, in degrees — a full list is a full turn. */
export function ringAngle(wrappedProgress: number, slideCount: number): number {
  if (slideCount <= 0) return 0;
  return (wrappedProgress / slideCount) * 360;
}
