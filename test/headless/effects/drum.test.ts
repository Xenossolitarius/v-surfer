import { describe, it, expect } from 'vitest';
import {
  drumAngle,
  drumFitScale,
  drumRadius,
  drumRotate,
  drumPitch,
  drumSlideStyle,
  drumShadows,
  drumBodyOn,
} from '../../../src/headless/effects/drum';

/**
 * Container 400 along the axis, faces of 100 with no spaceBetween:
 * slidesGrid steps by 100 → pitch 100 → auto radius = (100/2)/tan(18°) = 153.884
 * A face is centred at (400-100)/2 = 150, so lead = 150 - slide.offset.
 *
 * Ten slides, because that is the drum the design draws: 10 tiles one STEP (36°) apart,
 * which is the count at which a face per 36° closes the cylinder exactly.
 */
const SLIDE_COUNT = 10;

const ctx = (over: Record<string, unknown> = {}) => ({
  axis: 'vertical' as const,
  rtl: false,
  cssMode: false,
  state: {
    translate: 0,
    slidesGrid: Array.from({ length: SLIDE_COUNT }, (_, i) => i * 100),
    slidesSizesGrid: Array.from({ length: SLIDE_COUNT }, () => 100),
    slides: Array.from({ length: SLIDE_COUNT }, (_, i) => i),
  } as any,
  containerSize: 400,
  crossSize: 400,
  gap: 0,
  perspective: 1200,
  ...over,
});

const slide = (index: number, progress: number) =>
  ({ index, offset: index * 100, size: 100, progress }) as any;

const params = {
  rotate: 36,
  overflow: 'clip' as const,
  radius: 'auto' as number | 'auto',
  opacity: 0.5,
  hideBackFace: true,
  slideShadows: true,
  body: 'auto' as boolean | 'auto',
};

describe('drumRadius', () => {
  it('fits the faces edge-to-edge: r = (pitch/2)/tan(rotate/2)', () => {
    // 10 faces of 100 at 36° close a drum of radius 50/tan(18°)
    expect(drumRadius(100, 36)).toBeCloseTo(153.884, 3);
  });

  it('grows as the angle between faces shrinks', () => {
    expect(drumRadius(100, 18)).toBeGreaterThan(drumRadius(100, 36));
  });
});

describe('drumRotate', () => {
  it('keeps the design step whenever the list can fill the visible half', () => {
    // The design's own drum: 10 tiles, 36° apart. Anything longer keeps that step and
    // wraps the surplus onto the hidden back, so the reel always reads the same.
    expect(drumRotate('auto', 10)).toBe(36);
    expect(drumRotate('auto', 8)).toBe(36);
    expect(drumRotate('auto', 6)).toBe(36);
    expect(drumRotate('auto', 5)).toBe(36);
    expect(drumRotate('auto', 30)).toBe(36);
    expect(drumRotate('auto', 12)).toBe(36);
  });

  it('opens the step out when too few faces would leave a hole in the arc', () => {
    // The faces either side of the front one have to reach the ±90° silhouette, or you
    // see straight through the drum. k faces per side cover (k + 0.5) * rotate.
    expect(drumRotate('auto', 4)).toBe(60); // 1 per side → 1.5 * 60 = 90
    expect(drumRotate('auto', 3)).toBe(60);
    expect(drumRotate('auto', 2)).toBe(180);
    expect(drumRotate('auto', 1)).toBe(180);
    expect(drumRotate('auto', 0)).toBe(180);
  });

  it('passes an explicit angle straight through', () => {
    expect(drumRotate(24, 8)).toBe(24);
    expect(drumRotate(120, 100)).toBe(120);
  });
});

describe('drumSlideStyle — auto rotate', () => {
  it('spaces the faces at the design step', () => {
    // 10 slides → 36° per face; slide 2 is one face along
    const auto = { ...params, rotate: 'auto' as const };
    expect(drumSlideStyle(slide(2, 1), ctx(), auto).transform).toContain('rotateX(36deg)');
  });

  it('feeds the shadows the same resolved angle', () => {
    const auto = { ...params, rotate: 'auto' as const };
    const [before] = drumShadows(slide(2, 1), ctx(), auto);
    expect(before.opacity).toBe(0.4); // 36/90
  });
});

