/**
 * Pure math for the cylinder 3D effect — the strip bent into a closed barrel.
 *
 * Where the drum is a reel (a fixed angular step, the surplus faces hidden round the
 * back), this is a surface: the radius comes from the strip's own length, so the slides
 * wrap it exactly once, and a face's angle is its PIXEL distance along the strip rather
 * than a step count. That is what keeps `slidesPerView: 'auto'` — faces of different
 * widths — and a drag continuous: the barrel turns by exactly as much as the finger moved.
 *
 *   angle = 360 * (distance along the strip) / circumference
 *   radius = circumference / 2π
 *
 * The other half of the illusion is the light. A flat plane cannot bend, so a cylinder
 * out of DOM elements is always a polygon; what stops it reading as a ring of plates is
 * shading that varies with the face's angle in WORLD space — a diffuse ramp that does not
 * move when the barrel turns, plus a tight highlight where the surface faces the light.
 * Adjacent faces then differ by one small step of a smooth curve instead of carrying their
 * own separate gradients.
 */

import type { ComputedSlide } from '../types';
import type { EffectCtx, ShadowSpec, SlideStyle } from '../../vue/effects/base';
import { wrapRingProgress } from './ring';

export interface CylinderParams {
  /** Barrel radius in px; `'auto'` derives it from the strip's own length. */
  radius: number | 'auto';
  /** Where the light sits, in degrees round the barrel. 0 is on the camera axis. */
  light: number;
  /** How dark a face gets once it has turned away from the light. 0 disables it. */
  shade: number;
  /** Strength of the highlight where the surface faces the light. 0 disables it. */
  specular: number;
  /** Tightness of that highlight — higher is smaller and sharper. */
  gloss: number;
  /**
   * Degrees the highlight sits off the light itself. A hotspot dead on the light lands
   * square on the front face and washes the whole of it; a few degrees to one side reads
   * as a highlight on a curved surface, which is what the reference this came from does.
   */
  highlight: number;
  /**
   * Cants the whole barrel, in degrees: positive tips the near side down and the far side
   * up, so you look along the surface rather than straight at it. This is what makes a
   * cylinder read as one — dead-on it is a curved band of faces.
   */
  tilt: number;
  /** Drop the faces on the far side of the barrel. */
  hideBackFace: boolean;
}

const DEG = Math.PI / 180;

/** Round to 3 decimals — keeps the transform string short and stable. */
const fix3 = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Chrome/Safari need the rotation in the sign the spec gives; this is the hook the drum
 * uses for the same purpose, kept local so the two effects cannot drift apart silently.
 */
const rotateFix = (deg: number): number => (Object.is(deg, -0) ? 0 : deg);

/** The barrel a strip of this length closes into. */
export function cylinderRadius(circumference: number): number {
  if (!(circumference > 0)) return 0;
  return circumference / (2 * Math.PI);
}

/**
 * How far this face's centre sits from the window's centre, along the strip. Positive is
 * further along (the faces still to come), which is the direction the barrel rolls away.
 */
export function cylinderDistance(slide: ComputedSlide<unknown>, ctx: EffectCtx): number {
  return slide.offset + slide.size / 2 - (ctx.containerSize / 2 - ctx.state.translate);
}

/**
 * Angle round the barrel, normalized to (-180, 180] so the far half sits behind rather
 * than hanging off one shoulder of the front face. Folded over the CIRCUMFERENCE, so a
 * strip longer than one turn keeps wrapping instead of spiralling away.
 */
export function cylinderAngle(distance: number, circumference: number): number {
  if (!(circumference > 0)) return 0;
  return (360 * wrapRingProgress(distance, circumference)) / circumference;
}

/**
 * The two lighting terms for a face at `world` degrees from the camera axis: a Lambert
 * ramp that reaches `shade` by the quarter turn and holds it round the back, and a
 * `cos^gloss` highlight `highlight` degrees to one side of the light.
 *
 * The two directions are deliberately separate. Sharing one would put the hotspot square
 * on the front face, where it covers the whole of it and reads as fog rather than as a
 * highlight on something curved.
 */
