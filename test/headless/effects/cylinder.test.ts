import { describe, it, expect } from 'vitest';
import {
  cylinderRadius,
  cylinderAngle,
  cylinderDistance,
  cylinderLight,
  cylinderSlideStyle,
  cylinderShadows,
} from '../../../src/headless/effects/cylinder';

/**
 * Eight faces of 200 with no gap: the strip is 1600 long, so the barrel it wraps has a
 * radius of 1600/2π = 254.6 and each face spans 45°. Window 600 along the axis.
 */
const STRIP = 1600;

const ctx = (over: Record<string, unknown> = {}) => ({
  axis: 'horizontal' as const,
  rtl: false,
  cssMode: false,
  state: {
    translate: 0,
    virtualSize: STRIP,
    slides: Array.from({ length: 8 }, (_, i) => i),
  } as any,
  containerSize: 600,
  crossSize: 300,
  gap: 0,
  perspective: 1200,
  ...over,
});

/** Slide `i` of the strip, with the strip parked so slide 0 sits in the window's centre. */
const slide = (index: number) =>
  ({ index, offset: index * 200, size: 200, progress: -index }) as any;

const params = {
  radius: 'auto' as number | 'auto',
  light: 0,
  shade: 0.75,
  specular: 0.3,
  gloss: 30,
  // the hotspot sits ON the light unless a test moves it, so the older cases read plainly
  highlight: 0,
  tilt: 0,
  hideBackFace: true,
};

/** Where the window's centre sits for slide 0 to be centred: translate = -(0 - (600-200)/2). */
const PARKED = 200;

describe('cylinderRadius', () => {
  it('is the circumference of the strip it wraps', () => {
    expect(cylinderRadius(STRIP)).toBeCloseTo(254.648, 3);
    expect(cylinderRadius(2 * Math.PI * 100)).toBeCloseTo(100, 6);
  });

  it('has no radius without a strip', () => {
    expect(cylinderRadius(0)).toBe(0);
  });
});

describe('cylinderDistance', () => {
  it('is zero for the face in the window centre', () => {
    expect(cylinderDistance(slide(0), ctx({ state: { ...ctx().state, translate: PARKED } }))).toBe(
      0,
    );
  });

  it('grows by one face per step along the strip', () => {
    const c = ctx({ state: { ...ctx().state, translate: PARKED } });
    expect(cylinderDistance(slide(1), c)).toBe(200);
    expect(cylinderDistance(slide(3), c)).toBe(600);
  });
});

describe('cylinderAngle', () => {
  it('turns the whole strip through exactly one revolution', () => {
    expect(cylinderAngle(0, STRIP)).toBe(0);
    expect(cylinderAngle(200, STRIP)).toBe(45); // one face of eight
    expect(cylinderAngle(400, STRIP)).toBe(90);
  });

  it('wraps the far half round the back rather than off one shoulder', () => {
    expect(Math.abs(cylinderAngle(STRIP / 2, STRIP))).toBe(180);
    expect(cylinderAngle(STRIP - 200, STRIP)).toBe(-45); // the face behind, not 315° ahead
    expect(cylinderAngle(STRIP + 200, STRIP)).toBe(45); // a whole turn later is the same place
  });

  it('has no angle without a strip', () => {
    expect(cylinderAngle(100, 0)).toBe(0);
  });
});

describe('cylinderLight', () => {
  it('leaves the face pointing at the light unshaded, with the hotspot on it', () => {
    const { shade, specular } = cylinderLight(0, params);
    expect(shade).toBe(0);
    expect(specular).toBeCloseTo(0.3, 6);
  });

  it('darkens to the full amount by the quarter turn, and stays there round the back', () => {
    expect(cylinderLight(90, params).shade).toBeCloseTo(0.75, 6);
    expect(cylinderLight(180, params).shade).toBeCloseTo(0.75, 6);
    expect(cylinderLight(90, params).specular).toBe(0);
    expect(cylinderLight(180, params).specular).toBe(0);
  });

  it('ramps smoothly in between — the point of the whole model', () => {
    const a = cylinderLight(30, params).shade;
    const b = cylinderLight(60, params).shade;
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(0.75);
  });

  it('moves the terminator with the light', () => {
    // light 45° round the barrel: the face at 45° is now the lit one
    const lit = cylinderLight(45, { ...params, light: 45 });
    expect(lit.shade).toBe(0);
    expect(lit.specular).toBeCloseTo(0.3, 6);
    expect(cylinderLight(0, { ...params, light: 45 }).shade).toBeGreaterThan(0);
  });

  it('drops each term when it is turned off', () => {
    expect(cylinderLight(90, { ...params, shade: 0 }).shade).toBe(0);
    expect(cylinderLight(0, { ...params, specular: 0 }).specular).toBe(0);
  });

  it('tightens the hotspot as gloss rises', () => {
    const wide = cylinderLight(20, { ...params, gloss: 4 }).specular;
    const tight = cylinderLight(20, { ...params, gloss: 60 }).specular;
    expect(wide).toBeGreaterThan(tight);
  });

  it('sets the hotspot off the light, so it reads as a highlight and not a wash', () => {
    // the reference does `pow(cos(world + 30deg), 30)`: brightest 30° to one side
    const off = { ...params, highlight: 30 };
    expect(cylinderLight(-30, off).specular).toBeCloseTo(0.3, 6);
    expect(cylinderLight(0, off).specular).toBeLessThan(0.3);
    // …while the diffuse ramp stays with the light itself
    expect(cylinderLight(0, off).shade).toBe(0);
  });

  it('moves the hotspot with the light, keeping its offset', () => {
    const lit = { ...params, light: 60, highlight: 30 };
    expect(cylinderLight(30, lit).specular).toBeCloseTo(0.3, 6);
    expect(cylinderLight(60, lit).shade).toBe(0);
  });
});