describe('how much of the drum you can see', () => {
  /** Every visible face's angle, for a drum of `count` slides with `active` centred. */
  const visibleAngles = (count: number, active: number, rotate: number | 'auto' = 'auto') => {
    const resolved = drumRotate(rotate, count);
    return Array.from({ length: count }, (_, i) => drumAngle(active - i, resolved, count))
      .filter((a) => Math.abs(a) < 90)
      .sort((a, b) => a - b);
  };

  it('shows five faces, like the design: the front one plus two either side', () => {
    expect(visibleAngles(10, 0)).toEqual([-72, -36, 0, 36, 72]);
  });

  it('shows the same five faces on a shorter list', () => {
    // The complaint this fixes: an 8-slide drum used to space its faces 45° apart to
    // close the cylinder, which left only three of them in front of the ±90° silhouette.
    expect(visibleAngles(8, 0)).toEqual([-72, -36, 0, 36, 72]);
    expect(visibleAngles(6, 0)).toEqual([-72, -36, 0, 36, 72]);
  });

  it('hands over symmetrically wherever the active slide sits in the list', () => {
    // Faces are placed by progress wrapped over the slide count, so the seam falls at the
    // back of the drum and never bunches the visible faces onto one side.
    for (const active of [0, 1, 3, 4, 7]) {
      expect(visibleAngles(8, active)).toEqual([-72, -36, 0, 36, 72]);
    }
  });

  it('puts the seam out of sight, on the back of the drum', () => {
    const all = Array.from({ length: 8 }, (_, i) => drumAngle(0 - i, drumRotate('auto', 8), 8));
    // the two faces that are not on the visible front are the far side of the cylinder
    expect(all.filter((a) => Math.abs(a) >= 90).sort((x, y) => x - y)).toEqual([-144, -108, 108]);
  });
});

describe('drumPitch', () => {
  it('is the first slidesGrid step (face size + spaceBetween)', () => {
    expect(drumPitch(ctx().state)).toBe(100);
  });

  it('falls back to the first slide size before the grid is measured', () => {
    const state = { slidesGrid: [], slidesSizesGrid: [120] } as any;
    expect(drumPitch(state)).toBe(120);
  });
});

describe('drumAngle', () => {
  it('is zero for the centred face', () => {
    expect(drumAngle(0, 36, 10)).toBe(0);
  });

  it('steps by `rotate` per slide of progress, signed', () => {
    expect(drumAngle(1, 36, 10)).toBe(36);
    expect(drumAngle(-1, 36, 10)).toBe(-36);
  });

  it('wraps past the half-turn onto the back of the drum', () => {
    // 6 * 36 = 216° → -144°, i.e. the face comes round the back, not off in a spiral
    expect(drumAngle(6, 36, 10)).toBe(-144);
    expect(drumAngle(-6, 36, 10)).toBe(144);
  });

  it('keeps the half-turn itself at +180', () => {
    expect(drumAngle(5, 36, 10)).toBe(180);
  });

  it('closes the drum after a full turn', () => {
    expect(drumAngle(10, 36, 10)).toBe(0);
  });

  it('wraps over the slide count, so a short list still spreads both ways', () => {
    // 8 slides at the design step do not fill a full turn. Wrapping the PROGRESS over the
    // count (rather than the angle over 360°) sends the surplus faces round the back
    // instead of piling them all above the front face.
    expect(drumAngle(-5, 36, 8)).toBe(108);
    expect(drumAngle(5, 36, 8)).toBe(-108);
    expect(drumAngle(-7, 36, 8)).toBe(36);
    expect(drumAngle(8, 36, 8)).toBe(0);
  });

  it('is continuous through a fractional drag', () => {
    // mid-drag progress must not jump anywhere the viewer can see it
    expect(drumAngle(0.5, 36, 10)).toBe(18);
    expect(drumAngle(-0.5, 36, 10)).toBe(-18);
  });
});

