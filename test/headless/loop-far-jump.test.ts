import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';

// A loop jump that has to rotate the slides first (slideToLoop to a slide near the end of the
// order) commits the rotation as a duration-0 reposition, and the move itself a frame later.
// The reposition must change nothing on screen: every slide in view stays where it was.

const varWidth = (n: number): number => 120 + (n % 4) * 60;

interface Config {
  name: string;
  count: number;
  container: number;
  params: Record<string, unknown>;
  widths?: (n: number) => number;
}

const CONFIGS: Config[] = [
  { name: 'spv 2', count: 8, container: 800, params: { slidesPerView: 2 } },
  { name: 'spv 3', count: 8, container: 800, params: { slidesPerView: 3, spaceBetween: 10 } },
  {
    name: 'spv 2, group 2',
    count: 8,
    container: 800,
    params: { slidesPerView: 2, slidesPerGroup: 2 },
  },
  {
    name: 'spv 3, 2 additional',
    count: 10,
    container: 800,
    params: { slidesPerView: 3, loopAdditionalSlides: 2 },
  },
  {
    name: "'auto', equal widths",
    count: 12,
    container: 540,
    params: { slidesPerView: 'auto', spaceBetween: 10 },
    widths: () => 200,
  },
  {
    name: "'auto', variable widths",
    count: 12,
    container: 540,
    params: { slidesPerView: 'auto', spaceBetween: 10 },
    widths: varWidth,
  },
  {
    name: "'auto', variable widths, 2 additional",
    count: 12,
    container: 540,
    params: { slidesPerView: 'auto', spaceBetween: 10, loopAdditionalSlides: 2 },
    widths: varWidth,
  },
  {
    name: 'spv 3, centered',
    count: 10,
    container: 800,
    params: { slidesPerView: 3, centeredSlides: true },
  },
  {
    name: "'auto', variable widths, centered",
    count: 12,
    container: 540,
    params: { slidesPerView: 'auto', spaceBetween: 10, centeredSlides: true },
    widths: varWidth,
  },
];

function make(c: Config) {
  const queue: (() => void)[] = [];
  const engine = createEngine<number>(
    { loop: true, ...c.params },
    { scheduler: (fn) => queue.push(fn) },
  );
  engine.setSlides(Array.from({ length: c.count }, (_, i) => ({ data: i })));
  engine.setGeometry({
    containerSize: c.container,
    sizes: c.widths ? Array.from({ length: c.count }, (_, n) => c.widths!(n)) : undefined,
  });
  const settle = () => {
    while (queue.length) queue.shift()!();
  };
  return { engine, queue, settle };
}

// Screen position of each slide that is at least partly in view, by real index.
function onScreen(
  engine: ReturnType<typeof make>['engine'],
  container: number,
): Map<number, number> {
  const s = engine.state;
  const seen = new Map<number, number>();
  for (const slide of s.slides) {
    const x = s.translate + slide.offset;
    if (x < container - 0.5 && x + slide.size > 0.5) seen.set(slide.realIndex, x);
  }
  return seen;
}

describe('slideToLoop: the rotation before a far jump changes nothing on screen', () => {
  for (const c of CONFIGS) {
    it(c.name, () => {
      const { engine, queue, settle } = make(c);
      const moved: string[] = [];
      let rotations = 0;
      for (let from = 0; from < c.count; from += 1) {
        for (let to = 0; to < c.count; to += 1) {
          engine.slideToLoop(from, { speed: 0 });
          settle();
          const before = onScreen(engine, c.container);
          const order = engine.state.slides.map((s) => s.realIndex).join();
          engine.slideToLoop(to, { speed: 300 });
          if (queue.length === 0) continue; // no rotation was needed: nothing to check
          rotations += 1;
          expect(engine.state.slides.map((s) => s.realIndex).join()).not.toBe(order);
          const after = onScreen(engine, c.container);
          for (const [real, x] of before) {
            const now = after.get(real);
            if (now === undefined || Math.abs(now - x) > 0.5)
              moved.push(`${from}→${to}: S${real} at ${x}, then ${now ?? 'off screen'}`);
          }
          settle();
          // a group of 2 may land on the group's first slide, as frozen does
          if (c.params.slidesPerGroup === undefined && engine.state.realIndex !== to)
            moved.push(`${from}→${to}: landed on S${engine.state.realIndex}`);
          engine.onTransitionEnd();
        }
      }
      expect(rotations).toBeGreaterThan(0); // the sweep did exercise the rotation
      expect(moved).toEqual([]);
    });
  }

  it('the harness sequence: a far jump back after a full sweep each way', () => {
    // 'auto' + loop + variable widths, the case the frame check caught: from real 0 the jump to
    // real 9 goes back three slides, and the rotation drew S10 and S11 in place of S0..S2.
    const c = CONFIGS[5]!;
    const { engine, queue, settle } = make(c);
    for (let i = 0; i < c.count + 2; i += 1) {
      engine.slideNext({ speed: 0 });
      settle();
    }
    for (let i = 0; i < c.count + 2; i += 1) {
      engine.slidePrev({ speed: 0 });
      settle();
    }
    expect(engine.state.realIndex).toBe(0);
    const before = onScreen(engine, c.container);
    engine.slideToLoop(9);
    expect(queue.length).toBe(1); // the rotation is committed, the move waits a frame
    expect(onScreen(engine, c.container)).toEqual(before);
    settle();
    expect(engine.state.realIndex).toBe(9);
  });
});
