import type { ComputedSlide } from '../types';
import type { EffectCtx, ShadowSpec, SlideStyle } from '../../vue/effects/base';
import { getRotateFix } from '../../vue/effects/rotate-fix';

/** Per-direction (prev/next) transform spec. */
export interface CreativeTransformSpec {
  translate: (string | number)[];
  rotate: number[];
  scale: number;
  opacity: number;
  shadow?: boolean;
  origin?: string;
}

export interface CreativeParams {
  limitProgress: number;
  shadowPerProgress: boolean;
  progressMultiplier: number;
  perspective: boolean;
  prev: CreativeTransformSpec;
  next: CreativeTransformSpec;
}

/** The spec a slide at progress 0 uses; read-only, shared (never escapes the style builders). */
const NEUTRAL_SPEC: CreativeTransformSpec = {
  translate: [0, 0, 0],
  rotate: [0, 0, 0],
  scale: 1,
  opacity: 1,
};

/** Convert a translate value: strings pass through as-is, numbers get a px suffix. */
function getTranslateValue(value: string | number): string {
  if (typeof value === 'string') return value;
  return `${value}px`;
}

/**
 * Compute per-slide style for the creative effect.
 *
 * Port of frozen effect-creative.ts `setTranslate`, adapted for the kit:
 *
 * - `slide.progress` is used for BOTH the `progress` and `originalProgress` roles.
 *   Frozen distinguishes them only for the non-centeredSlides path (which reduces the
 *   scale/opacity multiplier). Creative is almost always used with centeredSlides, where
 *   frozen uses `progress` for both anyway — so this simplification is safe for the
 *   common case. (Note: `ComputedSlide` does not expose `originalProgress`.)
 *
 * - The frozen `isCenteredSlides` branch that writes `wrapperEl.style.transform` is
 *   intentionally omitted. Creative uses `virtualTranslate`, so the wrapper is already
 *   un-transformed; the wrapper-centering offset is a host/engine concern.
 */
export function creativeSlideStyle(
  slide: ComputedSlide<unknown>,
  ctx: EffectCtx,
  params: CreativeParams,
): SlideStyle {
  const fix = getRotateFix();
  const isHorizontal = ctx.axis === 'horizontal';
  const multiplier = params.progressMultiplier;
  const limitProgress = params.limitProgress;

  // Unclamped progress used only for zIndex calculation (matches frozen slideProgress)
  const slideProgress = slide.progress;
  const progress = Math.min(Math.max(slide.progress, -limitProgress), limitProgress);

  // Kit simplification: use `progress` for both `progress` and `originalProgress` roles.
  // See jsdoc above for rationale.
  const originalProgress = progress;

  const offset = slide.offset;

  // Base translate: when cssMode, the wrapper is not translated so we must account for it
  const base = ctx.cssMode ? -offset - ctx.state.translate : -offset;

  // Pick transform spec based on progress direction
  let data: CreativeTransformSpec = NEUTRAL_SPEC;
  // Shadow visibility (frozen's `custom` flag) is recomputed in creativeShadows.
  if (progress < 0) {
    data = params.next;
  } else if (progress > 0) {
    data = params.prev;
  }

  // Build calc()-based translate strings (the base offset rides the axis, the others are 0)
  const pm = Math.abs(progress * multiplier);
  const dt = data.translate;
  const tx = isHorizontal ? base : 0;
  const ty = isHorizontal ? 0 : base;
  const c0 = `calc(${tx}px + (${getTranslateValue(dt[0]!)} * ${pm}))`;
  const c1 = `calc(${ty}px + (${getTranslateValue(dt[1]!)} * ${pm}))`;
  const c2 = `calc(0px + (${getTranslateValue(dt[2]!)} * ${pm}))`;

  // Build rotate values
  const dr = data.rotate;
  const r0 = dr[0]! * pm;
  const r1 = dr[1]! * pm;
  const r2 = dr[2]! * pm;

  const zIndex = -Math.abs(Math.round(slideProgress)) + ctx.state.slidesSizesGrid.length;

  const translateString = `${c0}, ${c1}, ${c2}`;
  const rotateString = `rotateX(${fix(r0)}deg) rotateY(${fix(r1)}deg) rotateZ(${fix(r2)}deg)`;

  // Scale and opacity use originalProgress (= progress in this kit — see simplification note above)
  const scaleVal =
    originalProgress < 0
      ? 1 + (1 - data.scale) * originalProgress * multiplier
      : 1 - (1 - data.scale) * originalProgress * multiplier;

  const opacityVal =
    originalProgress < 0
      ? 1 + (1 - data.opacity) * originalProgress * multiplier
      : 1 - (1 - data.opacity) * originalProgress * multiplier;

  const scaleString = `scale(${scaleVal})`;
  const transform = `translate3d(${translateString}) ${rotateString} ${scaleString}`;

  const result: SlideStyle = {
    transform,
    opacity: opacityVal,
    zIndex,
  };

  if (data.origin) {
    result.transformOrigin = data.origin;
  }

  return result;
}

/**
 * Compute shadow specs for the creative effect.
 *
 * Frozen logic: shadow is shown when `(custom && data.shadow) || !custom`.
 * A single `.v-surfer-slide-shadow.v-surfer-slide-shadow-creative` element is used.
 * Opacity is clamped to [0, 1]; source is |shadowPerProgress ? progress*(1/limitProgress) : progress|.
 */
export function creativeShadows(
  slide: ComputedSlide<unknown>,
  _ctx: EffectCtx,
  params: CreativeParams,
): ShadowSpec[] {
  const limitProgress = params.limitProgress;
  const progress = Math.min(Math.max(slide.progress, -limitProgress), limitProgress);

  let data: CreativeTransformSpec = NEUTRAL_SPEC;
  let custom = false;
  if (progress < 0) {
    data = params.next;
    custom = true;
  } else if (progress > 0) {
    data = params.prev;
    custom = true;
  }

  const showShadow = (custom && !!data.shadow) || !custom;
  if (!showShadow) return [];

  const shadowOpacity = params.shadowPerProgress ? progress * (1 / limitProgress) : progress;
  const opacity = Math.min(Math.max(Math.abs(shadowOpacity), 0), 1);

  return [
    {
      className: 'v-surfer-slide-shadow v-surfer-slide-shadow-creative',
      opacity,
    },
  ];
}