describe('drumSlideStyle — vertical', () => {
  it('centres the face and lands it in the container plane at angle 0', () => {
    // lead = 150 - 100 = 50; pre-shift -r then push +r so the front face sits at z=0
    const s = drumSlideStyle(slide(1, 0), ctx(), params);
    expect(s.transform).toBe(
      'translate3d(0px, 50px, -153.884px) rotateX(0deg) translateZ(153.884px)',
    );
    expect(s.opacity).toBe(1);
  });

  it('rotates the next face up the drum (rotateX, positive progress)', () => {
    // slide 2: lead = 150 - 200 = -50, angle = 1 * 36 = 36
    const s = drumSlideStyle(slide(2, 1), ctx(), params);
    expect(s.transform).toBe(
      'translate3d(0px, -50px, -153.884px) rotateX(36deg) translateZ(153.884px)',
    );
  });

  it('fades a face toward the opacity floor as it curves away', () => {
    // t = 36/90 = 0.4 → 1 - (1-0.5)*0.4^1.4 = 0.861
    expect(drumSlideStyle(slide(2, 1), ctx(), params).opacity).toBe(0.861);
    // at ±90° the floor is reached exactly (the face itself is edge-on by then, so this
    // is only observable with the back-face cull off)
    const showAll = { ...params, hideBackFace: false };
    expect(drumSlideStyle(slide(2, 2.5), ctx(), showAll).opacity).toBe(0.5);
    expect(drumSlideStyle(slide(2, -2.5), ctx(), showAll).opacity).toBe(0.5);
  });

  it('culls the edge-on quarter turn the same way on both sides', () => {
    // ±90° is exactly where cos flips sign, so a float's last bit must not decide whether
    // a face is drawn — otherwise the drum's silhouette is lopsided and pops.
    expect(drumSlideStyle(slide(2, 2.5), ctx(), params).opacity).toBe(0);
    expect(drumSlideStyle(slide(2, -2.5), ctx(), params).opacity).toBe(0);
  });

  it('opacity 1 disables the falloff', () => {
    const flat = { ...params, opacity: 1 };
    expect(drumSlideStyle(slide(2, 1), ctx(), flat).opacity).toBe(1);
  });

  it('hides faces on the far side of the drum', () => {
    // progress 3 → 108° → cos < 0
    expect(drumSlideStyle(slide(3, 3), ctx(), params).opacity).toBe(0);
    // and after wrapping round the back too
    expect(drumSlideStyle(slide(3, 6), ctx(), params).opacity).toBe(0);
  });

  it('keeps back faces at the floor when hideBackFace is off', () => {
    const showAll = { ...params, hideBackFace: false };
    expect(drumSlideStyle(slide(3, 3), ctx(), showAll).opacity).toBe(0.5);
  });

  it('stacks nearer faces above further ones', () => {
    const front = drumSlideStyle(slide(1, 0), ctx(), params).zIndex!;
    const near = drumSlideStyle(slide(2, 1), ctx(), params).zIndex!;
    const back = drumSlideStyle(slide(3, 3), ctx(), params).zIndex!;
    expect(front).toBe(100);
    expect(front).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(back);
    expect(back).toBeGreaterThanOrEqual(0);
  });

  it('takes an explicit radius over the fitted one', () => {
    const s = drumSlideStyle(slide(1, 0), ctx(), { ...params, radius: 200 });
    expect(s.transform).toBe('translate3d(0px, 50px, -200px) rotateX(0deg) translateZ(200px)');
  });
});

describe('drumSlideStyle — horizontal', () => {
  const h = () => ctx({ axis: 'horizontal' as const });

  it('rolls the passed face to the left (rotateY, mirrored sign)', () => {
    const s = drumSlideStyle(slide(2, 1), h(), params);
    expect(s.transform).toBe(
      'translate3d(-50px, 0px, -153.884px) rotateY(-36deg) translateZ(153.884px)',
    );
  });

  it('mirrors the roll direction under rtl', () => {
    const s = drumSlideStyle(slide(2, 1), ctx({ axis: 'horizontal' as const, rtl: true }), params);
    expect(s.transform).toBe(
      'translate3d(-50px, 0px, -153.884px) rotateY(36deg) translateZ(153.884px)',
    );
  });

  it('fades and stacks the same way on either axis', () => {
    const v = drumSlideStyle(slide(2, 1), ctx(), params);
    const hz = drumSlideStyle(slide(2, 1), h(), params);
    expect(hz.opacity).toBe(v.opacity);
    expect(hz.zIndex).toBe(v.zIndex);
  });
});

