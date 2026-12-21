/**
 * Pure math for the drum 3D effect — a slot-machine reel.
 *
 * Every slide is a face on a cylinder. The face is pulled onto the drum axis (the
 * container centre along the active axis), then rotated out to the surface:
 *
 *   translate3d(lead, -radius) rotateX|rotateY(angle) translateZ(radius)
 *
 * The `-radius` pre-shift puts the drum axis one radius behind the container plane, so
 * the centred face lands exactly in that plane at its natural scale and the others
 * recede. Faces half a list away wrap onto the far side, which is what makes this a drum
 * rather than a curved coverflow: face 11 of a 10-face drum comes round the back.
 *
 * The reel shows five faces — the front one plus two either side, the rest hidden past the
 * ±90° silhouette. That is the design's own drum (10 tiles, 36° apart) and it holds for
 * any list length: `drumRotate` keeps the step and `drumAngle` parks the surplus at the
 * back, instead of widening the step until only three faces are left in front.
 */

import type { ComputedSlide, EngineState } from '../types';
import type { EffectCtx, ShadowSpec, SlideStyle } from '../../vue/effects/base';
import { getRotateFix } from '../../vue/effects/rotate-fix';
import { wrapRingProgress } from './ring';

/** What the drum does when a lean swings its faces past the edge of the window. */
export type DrumOverflow = 'fit' | 'spill' | 'clip';

export interface DrumParams {
  /**
   * `'fit'` (default) scales a canted drum down so it stays inside its window; `'spill'`
   * keeps it full size and lets the faces out of the box (the container stops clipping);
   * `'clip'` keeps it full size and lets the window cut it off.
   */
  overflow: DrumOverflow;
  /**
   * Degrees of drum rotation between adjacent faces, or `'auto'` to close the drum over
   * the rendered slides (never tighter than `MIN_AUTO_ROTATE`, never past a half turn).
   */
  rotate: number | 'auto';
  /**
   * Cants the whole barrel, in degrees, so you view it off its axis: positive lifts the
   * front of the drum and drops the back, negative the other way (sideways, for a vertical
   * slider). The centred face is the pivot — it stays put and merely tips, while the rest
   * of the drum swings around it.
   */
  tilt: number;
  /** Cylinder radius in px, or `'auto'` to fit the faces edge-to-edge. */
  radius: number | 'auto';
  /** Opacity floor at the quarter turn; `1` disables the falloff. */
  opacity: number;
  /** Hide the faces on the far side of the drum. */
  hideBackFace: boolean;
  slideShadows: boolean;
  /**
   * Paint the barrel itself behind the faces, so a drum with `spaceBetween` shows its own
   * surface between the faces instead of the page. `'auto'` paints it exactly when there
   * is a gap to close. It closes the gaps BETWEEN faces — a drum whose faces do not go all
   * the way round (a short list, no loop) is still open where no face sits.
   */
  body: boolean | 'auto';
}

const DEG = Math.PI / 180;

/**
 * Floor for `rotate: 'auto'` — the design's own STEP. Below this the visible arc flattens
 * into a wall, so long lists keep this angle and wrap their surplus faces onto the hidden
 * back of the drum. At exactly 10 faces this closes the cylinder, which is the drum the
 * design draws: the front face plus two either side.
 */
const MIN_AUTO_ROTATE = 36;

/** Floor for the fit scale, so an almost edge-on drum never collapses to nothing. */
const MIN_FIT_SCALE = 0.1;

/** Round to 3 decimals — keeps the transform string short and stable. */
const fix3 = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Resolve `rotate: 'auto'` against the slide count.
 *
 * Faces sit at multiples of `rotate` either side of the front one and each covers half a
 * step past its own centre, so `k` faces per side reach `(k + 0.5) * rotate`. That has to
 * carry to the ±90° silhouette or you see straight through the drum, which is the only
 * reason to open the step out beyond the design's own.
 *
 * Note what this deliberately does NOT do: spread the faces to close the cylinder over
 * the slide count. Closing it (360/count) means a short list gets a WIDER step, which
 * pushes its neighbours past the silhouette and leaves three faces showing instead of
 * five. The surplus arc is better spent as a gap on the hidden back — see `drumAngle`.
 */
export function drumRotate(rotate: number | 'auto', slideCount: number): number {
  if (typeof rotate === 'number') return rotate;
  const perSide = Math.max(0, Math.floor((slideCount - 1) / 2));
  return Math.min(180, Math.max(MIN_AUTO_ROTATE, 180 / (2 * perSide + 1)));
}

/** The radius whose `rotate`-degree faces are `pitch` long, i.e. contiguous. */
export function drumRadius(pitch: number, rotate: number): number {
  const half = Math.tan((rotate / 2) * DEG);
  return half === 0 ? 0 : pitch / 2 / half;
}

/**
 * Face pitch (size + spaceBetween) taken from the first grid step, so the whole drum
 * shares one radius even when `slidesPerView: 'auto'` gives the slides varying sizes.
 */
