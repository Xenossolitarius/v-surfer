/**
 * `easing` — the timing function the engine asks for on a transition, alongside the
 * duration it already reports. The engine never interprets it: it is a CSS timing
 * function string carried through to whoever renders, exactly like transitionDuration.
 * `''` is the unspecified state, so the renderer can assign it verbatim and let the
 * stylesheet decide.
 */
import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';

const BEZIER = 'cubic-bezier(0.05, 0.9, 0.1, 1)';

function ready(params: Record<string, unknown> = {}) {
  const engine = createEngine<{ n: number }>({ slidesPerView: 1, threshold: 0, ...params });
  engine.setGeometry({ containerSize: 100 });
  engine.setSlides([0, 1, 2, 3, 4].map((n) => ({ data: { n } })));
  return engine;
}

describe('easing', () => {
  it('reports nothing by default, so the stylesheet keeps deciding', () => {
    const engine = ready();
    expect(engine.state.transitionTimingFunction).toBe('');
    engine.slideNext({ speed: 300 });
    expect(engine.state.transitionTimingFunction).toBe('');
  });

  it('carries the param onto an engine-driven transition', () => {
    const engine = ready({ easing: BEZIER });
    engine.slideNext({ speed: 300 });
    expect(engine.state.transitionTimingFunction).toBe(BEZIER);
  });

  it('takes a per-call easing over the param, for that move only', () => {
    const engine = ready({ easing: BEZIER });
    engine.slideTo(2, { speed: 300, easing: 'linear' });
    expect(engine.state.transitionTimingFunction).toBe('linear');

    // the next move with no easing of its own falls back to the param
    engine.onTransitionEnd();
    engine.slideTo(3, { speed: 300 });
    expect(engine.state.transitionTimingFunction).toBe(BEZIER);
  });

  it('accepts a per-call easing on every navigation method', () => {
    const engine = ready();
    engine.slideNext({ speed: 300, easing: 'linear' });
    expect(engine.state.transitionTimingFunction).toBe('linear');
    engine.onTransitionEnd();

    engine.slidePrev({ speed: 300, easing: 'ease-in' });
    expect(engine.state.transitionTimingFunction).toBe('ease-in');
    engine.onTransitionEnd();

    engine.slideToClosest({ speed: 300, easing: 'steps(4)' });
    expect(engine.state.transitionTimingFunction).toBe('steps(4)');
  });

  it('carries it on a loop-aware move too', () => {
    const engine = createEngine<{ n: number }>({ slidesPerView: 1, threshold: 0, loop: true });
    engine.setGeometry({ containerSize: 100 });
    engine.setSlides([0, 1, 2, 3, 4].map((n) => ({ data: { n } })));
    engine.slideToLoop(3, { speed: 300, easing: BEZIER });
    expect(engine.state.transitionTimingFunction).toBe(BEZIER);
  });

  it('rides along with a controller-driven setTranslate', () => {
    const engine = ready({ easing: BEZIER });
    engine.setTranslate(-40, { speed: 300 });
    expect(engine.state.transitionTimingFunction).toBe(BEZIER);
    engine.setTranslate(-60, { speed: 300, easing: 'linear' });
    expect(engine.state.transitionTimingFunction).toBe('linear');
  });

  it('leaves a drag alone — following the finger has no curve to follow', () => {
    const engine = ready({ easing: BEZIER });
    engine.pointerStart({ x: 50, y: 10, time: 0 });
    engine.pointerMove({ x: 30, y: 10, time: 16 });
    expect(engine.state.transitionDuration).toBe(0);
    expect(engine.state.transitionTimingFunction).toBe('');
    // …but the release, which the engine does animate, carries it
    engine.pointerEnd({ x: 30, y: 10, time: 32 });
    expect(engine.state.transitionTimingFunction).toBe(BEZIER);
  });
});
