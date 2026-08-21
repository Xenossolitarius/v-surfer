/**
 * Pure math for the step-through walk: turning a multi-slide jump into a run of single
 * hops, so a stacked effect shuffles through the cards in between instead of teleporting.
 *
 * The answer is a DIRECTION and a COUNT rather than a list of indices, because that is
 * what survives loop mode: hopping backward past the first slide has no index to name, and
 * under a loop buffer the rendered order rotates under you. `slideNext`/`slidePrev` already
 * know how to cross that boundary, so the walk just tells them which way and how often.
 */

export interface StepWalkInput {
  /** Where the slider is now. */
  from: number;
  /** Where it was asked to go. */
  to: number;
  /** How many slides there are to walk over. */
  total: number;
  /** Whether the ends join up, which is what allows the short way round. */
  loop: boolean;
  /** Longest walk worth taking; anything further goes straight there. 0 = no limit. */
  maxSteps: number;
}

export interface StepWalk {
  dir: 'next' | 'prev';
  steps: number;
}

/**
 * The walk to take, or null when there is nothing to walk — the target is already here,
 * it is a single hop (a plain move does that identically), or it is further than
 * `maxSteps`. Callers fall through to a direct move on null.
 */
export function stepWalk(input: StepWalkInput): StepWalk | null {
  const { from, to, total, loop, maxSteps } = input;
  if (total <= 0 || from === to) return null;

  const forward = loop ? (((to - from) % total) + total) % total : to - from;
  const backward = loop ? (((from - to) % total) + total) % total : from - to;

  // A tie is broken forward on purpose: the card exactly opposite has two equal paths, and
  // choosing between them by anything other than a fixed rule reads as a glitch.
  const goForward = loop ? forward <= backward : to > from;
  const steps = goForward ? forward : backward;

  if (steps <= 1) return null;
  if (maxSteps > 0 && steps > maxSteps) return null;

  return { dir: goForward ? 'next' : 'prev', steps };
}
