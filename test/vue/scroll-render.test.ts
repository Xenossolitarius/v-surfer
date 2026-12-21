import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';
import { cssModeDrawsAlike } from '../../src/vue/scroll-render';

// 800px container, 2 per view: 400px slides, a snap every 400px.
function engine(params: Record<string, unknown> = {}) {
  const e = createEngine<number>({ slidesPerView: 2, spaceBetween: 0, cssMode: true, ...params });
  e.setGeometry({ containerSize: 800 });
  e.setSlides(Array.from({ length: 6 }, (_, i) => ({ data: i })));
  return e;
}

describe('cssModeDrawsAlike', () => {
  it('a scroll that changes no slide flag draws alike, until progress counts', () => {
    const e = engine();
    e.setTranslate(-20);
    const a = e.state;
    e.setTranslate(-60);
    const b = e.state;
    expect(a.translate).not.toBe(b.translate);
    expect(cssModeDrawsAlike(a, b, false)).toBe(true);
    expect(cssModeDrawsAlike(a, b, true)).toBe(false);
  });

  it('a scroll that changes a slide flag or the active slide draws differently', () => {
    const e = engine();
    const rest = e.state;
    e.setTranslate(-20); // slide 0 leaves full view, slide 2 enters
    expect(cssModeDrawsAlike(rest, e.state, false)).toBe(false);
    const before = e.state;
    e.setTranslate(-380); // past the midpoint: slide 1 is active
    expect(e.state.activeIndex).not.toBe(before.activeIndex);
    expect(cssModeDrawsAlike(before, e.state, false)).toBe(false);
  });

  it('is never alike outside css mode', () => {
    const e = engine({ cssMode: false });
    e.setTranslate(-20);
    const a = e.state;
    e.setTranslate(-60);
    expect(cssModeDrawsAlike(a, e.state, false)).toBe(false);
  });

  it('counts every field it does not know, so a new snapshot field renders', () => {
    const e = engine();
    e.setTranslate(-20);
    const a = e.state;
    e.setTranslate(-60);
    const b = e.state;
    const withField = (s: typeof a, v: unknown) => ({ ...s, somethingNew: v }) as typeof a;
    expect(cssModeDrawsAlike(withField(a, 1), withField(b, 2), false)).toBe(false);
    expect(cssModeDrawsAlike(withField(a, [1]), withField(b, [1]), false)).toBe(false);
    expect(cssModeDrawsAlike(withField(a, { x: 1 }), withField(b, { x: 1 }), false)).toBe(true);
    const slideField = (s: typeof a, v: unknown) =>
      ({ ...s, slides: s.slides.map((c) => ({ ...c, extra: v })) }) as typeof a;
    expect(cssModeDrawsAlike(slideField(a, 1), slideField(b, 2), false)).toBe(false);
  });

  it('a re-measure draws differently', () => {
    const e = engine();
    e.setTranslate(-20);
    const a = e.state;
    e.setGeometry({ containerSize: 700 });
    expect(cssModeDrawsAlike(a, e.state, false)).toBe(false);
  });
});
