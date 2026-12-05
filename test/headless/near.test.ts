import { describe, it, expect } from 'vitest';
import { nearWindow, isNearIndex } from '../../src/headless/near';

const slides = (count: number, visible: number[] = []) =>
  Array.from({ length: count }, (_, i) => ({ isVisible: visible.includes(i) }));

const nearSet = (w: ReturnType<typeof nearWindow>) =>
  Array.from({ length: w.count }, (_, i) => i).filter((i) => isNearIndex(w, i));

const base = { activeIndex: 0, slidesPerView: 1 as const, centeredSlides: false, loop: false };

describe('nearWindow', () => {
  it('widens the visible slides by the range on each side', () => {
    const w = nearWindow({ ...base, slides: slides(8, [3, 4]), activeIndex: 3, range: 1 });
    expect(nearSet(w)).toEqual([2, 3, 4, 5]);
  });

  it('range 0 is exactly the visible slides; a fractional range rounds down', () => {
    expect(nearSet(nearWindow({ ...base, slides: slides(8, [3, 4]), range: 0 }))).toEqual([3, 4]);
    expect(nearSet(nearWindow({ ...base, slides: slides(8, [3]), range: 1.9 }))).toEqual([2, 3, 4]);
  });

  it('before measurement, stands in the slides slidesPerView would show', () => {
    const w = nearWindow({
      ...base,
      slides: slides(8),
      activeIndex: 2,
      slidesPerView: 2.5,
      range: 1,
    });
    // 2.5 per view from slide 2 shows 2, 3 and part of 4; one more on each side.
    expect(nearSet(w)).toEqual([1, 2, 3, 4, 5]);
  });

  it('before measurement, a centered active slide shows its neighbours on both sides', () => {
    const w = nearWindow({
      ...base,
      slides: slides(8),
      activeIndex: 4,
      slidesPerView: 1.5,
      centeredSlides: true,
      range: 0,
    });
    expect(nearSet(w)).toEqual([3, 4, 5]);
  });

  it("'auto' with nothing measured counts the active slide alone", () => {
    const w = nearWindow({
      ...base,
      slides: slides(5),
      activeIndex: 1,
      slidesPerView: 'auto',
      range: 0,
    });
    expect(nearSet(w)).toEqual([1]);
  });

  it('wraps around the ring under loop', () => {
    const w = nearWindow({ ...base, slides: slides(6, [0]), loop: true, range: 1 });
    expect(nearSet(w)).toEqual([0, 1, 5]);
    const end = nearWindow({ ...base, slides: slides(6, [5]), loop: true, range: 2 });
    expect(nearSet(end)).toEqual([0, 1, 3, 4, 5]);
  });

  it('does not wrap without loop', () => {
    const w = nearWindow({ ...base, slides: slides(6, [0]), range: 1 });
    expect(nearSet(w)).toEqual([0, 1]);
  });
});
