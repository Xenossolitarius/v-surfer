import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';
import { linkControllers } from '../../src/headless/controller';

function mkEngine(direction: 'horizontal' | 'vertical', size: number) {
  const e = createEngine<number>({ slidesPerView: 1, spaceBetween: 0, direction, speed: 300 });
  e.setSlides([0, 1, 2, 3, 4].map((d) => ({ data: d })));
  e.setGeometry({ containerSize: size });
  return e;
}

describe('controller across directions', () => {
  it('horizontal master drives vertical slave through a real swipe, and back (twoWay)', () => {
    const h = mkEngine('horizontal', 600);
    const v = mkEngine('vertical', 400);
    const link = linkControllers([
      { from: h, to: v },
      { from: v, to: h },
    ]);

    // --- swipe the horizontal master (finger moves along X only) ---
    h.pointerStart({ x: 300, y: 100, time: 0 });
    h.pointerMove({ x: 290, y: 100, time: 16 }); // >5px: arms threshold, re-anchors at 290
    h.pointerMove({ x: 250, y: 100, time: 32 }); // -40 from anchor
    h.pointerMove({ x: 100, y: 100, time: 48 }); // -190 from anchor
    // mid-drag: slave must track proportionally (600px grid → 400px grid)
    expect(h.state.translate).toBe(-190);
    expect(v.state.translate).toBeCloseTo((-190 * 400) / 600, 5);

    h.pointerEnd({ x: 100, y: 100, time: 64 }); // short swipe → next slide
    expect(h.state.activeIndex).toBe(1);
    expect(h.state.translate).toBe(-600);
    expect(v.state.translate).toBeCloseTo(-400, 5);
    expect(v.state.transitionDuration).toBe(300); // follows with the master's speed

    // --- now swipe the vertical one (finger moves along Y only) ---
    v.onTransitionEnd();
    h.onTransitionEnd();
    v.pointerStart({ x: 100, y: 300, time: 1000 });
    v.pointerMove({ x: 100, y: 290, time: 1016 }); // arms, re-anchors at 290
    v.pointerMove({ x: 100, y: 250, time: 1032 }); // -40 from anchor
    v.pointerMove({ x: 100, y: 150, time: 1048 }); // -140 from anchor
    expect(v.state.translate).toBe(-540); // -400 - 140
    expect(h.state.translate).toBeCloseTo((-540 * 600) / 400, 5); // 400px grid → 600px grid

    v.pointerEnd({ x: 100, y: 150, time: 1064 }); // short swipe → next slide
    expect(v.state.activeIndex).toBe(2);
    expect(v.state.translate).toBe(-800);
    expect(h.state.translate).toBeCloseTo(-1200, 5);
    expect(h.state.activeIndex).toBe(2);

    link.destroy();
  });
});
