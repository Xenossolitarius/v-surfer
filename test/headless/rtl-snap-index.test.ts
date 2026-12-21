import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';
import { paginationModel } from '../../src/headless/pagination';

// rtl mirrors the strip, not the order of the snaps: at every step the rtl engine must report the
// snapIndex, snapIndexChange and pagination bullet the same engine reports in ltr.

const CONFIGS: { name: string; count: number; params: Record<string, unknown> }[] = [
  { name: 'spv 1', count: 5, params: { slidesPerView: 1 } },
  {
    name: 'spv 2, group 2',
    count: 7,
    params: { slidesPerView: 2, slidesPerGroup: 2, spaceBetween: 10 },
  },
  { name: 'spv 1.5, centered', count: 6, params: { slidesPerView: 1.5, centeredSlides: true } },
  { name: 'spv 3, free mode', count: 8, params: { slidesPerView: 3, freeMode: true } },
];

function run(params: Record<string, unknown>, count: number, rtl: boolean) {
  const engine = createEngine<number>({ ...params, rtl });
  engine.setGeometry({ containerSize: 800 });
  engine.setSlides(Array.from({ length: count }, (_, i) => ({ data: i })));
  let changes = 0;
  engine.onEvent((name) => {
    if (name === 'snapIndexChange') changes += 1;
  });
  const pag = {
    type: 'bullets' as const,
    loop: false,
    slidesPerGroup: engine.params.slidesPerGroup,
    slidesLength: count,
  };
  const seen: string[] = [];
  const look = (step: string) => {
    const s = engine.state;
    seen.push(
      `${step}: snap ${s.snapIndex}, changes ${changes}, bullet ${paginationModel(s, pag).current}`,
    );
  };
  look('init');
  for (const i of [2, 4, 1, count - 1, 0]) {
    engine.slideTo(i, { speed: 0 });
    look(`slideTo ${i}`);
  }
  engine.slideNext({ speed: 0 });
  look('next');
  engine.slideNext({ speed: 0 });
  look('next');
  engine.slidePrev({ speed: 0 });
  look('prev');
  return seen;
}

describe('rtl: snapIndex, snapIndexChange and the pagination bullet follow the slides', () => {
  for (const c of CONFIGS) {
    it(c.name, () => {
      const ltr = run(c.params, c.count, false);
      expect(ltr.some((l) => !l.includes('snap 0'))).toBe(true); // the steps do leave snap 0
      expect(run(c.params, c.count, true)).toEqual(ltr);
    });
  }

  it('slideTo(2) of 5 in rtl is snap 2 (the reported case)', () => {
    const engine = createEngine<number>({ slidesPerView: 1, rtl: true });
    engine.setGeometry({ containerSize: 800 });
    engine.setSlides(Array.from({ length: 5 }, (_, i) => ({ data: i })));
    engine.slideTo(2, { speed: 0 });
    expect(engine.state.translate).toBe(1600); // the snapshot's rtl translate is mirrored
    expect(engine.state.snapIndex).toBe(2);
  });
});
