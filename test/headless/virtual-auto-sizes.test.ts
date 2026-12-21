/**
 * `slidesPerView: 'auto'` + `virtual`: only the rendered window can be measured. The engine
 * fills in every slide it has no size for, so the grid covers all slides, and sizes the
 * window from the slides that fit once it has measurements.
 */
import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';

const GAP = 10;
type Width = (real: number) => number;

function make(params: Record<string, unknown> = {}, count = 12) {
  const e = createEngine<number>(
    { slidesPerView: 'auto', spaceBetween: GAP, speed: 0, virtual: true, ...params },
    { scheduler: (fn) => fn() },
  );
  e.setSlides(Array.from({ length: count }, (_, i) => ({ data: i })));
  return e;
}

/** What the Vue layer pushes under virtual: sizes for the rendered window, keyed by real index. */
function measureWindow(e: ReturnType<typeof make>, width: Width, container = 540): void {
  const s = e.state;
  const v = s.virtual!;
  const lo = Math.max(0, v.from);
  const hi = Math.min(s.slides.length - 1, v.to);
  const sizes: (number | undefined)[] = Array.from<number | undefined>({ length: s.slides.length });
  for (let i = lo; i <= hi; i++) sizes[s.slides[i]!.realIndex] = width(s.slides[i]!.realIndex);
  e.setGeometry({ containerSize: container, sizes });
}

const sizeOf = (e: ReturnType<typeof make>, real: number): number =>
  e.state.slidesSizesGrid[e.state.slides.findIndex((s) => s.realIndex === real)]!;

describe('virtual + slidesPerView auto: sizes of slides outside the window', () => {
  it('gives every unmeasured slide the width of the measured ones', () => {
    const e = make();
    measureWindow(e, () => 200);
    expect(e.state.slidesSizesGrid).toEqual(Array.from({ length: 12 }, () => 200));
    expect(e.state.slidesGrid).toEqual(Array.from({ length: 12 }, (_, i) => i * 210));
    expect(e.state.isLocked).toBe(false);
  });

  it('keeps a measured width after the slide leaves the window', () => {
    const widths = [120, 180, 240, 300, 120, 180, 240, 300, 120, 180, 240, 300];
    const e = make();
    measureWindow(e, (r) => widths[r]!);
    measureWindow(e, (r) => widths[r]!); // the window grew to what fits; measure what it added
    const firstPass = [0, 1, 2].map((r) => sizeOf(e, r));
    expect(firstPass).toEqual([120, 180, 240]);
    e.slideTo(8);
    measureWindow(e, (r) => widths[r]!);
    expect([0, 1, 2].map((r) => sizeOf(e, r))).toEqual(firstPass);
    expect([7, 8, 9].map((r) => sizeOf(e, r))).toEqual([300, 120, 180]);
  });

  it('forgets remembered widths when the container size changes', () => {
    const e = make();
    measureWindow(e, () => 200, 540);
    e.slideTo(6);
    measureWindow(e, () => 280, 760); // css widths follow the container
    // slide 0 was measured at 540 only; at 760 it takes the new width, not the stale one
    expect(sizeOf(e, 0)).toBe(280);
    expect(new Set(e.state.slidesSizesGrid)).toEqual(new Set([280]));
  });

  it('forgets remembered widths when the slides are replaced', () => {
    const e = make();
    measureWindow(e, () => 200);
    e.setSlides(Array.from({ length: 12 }, (_, i) => ({ data: 100 + i })));
    measureWindow(e, () => 150);
    expect(new Set(e.state.slidesSizesGrid)).toEqual(new Set([150]));
  });

  it('counts 0 for a missing size when not virtual, as before', () => {
    const e = make({ virtual: false });
    const sizes: (number | undefined)[] = [200, 200];
    e.setGeometry({ containerSize: 540, sizes });
    expect(e.state.slidesSizesGrid.slice(0, 3)).toEqual([200, 200, 0]);
  });
});

