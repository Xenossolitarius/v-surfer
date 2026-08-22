/**
 * `loopWrap` — rotate the loop under a FREE position.
 *
 * The engine already rotates the loop two ways: `slideTo`-driven (applyLoopFix, which
 * repositions onto a snap) and drag-driven (computeLoopFix inside the gesture, which
 * rebases the drag origin and keeps the fractional position). Only the first is public,
 * and a spin needs the second: a wheel mid-flight sits between snaps, and repositioning it
 * onto one would jolt.
 *
 * The invariant is visual continuity — a wrap rotates which slides sit where in the order,
 * but nothing on screen may move. A slide's rendered position is `offset + translate`, so
 * that sum, for the slide the window is looking at, must survive the wrap.
 */
import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';

const COUNT = 12;
const SIZE = 200; // 800 / 4 across

function makeEngine(params: Record<string, unknown> = {}) {
  const engine = createEngine<number>(
    { slidesPerView: 4, spaceBetween: 0, speed: 0, loop: true, ...params },
    { scheduler: (fn) => fn() },
  );
  engine.setGeometry({ containerSize: 800 });
  engine.setSlides(Array.from({ length: COUNT }, (_, i) => ({ data: i })));
  return engine;
}

/** Where the slide carrying `realIndex` is painted, in container coordinates. */
function positionOf(engine: ReturnType<typeof makeEngine>, realIndex: number): number | undefined {
  const s = engine.state;
  const slide = s.slides.find((sl) => sl.realIndex === realIndex);
  return slide ? slide.offset + s.translate : undefined;
}

/** The realIndex sitting nearest the window's left edge. */
function atWindow(engine: ReturnType<typeof makeEngine>): number {
  const s = engine.state;
  let best = s.slides[0]!;
  for (const sl of s.slides) {
    if (Math.abs(sl.offset + s.translate) < Math.abs(best.offset + s.translate)) best = sl;
  }
  return best.realIndex;
}

describe('loopWrap', () => {
  it('rotates the order without moving anything on screen', () => {
    const engine = makeEngine();
    // a rotation is due only at the order's end (activeIndex + slidesPerView passes
    // cols - loopedSlides); park there, then step off the snap so the position is fractional
    engine.slideTo(8, { speed: 0 });
    engine.setTranslate(engine.state.translate - 90);

    const watched = atWindow(engine);
    const before = positionOf(engine, watched)!;
    const orderBefore = engine.state.slides.map((sl) => sl.realIndex).join(',');
    const translateBefore = engine.state.translate;

    const wrap = engine.loopWrap('next');

    expect(wrap, 'a wrap is due this far along the order').not.toBeNull();
    expect(engine.state.slides.map((sl) => sl.realIndex).join(',')).not.toBe(orderBefore);
    expect(engine.state.translate).not.toBe(translateBefore);
    // the whole point: the slide the viewer is looking at has not budged
    expect(positionOf(engine, watched)!).toBeCloseTo(before, 6);
  });

  it('keeps the fractional position — it does not snap', () => {
    const engine = makeEngine();
    engine.slideTo(8, { speed: 0 });
    engine.setTranslate(engine.state.translate - 90);
    const offBy = Math.abs(engine.state.translate) % SIZE;
    expect(offBy).toBeGreaterThan(0); // mid-slide before

    engine.loopWrap('next');
    expect(Math.abs(engine.state.translate) % SIZE, 'still mid-slide after').toBeCloseTo(offBy, 6);
  });

  it('reports the delta it rebased by, so a driver can follow', () => {
    const engine = makeEngine();
    engine.slideTo(8, { speed: 0 });
    const before = engine.state.translate;
    const wrap = engine.loopWrap('next')!;
    expect(engine.state.translate - before).toBeCloseTo(wrap.translateDelta, 6);
  });

  it('lets travel run past one strip, which is what a spin needs', () => {
    const engine = makeEngine();
    const strip = engine.state.virtualSize;
    expect(strip).toBeCloseTo(COUNT * SIZE, 6);

    // walk two and a half revolutions in small steps, wrapping whenever one is due
    const step = 40;
    let travelled = 0;
    const seen: number[] = [];
    while (travelled < strip * 2.5) {
      engine.setTranslate(engine.state.translate - step);
      travelled += step;
      engine.loopWrap('next');
      seen.push(atWindow(engine));
    }
    // every symbol passed the window, repeatedly — not the clamp a single slideTo gives
    expect(new Set(seen).size).toBe(COUNT);
    expect(engine.state.translate).toBeGreaterThan(-strip);
  });

  it('declines when no wrap is due', () => {
    const engine = makeEngine();
    engine.slideTo(4, { speed: 0 }); // mid-order, far from either end
    expect(engine.loopWrap('next')).toBeNull();
  });

  it('declines without loop', () => {
    const engine = makeEngine({ loop: false });
    engine.slideTo(8, { speed: 0 });
    expect(engine.loopWrap('next')).toBeNull();
  });

  it('rotates the other way for a prev spin', () => {
    const engine = makeEngine();
    engine.slideTo(0, { speed: 0 });
    const watched = atWindow(engine);
    const before = positionOf(engine, watched)!;
    const wrap = engine.loopWrap('prev');
    expect(wrap).not.toBeNull();
    expect(positionOf(engine, watched)!).toBeCloseTo(before, 6);
  });
});