describe('drumSlideStyle — tilt (leaning the whole cylinder)', () => {
  it('emits no lean at all when tilt is 0', () => {
    const s = drumSlideStyle(slide(1, 0), ctx(), { ...params, tilt: 0 });
    expect(s.transform).toBe(
      'translate3d(0px, 50px, -153.884px) rotateX(0deg) translateZ(153.884px)',
    );
  });

  it('cants the barrel about the across-travel axis, pivoting on the centred face', () => {
    // horizontal travel turns about Y, so the lean is about X: front lifts, back drops.
    // The pivot is the centred face's own position, so it stays put and only tips.
    const s = drumSlideStyle(slide(2, 1), ctx({ axis: 'horizontal' as const }), {
      ...params,
      tilt: 25,
    });
    expect(s.transform).toBe(
      'translate3d(-50px, 0px, 0px) rotateX(25deg) translateZ(-153.884px) rotateY(-36deg) translateZ(153.884px)',
    );
  });

  it('leaves the centred face dead-centre, merely tipped', () => {
    const s = drumSlideStyle(slide(1, 0), ctx({ axis: 'horizontal' as const }), {
      ...params,
      tilt: 25,
    });
    // lead 50 and no depth offset: the face is where it always was, just rotated
    expect(s.transform).toBe(
      'translate3d(50px, 0px, 0px) rotateX(25deg) translateZ(-153.884px) rotateY(0deg) translateZ(153.884px)',
    );
  });

  it('leans about the other axis when the slider runs vertically', () => {
    const s = drumSlideStyle(slide(2, 1), ctx(), { ...params, tilt: 25 });
    expect(s.transform).toBe(
      'translate3d(0px, -50px, 0px) rotateY(25deg) translateZ(-153.884px) rotateX(36deg) translateZ(153.884px)',
    );
  });

  it('cants the other way for a negative tilt', () => {
    const s = drumSlideStyle(slide(1, 0), ctx({ axis: 'horizontal' as const }), {
      ...params,
      tilt: -25,
    });
    expect(s.transform).toContain('rotateX(-25deg)');
  });

  it('does not disturb where a face sits on the drum', () => {
    // The lean is a viewing change: each face keeps its angle, so fade, stacking and
    // shadows are untouched.
    const flat = drumSlideStyle(slide(2, 1), ctx(), params);
    const leaned = drumSlideStyle(slide(2, 1), ctx(), { ...params, tilt: 30 });
    expect(leaned.opacity).toBe(flat.opacity);
    expect(leaned.zIndex).toBe(flat.zIndex);
    expect(drumShadows(slide(2, 1), ctx(), { ...params, tilt: 30 })).toEqual(
      drumShadows(slide(2, 1), ctx(), params),
    );
  });
});