export function cylinderLight(
  world: number,
  params: CylinderParams,
): { shade: number; specular: number } {
  const facing = Math.max(0, Math.cos((world - params.light) * DEG));
  const mirror = Math.max(0, Math.cos((world - params.light + params.highlight) * DEG));
  return {
    shade: params.shade > 0 ? params.shade * (1 - facing) : 0,
    specular: params.specular > 0 ? params.specular * mirror ** params.gloss : 0,
  };
}

export function cylinderSlideStyle(
  slide: ComputedSlide<unknown>,
  ctx: EffectCtx,
  params: CylinderParams,
): SlideStyle {
  const isHorizontal = ctx.axis === 'horizontal';
  const circumference = ctx.state.virtualSize;
  const radius = params.radius === 'auto' ? cylinderRadius(circumference) : params.radius;
  const angle = cylinderAngle(cylinderDistance(slide, ctx), circumference);

  // Pull the face from its flow position onto the barrel's axis. cssMode keeps the wrapper
  // scrolling, so the live translate has to come back out (as in the flip effect).
  const lead =
    (ctx.containerSize - slide.size) / 2 - slide.offset - (ctx.cssMode ? ctx.state.translate : 0);

  // A face further along the strip sits at a POSITIVE distance, and has to appear further
  // along the axis: rotateY(+θ) swings it to +x, rotateX(+θ) swings it to -y, so the two
  // axes take opposite signs. (The drum negates the other way round because its angle
  // comes from `progress`, which runs negative for the slides still to come.) rtl flips
  // the horizontal one back, since there the strip runs the other way.
  const deg = isHorizontal ? (ctx.rtl ? -angle : angle) : -angle;
  const rotation = isHorizontal
    ? `rotateY(${fix3(rotateFix(deg))}deg)`
    : `rotateX(${fix3(rotateFix(deg))}deg)`;
  const tx = isHorizontal ? lead : 0;
  const ty = isHorizontal ? 0 : lead;

  // Leaning turns the barrel about the axis ACROSS its own rotation axis, so the near side
  // of it drops and the far side lifts (sideways, for a vertical slider). Applied BEFORE
  // the hub shift, so the lean pivots on the centred face: that face stays where it is
  // while the rest of the barrel swings around it.
  const lean = isHorizontal
    ? `rotateX(${fix3(rotateFix(params.tilt))}deg)`
    : `rotateY(${fix3(rotateFix(params.tilt))}deg)`;

  // Centre the face, push the hub back by the radius so the front of the barrel sits in
  // the window's own plane, then roll out to this face's place on the surface. An upright
  // barrel emits neither the lean nor a second hub shift.
  const segments = [
    `translate3d(${fix3(tx)}px, ${fix3(ty)}px, ${params.tilt ? '0px' : `${fix3(-radius)}px`})`,
  ];
  if (params.tilt) segments.push(lean, `translateZ(${fix3(-radius)}px)`);
  segments.push(rotation, `translateZ(${fix3(radius)}px)`);
  const transform = segments.join(' ');

  // At the quarter turn a face is edge-on. Decided by angle rather than by the sign of its
  // cosine: cos flips exactly there, so a float's last bit would otherwise decide whether
  // the edge-on face is drawn and the barrel's silhouette would come out lopsided.
  const edgeOn = Math.abs(angle) >= 90;

  return {
    transform,
    // Where this face sits on a closed path, so one crossing the back is not animated the
    // long way round, straight across the front (see SlideStyle.seamAngle).
    seamAngle: fix3(angle),
    opacity: params.hideBackFace && edgeOn ? 0 : 1,
  };
}

export function cylinderShadows(
  slide: ComputedSlide<unknown>,
  ctx: EffectCtx,
  params: CylinderParams,
): ShadowSpec[] {
  if (params.shade <= 0 && params.specular <= 0) return [];

  const angle = cylinderAngle(cylinderDistance(slide, ctx), ctx.state.virtualSize);
  const { shade, specular } = cylinderLight(angle, params);

  // Two elements rather than one blended colour: each carries its own opacity, which is a
  // property CSS transitions, so the lighting glides with the barrel instead of stepping
  // once per commit.
  return [
    {
      className: 'v-surfer-slide-shadow v-surfer-slide-shadow-cylinder-shade',
      opacity: fix3(shade),
    },
    {
      className: 'v-surfer-slide-shadow v-surfer-slide-shadow-cylinder-spec',
      opacity: fix3(specular),
    },
  ];
}