describe('cylinderSlideStyle', () => {
  const c = ctx({ state: { ...ctx().state, translate: PARKED } });

  it('stands the front face in the window, on the barrel’s surface', () => {
    const { transform } = cylinderSlideStyle(slide(0), c, params);
    // hub pushed back by the radius, so the front of the barrel sits in the window's plane
    expect(transform).toBe(
      'translate3d(200px, 0px, -254.648px) rotateY(0deg) translateZ(254.648px)',
    );
  });

  it('rolls each later face round the barrel, toward the far end of the axis', () => {
    // rotateY(+45) swings the face to +x, which is where the next slide belongs
    expect(cylinderSlideStyle(slide(1), c, params).transform).toContain('rotateY(45deg)');
    expect(cylinderSlideStyle(slide(2), c, params).transform).toContain('rotateY(90deg)');
    // and the face behind goes the other way
    expect(cylinderSlideStyle(slide(7), c, params).transform).toContain('rotateY(-45deg)');
  });

  it('turns about the other axis when the slider is vertical', () => {
    const v = ctx({ axis: 'vertical' as const, state: { ...ctx().state, translate: PARKED } });
    const { transform } = cylinderSlideStyle(slide(1), v, params);
    // rotateX(-45) swings the face DOWN, which is where the next slide belongs
    expect(transform).toContain('rotateX(-45deg)');
    // slide 1 needs no centring shift: its own offset already puts it in the middle
    expect(transform).toContain('translate3d(0px, 0px,');
  });

  it('mirrors the roll under rtl, where the strip runs the other way', () => {
    const r = ctx({ rtl: true, state: { ...ctx().state, translate: PARKED } });
    expect(cylinderSlideStyle(slide(1), r, params).transform).toContain('rotateY(-45deg)');
  });

  it('cants the whole barrel, pivoting on the face in the window', () => {
    const { transform } = cylinderSlideStyle(slide(1), c, { ...params, tilt: -13 });
    // centre, lean, out to the hub, then roll — the lean has to happen before the hub
    // shift or it swings the front face off centre instead of tipping the barrel
    expect(transform).toBe(
      'translate3d(0px, 0px, 0px) rotateX(-13deg) translateZ(-254.648px) ' +
        'rotateY(45deg) translateZ(254.648px)',
    );
  });

  it('leans about the other axis when the slider is vertical', () => {
    const v = ctx({ axis: 'vertical' as const, state: { ...ctx().state, translate: PARKED } });
    expect(cylinderSlideStyle(slide(1), v, { ...params, tilt: 20 }).transform).toContain(
      'rotateY(20deg)',
    );
  });

  it('emits nothing extra when it is upright', () => {
    const { transform } = cylinderSlideStyle(slide(1), c, params);
    expect(transform).not.toContain('rotateX');
    expect(transform.match(/translateZ/g)).toHaveLength(1);
  });

  it('takes an explicit radius over the strip’s own', () => {
    const { transform } = cylinderSlideStyle(slide(0), c, { ...params, radius: 400 });
    expect(transform).toContain('translateZ(400px)');
  });

  it('reports its place on the closed path, so a face crossing the back is not flown round', () => {
    expect(cylinderSlideStyle(slide(1), c, params).seamAngle).toBe(45);
    expect(cylinderSlideStyle(slide(7), c, params).seamAngle).toBe(-45);
  });

  it('drops the far half when asked, and keeps it otherwise', () => {
    expect(cylinderSlideStyle(slide(4), c, params).opacity).toBe(0);
    expect(cylinderSlideStyle(slide(4), c, { ...params, hideBackFace: false }).opacity).toBe(1);
    // the quarter turn itself is the edge: exactly there, the face is already gone
    expect(cylinderSlideStyle(slide(2), c, params).opacity).toBe(0);
  });
});

describe('cylinderShadows', () => {
  const c = ctx({ state: { ...ctx().state, translate: PARKED } });

  it('carries the lighting as two overlays, so CSS can transition it', () => {
    const [shade, spec] = cylinderShadows(slide(1), c, params);
    expect(shade.className).toContain('v-surfer-slide-shadow-cylinder-shade');
    expect(spec.className).toContain('v-surfer-slide-shadow-cylinder-spec');
    expect(shade.opacity).toBeCloseTo(cylinderLight(-45, params).shade, 3);
    expect(spec.opacity).toBeCloseTo(cylinderLight(-45, params).specular, 3);
  });

  it('emits nothing at all when both terms are off', () => {
    expect(cylinderShadows(slide(1), c, { ...params, shade: 0, specular: 0 })).toEqual([]);
  });
});