export function drumPitch(
  state: Pick<EngineState<unknown>, 'slidesGrid' | 'slidesSizesGrid'>,
): number {
  const grid = state.slidesGrid;
  if (grid.length >= 2) {
    const step = (grid[1] ?? 0) - (grid[0] ?? 0);
    if (step > 0) return step;
  }
  return state.slidesSizesGrid[0] ?? 0;
}

/**
 * How much a canted drum has to shrink to stay inside its window.
 *
 * Leaning swings the outer faces below the drum's upright box and tips the front face's top
 * edge toward the camera, so two points can leave the window: the bottom corner of the face
 * a quarter turn round the drum, and the top edge of the front face. The quarter-turn face
 * is edge-on, which is why its own WIDTH counts — turned side-on it lies along the drum's
 * depth, and the lean swings that depth down into the window's cross axis. Both points
 * project through the container's perspective and both invert directly for the scale, so
 * this needs no measuring and no iteration. 1 when the drum stands upright or may spill.
 */
export function drumFitScale(
  tilt: number,
  overflow: DrumOverflow,
  geom: { crossSize: number; radius: number; faceSize: number; perspective: number },
): number {
  if (overflow !== 'fit' || !tilt) return 1;

  const half = geom.crossSize / 2;
  if (half <= 0) return 1;

  const ct = Math.cos(tilt * DEG);
  const st = Math.sin(Math.abs(tilt) * DEG);
  const p = geom.perspective;
  const finite = Number.isFinite(p) && p > 0;
  const halfFace = geom.faceSize / 2;

  // The tipped front face's top edge — the nearest thing to the camera.
  const up = finite ? p / (p * ct + half * st) : ct > 0 ? 1 / ct : 1;

  // The bottom corner of the face a quarter turn round: sag, own height, own width.
  const reach = geom.radius * st + half * ct + halfFace * st;
  const depth = -geom.radius * ct + half * st - halfFace * ct;
  const den = finite ? reach * p + half * depth : reach;
  const down = den > 0 ? (finite ? (half * p) / den : half / den) : 1;

  return Math.max(MIN_FIT_SCALE, Math.min(1, up, down));
}

/**
 * Angular position on the drum, normalized to (-180, 180] so faces wrap round the back.
 *
 * The wrap is over the SLIDE COUNT, not the angle: it is the face one HALF of the list
 * away that belongs on the far side of the cylinder, whether or not the list happens to
 * fill a whole turn at this step. Wrapping the angle alone would hang every surplus face
 * off one shoulder of the front one — five above and none below at the head of the list —
 * whereas this hangs them symmetrically and leaves any leftover arc as a gap at the back,
 * where it cannot be seen. The angle is still normalized afterwards, so an explicit
 * `rotate` steep enough to over-fill the cylinder keeps wrapping sanely.
 */
export function drumAngle(progress: number, rotate: number, slideCount: number): number {
  const wrapped = wrapRingProgress(progress, slideCount);
  const a = (((wrapped * rotate) % 360) + 360) % 360;
  return a > 180 ? a - 360 : a;
}

/** Falloff from the design: 1 at centre, easing to `floor` at the quarter turn. */
function faceOpacity(angle: number, floor: number): number {
  if (floor >= 1) return 1;
  const t = Math.min(Math.abs(angle) / 90, 1);
  return fix3(Math.max(floor, 1 - (1 - floor) * Math.pow(t, 1.4)));
}

