/**
 * Pure math for the deck 3D effect — a fanned stack of cards.
 *
 * Every slide is pulled onto the centre of the window and then fanned out by whole steps:
 *
 *   translate3d(centre ± spread * step, 0, -depth * |step|)
 *
 * No rotation and, by default, no scaling: the container's perspective is what shrinks the
 * cards as they recede, which is what keeps a deck reading as one stack seen face-on
 * rather than a carousel curving away.
 *
 * The fan is a closed ring (see `./ring`): the card half a list away sits at the far edge
 * of the stack rather than trailing off one side, and `limit` pins anything deeper so a
 * long list piles up at the back instead of marching off screen.
 *
 * The animation this exists for is the paint order, not the geometry. A card being promoted
 * to the front travels BEHIND the stack and only takes the top once it lands — painting it
 * in front for the whole trip makes it cut straight through the cards it passes.
 */

import type { ComputedSlide } from '../types';
import type { EffectCtx, ShadowSpec, SlideStyle } from '../../vue/effects/base';
import { ringAngle, wrapRingProgress } from './ring';

export interface DeckParams {
  /**
   * How far each step fans out along the axis. A number is px; a string is any CSS length,
   * so `'12%'` spreads by a share of the card's OWN width and stays put as it resizes.
   */
  spread: number | string;
  /** How far each step recedes from the viewer, in px. */
  depth: number;
  /** How many cards deep the stack goes each side; `'auto'` is half the list. */
  limit: number | 'auto';
  /** Size of the deepest card, as a fraction. `1` leaves the perspective to do the work. */
  scale: number;
  /** Opacity of the deepest card. `1` disables the falloff. */
  opacity: number;
  /**
   * Send the arriving card behind the stack for the length of the move, so it slides in
   * from under the others and takes the front only on arrival.
   */
  shuffle: boolean;
  slideShadows: boolean;
}

/** Round to 3 decimals — keeps the transform string short and stable. */
const fix3 = (n: number): number => Math.round(n * 1000) / 1000;

/** A CSS length from a param: numbers are px, strings pass through. */
const length = (value: number | string): string =>
  typeof value === 'string' ? value : `${value}px`;

/**
 * Resolve `limit: 'auto'` against the slide count: half the list either side of the front
 * card, which is the whole ring for an odd list and all but the seam card for an even one.
 * Never zero, or the deck would collapse into a single card.
 */
export function deckLimit(limit: number | 'auto', slideCount: number): number {
  if (typeof limit === 'number') return limit;
  return Math.max(1, Math.floor((slideCount - 1) / 2));
}

/**
 * Which step of the fan a slide sits on, before the stack depth pins it: 0 at the front,
 * positive for the cards ahead of it, negative for those behind. Unpinned, so a card
 * changing sides at the seam still reads as the jump it is.
 */
function ringStep(progress: number, slideCount: number): number {
  // Progress runs negative for slides still to come, and the deck fans those out to the
  // leading side, so the sign flips here. `|| 0` keeps a negative zero out of the output.
  return -wrapRingProgress(progress, slideCount) || 0;
}

/**
 * Which step of the fan a slide sits on: 0 at the front, positive for the cards ahead of
 * it, negative for those behind. Wrapped over the list, then pinned to the stack depth.
 */
export function deckStep(progress: number, slideCount: number, limit: number): number {
  const step = ringStep(progress, slideCount);
  return Math.max(-limit, Math.min(limit, step));
}

export function deckSlideStyle(
  slide: ComputedSlide<unknown>,
  ctx: EffectCtx,
  params: DeckParams,
): SlideStyle {
  const isHorizontal = ctx.axis === 'horizontal';
  const slideCount = ctx.state.slides.length;
  const limit = deckLimit(params.limit, slideCount);
  // Unpinned step, kept for `seamAngle` below; `step` is the same value pinned by deckStep.
  const ringed = ringStep(slide.progress, slideCount);
  const step = Math.max(-limit, Math.min(limit, ringed));
  const depth = Math.abs(step);

  // Pull the card from its flow position onto the centre of the window. cssMode keeps the
  // wrapper scrolling, so the live translate has to come back out (as in the flip effect).
  const lead =
    (ctx.containerSize - slide.size) / 2 - slide.offset - (ctx.cssMode ? ctx.state.translate : 0);

  // rtl mirrors the fan, since the leading side is the other one.
  const fan = fix3(ctx.rtl && isHorizontal ? -step : step);
  const spread = `calc(${fix3(lead)}px + (${length(params.spread)} * ${fan}))`;
  const across = fix3(-params.depth * depth);

  let transform = isHorizontal
    ? `translate3d(${spread}, 0px, ${across}px)`
    : `translate3d(0px, ${spread}, ${across}px)`;
  // Both drop out entirely when unused, so a plain deck emits nothing but the fan.
  const scale = fix3(1 - (1 - params.scale) * depth);
  if (scale !== 1) transform += ` scale(${scale})`;

  // Paint by depth, so the front card covers its neighbours and they cover the ones behind.
  // While a move is in flight the arriving card gives up the top of the stack and travels
  // under everything instead; it is the ACTIVE slide that is arriving, because the engine
  // has already committed the move's destination by the time this runs.
  const arriving = params.shuffle && ctx.state.animating && slide.progress === 0;
  const zIndex = arriving ? 0 : Math.max(1, slideCount - depth);

  return {
    transform,
    // Where this card sits on the ring, so the runner can spot the wrap and not animate a
    // card the whole way across the fan when it changes sides. Taken UNPINNED, or a card
    // held at the stack's back edge would look like it never moved. See SlideStyle.seamAngle.
    seamAngle: fix3(ringAngle(ringed, slideCount)),
    opacity: params.opacity >= 1 ? 1 : fix3(1 - (1 - params.opacity) * (depth / limit)),
    zIndex,
  };
}

export function deckShadows(
  slide: ComputedSlide<unknown>,
  ctx: EffectCtx,
  params: DeckParams,
): ShadowSpec[] {
  const slideCount = ctx.state.slides.length;
  const limit = deckLimit(params.limit, slideCount);
  const depth = Math.abs(deckStep(slide.progress, slideCount, limit));

  return [
    {
      className: 'v-surfer-slide-shadow v-surfer-slide-shadow-deck',
      opacity: fix3(Math.min(1, depth / limit)),
    },
  ];
}