describe('drumFitScale', () => {
  // A leaning drum's lowest point is the bottom edge of the face a quarter turn round it;
  // its highest is the top edge of the tipped front face. The scale that brings both inside
  // the window follows in closed form from the radius, the window's cross size and the
  // perspective — `cos(tilt)` alone is not it: a wide, shallow window has a radius far
  // larger than its own height, and the sag dwarfs the headroom.
  const portrait = { crossSize: 400, radius: 153.884, faceSize: 100, perspective: 1200 };
  const wide = { crossSize: 200, radius: 435, faceSize: 300, perspective: 1200 };

  it('is 1 for an upright drum — nothing to make room for', () => {
    expect(drumFitScale(0, 'fit', portrait)).toBe(1);
  });

  it('shrinks a canted drum to whatever its own geometry needs', () => {
    expect(drumFitScale(30, 'fit', portrait)).toBeCloseTo(0.762, 3);
    expect(drumFitScale(55, 'fit', portrait)).toBeCloseTo(0.691, 3);
  });

  it("counts an edge-on face's width, which the lean swings into the cross axis", () => {
    // a face turned a quarter turn lies along the drum's depth; leaning tips that depth
    // down into the window, so the widest faces drive the scale even side-on
    const narrowFaces = { ...portrait, faceSize: 20 };
    expect(drumFitScale(55, 'fit', narrowFaces)).toBeGreaterThan(drumFitScale(55, 'fit', portrait));
  });

  it('shrinks much harder in a window shallower than the drum is round', () => {
    // radius 435 leaning into a 200px-tall window: the sag is bigger than the window
    expect(drumFitScale(30, 'fit', wide)).toBeCloseTo(0.293, 3);
    expect(drumFitScale(45, 'fit', wide)).toBeCloseTo(0.219, 3);
  });

  it('treats either lean direction the same', () => {
    expect(drumFitScale(-30, 'fit', portrait)).toBe(drumFitScale(30, 'fit', portrait));
  });

  it('never collapses the drum entirely', () => {
    expect(drumFitScale(89, 'fit', wide)).toBeGreaterThan(0);
  });

  it('copes with no perspective at all', () => {
    const flat = drumFitScale(45, 'fit', { ...portrait, perspective: Number.POSITIVE_INFINITY });
    expect(Number.isFinite(flat)).toBe(true);
    expect(flat).toBeGreaterThan(0);
    expect(flat).toBeLessThanOrEqual(1);
  });

  it('leaves the drum full size when it is allowed out of the box', () => {
    expect(drumFitScale(55, 'spill', portrait)).toBe(1);
    expect(drumFitScale(55, 'clip', portrait)).toBe(1);
  });
});

describe('drumSlideStyle — fitting a canted drum', () => {
  it('scales the barrel but not the centring, so the front face stays put', () => {
    // the lead translate sits OUTSIDE the scale: shrink the drum, not its position
    const s = drumSlideStyle(slide(2, 1), ctx({ axis: 'horizontal' as const }), {
      ...params,
      tilt: 25,
      overflow: 'fit',
    });
    expect(s.transform).toBe(
      'translate3d(-50px, 0px, 0px) scale3d(0.798, 0.798, 0.798) rotateX(25deg) translateZ(-153.884px) rotateY(-36deg) translateZ(153.884px)',
    );
  });

  it('adds no scaling when the drum is upright', () => {
    const s = drumSlideStyle(slide(1, 0), ctx(), { ...params, tilt: 0, overflow: 'fit' });
    expect(s.transform).not.toContain('scale3d');
  });

  it('adds no scaling when the drum may spill', () => {
    const s = drumSlideStyle(slide(1, 0), ctx({ axis: 'horizontal' as const }), {
      ...params,
      tilt: 25,
      overflow: 'spill',
    });
    expect(s.transform).not.toContain('scale3d');
    expect(s.transform).toContain('rotateX(25deg)');
  });
});

describe('drumSlideStyle — cssMode', () => {
  it('compensates for the scrolled wrapper', () => {
    const s = drumSlideStyle(
      slide(1, 0),
      ctx({
        cssMode: true,
        state: {
          translate: -100,
          slidesGrid: [0, 100, 200, 300],
          slidesSizesGrid: [100, 100, 100, 100],
          slides: [0, 1, 2, 3],
        } as any,
      }),
      params,
    );
    // lead = 150 - 100 - (-100) = 150
    expect(s.transform).toBe(
      'translate3d(0px, 150px, -153.884px) rotateX(0deg) translateZ(153.884px)',
    );
  });
});

