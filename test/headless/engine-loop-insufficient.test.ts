import { describe, it, expect, vi, afterEach } from 'vitest';
import { createEngine } from '../../src/headless/engine';
import { computeLoopFix } from '../../src/headless/loop';
import { normalizeParams } from '../../src/headless/params';

// Regression: 3 slides of 277px in a 360px container (slidesPerView 'auto' ≈ 2
// visible) with loopAdditionalSlides: 3 puts the loop buffer (5) above the real
// slide count (3). Frozen Swiper survives the equivalent overflow because its
// "order" is the live DOM — re-appending an existing node just moves it — but an
// array rotation materializes duplicates: one slidePrev grew state.slides from
// 3 to 5 on a 3-entry grid. computeLoopFix must bail instead, and the nav
// callers degrade to a normal clamped slide.

const insufficientParams = () =>
  normalizeParams({ slidesPerView: 'auto', loop: true, loopAdditionalSlides: 3 });

function makeInsufficientEngine() {
  const engine = createEngine<{ n: number }>({
    slidesPerView: 'auto',
    spaceBetween: 12,
    speed: 300,
    loop: true,
    loopAdditionalSlides: 3,
  });
  engine.setGeometry({ containerSize: 360, sizes: [277, 277, 277] });
  engine.setSlides(Array.from({ length: 3 }, (_, i) => ({ data: { n: i } })));
  return engine;
}

describe('loop with insufficient slides', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computeLoopFix bails when the loop buffer exceeds what the slide set supports', () => {
    const fix = computeLoopFix({
      order: [0, 1, 2],
      activeIndex: 0,
      slidesGrid: [0, 289, 578],
      slidesPerView: 2,
      params: insufficientParams(),
      direction: 'prev',
    });
    expect(fix).toBeNull();
  });

  it('computeLoopFix still rotates when the slide set is sufficient', () => {
    const fix = computeLoopFix({
      order: [0, 1, 2, 3, 4, 5, 6, 7],
      activeIndex: 0,
      slidesGrid: [0, 100, 200, 300, 400, 500, 600, 700],
      slidesPerView: 1,
      params: normalizeParams({ slidesPerView: 1, loop: true }),
      direction: 'prev',
    });
    expect(fix).not.toBeNull();
  });

  it('slidePrev degrades to a clamped slide instead of duplicating slides', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = makeInsufficientEngine();
    engine.slidePrev();
    const s = engine.state;
    expect(s.slides.length).toBe(3);
    expect(s.slidesGrid.length).toBe(3);
    expect(Number.isFinite(s.translate)).toBe(true);
    expect(s.activeIndex).toBe(0); // no wrap: clamped at the start
  });

  it('warns once when loop is enabled with too few slides, then stays quiet', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = makeInsufficientEngine();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/loop/i);
    engine.slidePrev();
    engine.slideNext();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not warn when the slide set is sufficient', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = createEngine<number>({ slidesPerView: 1, loop: true });
    engine.setGeometry({ containerSize: 800 });
    engine.setSlides(Array.from({ length: 8 }, (_, i) => ({ data: i })));
    engine.slidePrev();
    expect(warn).not.toHaveBeenCalled();
  });
});
