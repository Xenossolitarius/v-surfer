import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';

// slidesPerView 'auto' + slidesPerGroupAuto: slidePrev pages back so the slide right before
// the active one ends up fully in view — without overshooting it, and without getting stuck
// when that slide is wider than the view (Swiper #8235). 300px view throughout.
function prevSequence(widths: number[], start: number, steps: number, loop = false): number[] {
  const engine = createEngine<number>(
    { slidesPerView: 'auto', slidesPerGroupAuto: true, spaceBetween: 0, loop, speed: 0 },
    { scheduler: (fn) => fn() },
  );
  engine.setSlides(widths.map((_, i) => ({ data: i })));
  engine.setGeometry({ containerSize: 300, sizes: widths });
  const index = () => (loop ? engine.state.realIndex : engine.state.activeIndex);
  if (loop) engine.slideToLoop(start, { speed: 0 });
  else engine.slideTo(start, { speed: 0 });
  const sequence = [index()];
  for (let i = 0; i < steps; i += 1) {
    engine.slidePrev({ speed: 0 });
    sequence.push(index());
  }
  return sequence;
}

describe('slidesPerGroupAuto: slidePrev', () => {
  it('lands where the previous slides fill the view, not one past it', () => {
    // 120px slides: two fit fully before slide 4, so prev lands on 2 (1 would cut off 3).
    expect(prevSequence(Array(6).fill(120), 4, 2)).toEqual([4, 2, 0]);
  });

  it('moves past slides wider than the view, one at a time', () => {
    expect(prevSequence(Array(5).fill(400), 3, 3)).toEqual([3, 2, 1, 0]);
  });

  it('pages evenly in loop mode', () => {
    expect(prevSequence(Array(8).fill(120), 4, 4, true)).toEqual([4, 2, 0, 6, 4]);
  });
});