describe('drumShadows', () => {
  it('darkens the receding top edge as a vertical face rides up', () => {
    const [before, after] = drumShadows(slide(2, 1), ctx(), params);
    expect(before.className).toContain('v-surfer-slide-shadow-top');
    expect(before.className).toContain('v-surfer-slide-shadow-drum');
    expect(before.opacity).toBe(0.4); // 36/90
    expect(after.className).toContain('v-surfer-slide-shadow-bottom');
    expect(after.opacity).toBe(0);
  });

  it('darkens the bottom edge on the other side of centre', () => {
    const [before, after] = drumShadows(slide(0, -1), ctx(), params);
    expect(before.opacity).toBe(0);
    expect(after.opacity).toBe(0.4);
  });

  it('is clean at the centred face', () => {
    const [before, after] = drumShadows(slide(1, 0), ctx(), params);
    expect(before.opacity).toBe(0);
    expect(after.opacity).toBe(0);
  });

  it('darkens the receding edge on the horizontal axis too', () => {
    const [before, after] = drumShadows(slide(2, 1), ctx({ axis: 'horizontal' as const }), params);
    expect(before.className).toContain('v-surfer-slide-shadow-left');
    expect(before.opacity).toBe(0.4);
    expect(after.className).toContain('v-surfer-slide-shadow-right');
    expect(after.opacity).toBe(0);
  });

  it('mirrors the receding edge under rtl', () => {
    const rtl = ctx({ axis: 'horizontal' as const, rtl: true });
    const [before, after] = drumShadows(slide(2, 1), rtl, params);
    expect(before.opacity).toBe(0);
    expect(after.opacity).toBe(0.4);
  });

  it('saturates at the quarter turn', () => {
    const [before] = drumShadows(slide(3, 3), ctx(), params);
    expect(before.opacity).toBe(1);
  });
});

/**
 * The barrel's own surface. `spaceBetween` pulls the faces apart, and a cylinder made of
 * slats has nothing between them: you see the page through the drum. The far side cannot
 * fill the gaps either — a face at θ and its counterpart at 180−θ project to the same
 * x (sin θ = sin(180−θ)) — so closing them means painting the barrel itself, one panel
 * per face, each overhanging half the gap on either side so neighbours meet.
 */
const isBody = (s: { className: string }) => s.className.includes('drum-body');

describe('drumBodyOn', () => {
  it("paints the barrel only where there is a gap to close, on 'auto'", () => {
    expect(drumBodyOn('auto', 40)).toBe(true);
    expect(drumBodyOn('auto', 0)).toBe(false);
  });

  it('takes an explicit answer either way', () => {
    expect(drumBodyOn(true, 0)).toBe(true);
    expect(drumBodyOn(false, 40)).toBe(false);
  });
});

describe('drum body panel', () => {
  const gapped = (over: Record<string, unknown> = {}) => ctx({ gap: 40, ...over });

  it('is absent when the faces already touch', () => {
    expect(drumShadows(slide(2, 1), ctx(), params).filter(isBody)).toEqual([]);
  });

  it('overhangs half the gap at each end of the face, along the axis of travel', () => {
    const [body] = drumShadows(slide(2, 1), gapped(), params).filter(isBody);
    expect(body.opacity).toBe(1);
    // vertical drum: the faces are stacked, so the panel grows in height
    expect(body.style).toEqual({
      left: '0px',
      top: '-20px',
      width: '100%',
      height: 'calc(100% + 40px)',
    });
  });

  it('grows the other way for a horizontal drum', () => {
    const [body] = drumShadows(slide(2, 1), gapped({ axis: 'horizontal' as const }), params).filter(
      isBody,
    );
    expect(body.style).toEqual({
      left: '-20px',
      top: '0px',
      width: 'calc(100% + 40px)',
      height: '100%',
    });
  });

  it('stretches the face shadows over the gap too, so the barrel darkens continuously', () => {
    const specs = drumShadows(slide(2, 1), gapped(), params);
    const [body] = specs.filter(isBody);
    for (const face of specs.filter((s) => !isBody(s))) {
      expect(face.style).toEqual(body.style);
    }
  });

  it('leaves the face shadows at the face when there is no barrel to cover', () => {
    for (const face of drumShadows(slide(2, 1), ctx(), params)) {
      expect(face.style).toBeUndefined();
    }
  });

  it('is painted whether or not the face shadows are', () => {
    const off = drumShadows(slide(2, 1), gapped(), { ...params, slideShadows: false });
    expect(off.filter(isBody)).toHaveLength(1);
    expect(off.filter((s) => !isBody(s))).toEqual([]);
  });

  it('can be turned off', () => {
    expect(drumShadows(slide(2, 1), gapped(), { ...params, body: false }).filter(isBody)).toEqual(
      [],
    );
  });
});