describe('virtual + slidesPerView auto: the window', () => {
  it('uses the estimate before anything is measured', () => {
    expect(make().state.virtual).toEqual({ from: 0, to: 1, offset: 0 });
    expect(make({ virtualAutoSlidesPerView: 4 }).state.virtual).toEqual({
      from: 0,
      to: 4,
      offset: 0,
    });
  });

  it('covers the slides that fit once measured, from the active slide', () => {
    const e = make();
    measureWindow(e, () => 200); // 540px: slides at 0, 210 and 420 are in view
    expect(e.state.virtual!.to).toBe(3);
    e.slideTo(5);
    expect(e.state.virtual!.from).toBe(4);
    expect(e.state.virtual!.to).toBe(8);
  });

  it('keeps what was in view when the move back started', () => {
    // 540px, gap 10: from slide 3 (300px) slides 3, 4, 5 are in view; from slide 2
    // (240px) only 2 and 3. A prev from 3 to 2 starts with slide 5 still on screen.
    const widths = [120, 180, 240, 300, 120, 180, 240, 300, 120, 180, 240, 300];
    const e = make();
    e.slideTo(3);
    measureWindow(e, (r) => widths[r]!);
    measureWindow(e, (r) => widths[r]!);
    e.slidePrev();
    expect(e.state.activeIndex).toBe(2);
    expect(e.state.virtual!.to).toBeGreaterThanOrEqual(5);
  });

  it('shrinks an over-large estimate to what fits once measured', () => {
    const e = make({ virtualAutoSlidesPerView: 8 });
    measureWindow(e, () => 200);
    expect(e.state.virtual!.to).toBe(3);
  });
});

describe('virtual + slidesPerView auto + loop: navigation matches the plain engine', () => {
  for (const width of [200, 173]) {
    it(`next and prev through the seam (${width}px slides)`, () => {
      const plain = make({ virtual: false, loop: true });
      const all: number[] = Array.from({ length: 12 }, () => width);
      plain.setGeometry({ containerSize: 540, sizes: all });
      const v = make({ loop: true });
      measureWindow(v, () => width);
      const trace = (e: ReturnType<typeof make>) =>
        `${e.state.realIndex}/${e.state.activeIndex}/${e.state.translate.toFixed(1)}`;
      expect(trace(v)).toBe(trace(plain));
      for (const dir of ['slideNext', 'slidePrev'] as const) {
        for (let i = 0; i < 14; i++) {
          plain[dir]();
          v[dir]();
          measureWindow(v, () => width);
          expect(trace(v), `${dir} #${i + 1}`).toBe(trace(plain));
        }
      }
    });
  }

  it('centered: the window holds the slides on both sides near the end of the strip', () => {
    const e = make({ centeredSlides: true });
    measureWindow(e, () => 200);
    e.slideTo(11);
    measureWindow(e, () => 200);
    // Dragged a third of the way back to slide 10: slide 9 shows at the left edge.
    e.pointerStart({ x: 300, y: 0, time: 0 });
    e.pointerMove({ x: 330, y: 0, time: 16 });
    e.pointerMove({ x: 370, y: 0, time: 32 });
    const v = e.state.virtual!;
    expect(v.from).toBeLessThanOrEqual(9);
  });

  it('a jump resolved on estimated sizes lands where it would with every size known', () => {
    const widths = [120, 180, 240, 300, 120, 180, 240, 300, 120, 180, 240, 300];
    const known = make();
    known.setGeometry({ containerSize: 540, sizes: widths });
    known.slideTo(11);
    const e = make();
    measureWindow(e, (r) => widths[r]!);
    measureWindow(e, (r) => widths[r]!);
    e.slideTo(11); // slides 4.. are estimates: the strip clamps at an estimated end
    for (let i = 0; i < 4; i++) measureWindow(e, (r) => widths[r]!); // at rest, as the kit does
    expect(e.state.activeIndex).toBe(known.state.activeIndex);
    expect(e.state.isEnd).toBe(true);
    // The window's slides sit where they do with every size known.
    const v = e.state.virtual!;
    for (let i = Math.max(0, v.from); i <= Math.min(11, v.to); i++) {
      if (e.state.slidesSizesGrid[i] !== widths[i]) continue;
      expect(e.state.slidesGrid[i]! + e.state.translate).toBe(
        known.state.slidesGrid[i]! + known.state.translate,
      );
    }
  });

  it('after a drag, new sizes re-seat the active slide, not the last jump', () => {
    const widths = [120, 180, 240, 300, 120, 180, 240, 300, 120, 180, 240, 300];
    const e = make();
    measureWindow(e, (r) => widths[r]!);
    e.slideTo(11);
    e.setTranslate(-600);
    const active = e.state.activeIndex;
    measureWindow(e, (r) => widths[r]!);
    expect(e.state.activeIndex).toBe(active);
  });
});