export function drumSlideStyle(
  slide: ComputedSlide<unknown>,
  ctx: EffectCtx,
  params: DrumParams,
): SlideStyle {
  const rotateFix = getRotateFix();
  const isHorizontal = ctx.axis === 'horizontal';
  const slideCount = ctx.state.slides.length;
  const rotate = drumRotate(params.rotate, slideCount);
  const pitch = drumPitch(ctx.state);
  const radius = params.radius === 'auto' ? drumRadius(pitch, rotate) : params.radius;
  const angle = drumAngle(slide.progress, rotate, slideCount);

  // Pull the face from its flow position onto the drum axis. cssMode keeps the wrapper
  // scrolling, so the live translate has to come back out (as in the flip effect).
  const lead =
    (ctx.containerSize - slide.size) / 2 - slide.offset - (ctx.cssMode ? ctx.state.translate : 0);

  // Horizontal rolls the passed face toward the start of the axis, so the sign flips —
  // and flips back under rtl, where the start is on the right.
  const deg = isHorizontal ? (ctx.rtl ? angle : -angle) : angle;
  const rotation = isHorizontal
    ? `rotateY(${fix3(rotateFix(deg))}deg)`
    : `rotateX(${fix3(rotateFix(deg))}deg)`;
  const tx = isHorizontal ? lead : 0;
  const ty = isHorizontal ? 0 : lead;

  // Leaning turns the barrel about the axis ACROSS its own rotation axis, so the front of
  // the drum lifts and the back drops (sideways, for a vertical slider). Applying it before
  // the hub shift pivots the lean on the centred face, which therefore stays where it is
  // while the rest of the drum swings around it. No lean, no extra segments.
  const lean = params.tilt
    ? isHorizontal
      ? `rotateX(${fix3(rotateFix(params.tilt))}deg)`
      : `rotateY(${fix3(rotateFix(params.tilt))}deg)`
    : '';

  // Centre first, then shrink, then lean, then roll to this face's place on the drum. The
  // fit scale sits INSIDE the centring translate so it shrinks the barrel without dragging
  // the front face off centre — and both it and the lean drop out entirely when unused, so
  // an upright drum emits exactly what it always did.
  // drumFitScale answers 1 for an upright or non-'fit' drum, so skip building its geometry then.
  const scale =
    params.tilt && params.overflow === 'fit'
      ? fix3(
          drumFitScale(params.tilt, params.overflow, {
            crossSize: ctx.crossSize,
            radius,
            // The pitch, not this slide's own size: every face has to share one scale or the
            // drum stops being a drum.
            faceSize: pitch,
            perspective: ctx.perspective,
          }),
        )
      : 1;
  let transform = `translate3d(${fix3(tx)}px, ${fix3(ty)}px, ${params.tilt ? '0px' : `${fix3(-radius)}px`})`;
  if (scale !== 1) transform += ` scale3d(${scale}, ${scale}, ${scale})`;
  if (params.tilt) transform += ` ${lean} translateZ(${fix3(-radius)}px)`;
  transform += ` ${rotation} translateZ(${fix3(radius)}px)`;

  const cos = Math.cos(angle * DEG);
  // The quarter turn itself, by angle rather than by `cos <= 0`: cos flips sign exactly
  // there, so a float's last bit would otherwise decide whether the edge-on face is drawn
  // and the drum's silhouette would come out lopsided.
  const edgeOn = Math.abs(angle) >= 90;

  return {
    transform,
    // The cylinder is a closed path: report where this face is on it, so a face leaving one
    // end and re-appearing at the other is not animated the long way round (see SlideStyle).
    seamAngle: angle,
    opacity: params.hideBackFace && edgeOn ? 0 : faceOpacity(angle, params.opacity),
    // Paint order by depth — the kit's stand-in for the design's cos sort.
    zIndex: Math.round((cos + 1) * 50),
  };
}

/** Whether the barrel gets painted: `'auto'` means "only if the faces have come apart". */
export function drumBodyOn(body: boolean | 'auto', gap: number): boolean {
  return body === 'auto' ? gap > 0 : body;
}

/**
 * The box a barrel panel occupies: the face, grown by half the gap at each end along the
 * axis of travel, so two neighbours meet exactly in the middle of the gap between them.
 * Returned as a style object rather than a transform — a transform would rotate the
 * overhang out of the barrel's surface.
 */
function drumBodyBox(gap: number, isHorizontal: boolean): Record<string, string> {
  const half = `${gap / 2}px`;
  const grown = `calc(100% + ${gap}px)`;
  return isHorizontal
    ? { left: `-${half}`, top: '0px', width: grown, height: '100%' }
    : { left: '0px', top: `-${half}`, width: '100%', height: grown };
}

export function drumShadows(
  slide: ComputedSlide<unknown>,
  ctx: EffectCtx,
  params: DrumParams,
): ShadowSpec[] {
  const isHorizontal = ctx.axis === 'horizontal';
  const slideCount = ctx.state.slides.length;
  const angle = drumAngle(slide.progress, drumRotate(params.rotate, slideCount), slideCount);
  const t = Math.min(Math.abs(angle) / 90, 1);

  // The edge that rotates away from the viewer is the one that darkens: the top edge as
  // a vertical face rides up, the leading edge as a horizontal face rolls off.
  const receding = isHorizontal && ctx.rtl ? -angle : angle;
  const beforeDir = isHorizontal ? 'left' : 'top';
  const afterDir = isHorizontal ? 'right' : 'bottom';

  // The barrel and the face shadows share one box: a darkening that stopped at the face
  // would leave a bright strip down every gap, next to a face that may be nearly edge-on.
  const body = drumBodyOn(params.body, ctx.gap);
  const box = body ? drumBodyBox(ctx.gap, isHorizontal) : undefined;

  const faces: ShadowSpec[] = params.slideShadows
    ? [
        {
          className: `v-surfer-slide-shadow v-surfer-slide-shadow-${beforeDir} v-surfer-slide-shadow-drum`,
          opacity: receding > 0 ? t : 0,
          ...(box ? { style: box } : {}),
        },
        {
          className: `v-surfer-slide-shadow v-surfer-slide-shadow-${afterDir} v-surfer-slide-shadow-drum`,
          opacity: receding < 0 ? t : 0,
          ...(box ? { style: box } : {}),
        },
      ]
    : [];

  // Appended, not prepended: the panel sits behind the face by z-index (effect-drum.css),
  // never by DOM order.
  return box
    ? [...faces, { className: 'v-surfer-slide-shadow-drum-body', opacity: 1, style: box }]
    : faces;
}
