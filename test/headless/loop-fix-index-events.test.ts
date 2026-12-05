import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';

// A loop rotation is a coordinate-frame teleport: the slides trade layout positions and the
// strip shifts so nothing on screen changes. Index-change events must describe what the user
// sees, so a rotation emits none of them; the move that follows emits each one once (Swiper
// #8015: pagination flickered mid-drag, listeners saw transient wrong indexes).

const INDEX_EVENTS = ['activeIndexChange', 'slideChange', 'realIndexChange', 'snapIndexChange'];

function make(params: Record<string, unknown> = {}) {
  const engine = createEngine<number>(
    { slidesPerView: 1, spaceBetween: 0, loop: true, speed: 0, ...params },
    { scheduler: (fn) => fn() },
  );
  engine.setGeometry({ containerSize: 300 });
  engine.setSlides(Array.from({ length: 5 }, (_, i) => ({ data: i })));
  const heard: string[] = [];
  engine.onEvent((name) => {
    if (INDEX_EVENTS.includes(name)) heard.push(name);
  });
  return { engine, heard };
}

const activeReal = (engine: ReturnType<typeof make>['engine']) =>
  engine.state.slides.find((s) => s.isActive)?.realIndex;

describe('loop rotations emit no index-change events', () => {
  it('a wrapping slidePrev / slideNext emits each index event once', () => {
    const { engine, heard } = make();
    engine.slidePrev({ speed: 0 });
    expect(engine.state.realIndex).toBe(4);
    expect(heard.toSorted()).toEqual(INDEX_EVENTS.toSorted());

    heard.length = 0;
    engine.slideNext({ speed: 0 });
    expect(engine.state.realIndex).toBe(0);
    expect(heard.toSorted()).toEqual(INDEX_EVENTS.toSorted());
  });

  it.each([
    ['slidesPerView 1', {}],
    ['centered, slidesPerView 1.5', { centeredSlides: true, slidesPerView: 1.5 }],
  ] as const)(
    'a drag that wraps: silent at the rotation, one change on release (%s)',
    (_l, params) => {
      const { engine, heard } = make(params);
      let rotations = 0;
      engine.onEvent((name) => {
        if (name === 'loopFix') rotations += 1;
      });
      const y = 100;
      engine.pointerStart({ x: 150, y, time: 0 });
      // Dragging right (prev) from real 0: the move that crosses the threshold rotates the
      // last slide in before it, and moves nothing on screen — so it says nothing.
      engine.pointerMove({ x: 160, y, time: 1 });
      expect(rotations).toBe(1);
      expect(heard).toEqual([]);
      for (let i = 2; i <= 12; i += 1) engine.pointerMove({ x: 150 + i * 10, y, time: i });
      // Mid-drag the active slide is still real 0, flagged active where it sits.
      expect(engine.state.realIndex).toBe(0);
      expect(activeReal(engine)).toBe(0);
      expect(heard.filter((e) => e !== 'snapIndexChange')).toEqual([]);

      heard.length = 0;
      engine.pointerEnd({ x: 270, y, time: 13 });
      expect(engine.state.realIndex).toBe(4);
      expect(activeReal(engine)).toBe(4);
      for (const name of ['activeIndexChange', 'slideChange', 'realIndexChange']) {
        expect(heard.filter((e) => e === name)).toHaveLength(1);
      }
    },
  );
});
