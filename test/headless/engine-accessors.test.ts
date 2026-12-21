/**
 * The engine's `state`, `params` and `hasPendingWrap` accessors: their place and form on the
 * engine object, and that each one follows every write to what it reads.
 */
import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';

const ACCESSORS = ['state', 'params', 'hasPendingWrap'];

function makeEngine(params: Record<string, unknown> = {}, scheduler?: (fn: () => void) => void) {
  const engine = createEngine<number>(
    { slidesPerView: 1, spaceBetween: 0, ...params },
    scheduler ? { scheduler } : {},
  );
  engine.setGeometry({ containerSize: 800 });
  engine.setSlides(Array.from({ length: 6 }, (_, i) => ({ data: i })));
  return engine;
}

describe('engine accessors', () => {
  it('sit just before subscribe / onEvent / destroy, as getter-only own properties', () => {
    const engine = makeEngine();
    const keys = Object.keys(engine);
    expect(keys.slice(-6)).toEqual([...ACCESSORS, 'subscribe', 'onEvent', 'destroy']);
    expect(Object.getPrototypeOf(engine)).toBe(Object.prototype);
    for (const key of keys) {
      const d = Object.getOwnPropertyDescriptor(engine, key)!;
      expect(d).toMatchObject({ enumerable: true, configurable: true });
      if (ACCESSORS.includes(key)) {
        expect(d).toMatchObject({ set: undefined });
        expect(d.get?.name).toBe(`get ${key}`);
      } else {
        expect(d).toMatchObject({ writable: true });
        expect(typeof d.value).toBe('function');
      }
    }
  });

  it('state is the snapshot the store holds, already when its listeners run', () => {
    const engine = makeEngine();
    const seen: boolean[] = [];
    engine.subscribe((s) => seen.push(engine.state === s));
    engine.slideTo(2);
    engine.setParams({ spaceBetween: 10 });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every(Boolean)).toBe(true);
    expect(engine.state.activeIndex).toBe(2);
    expect(Object.isFrozen(engine.state)).toBe(true);
  });

  it('params follows setParams and a breakpoint change, and keeps its object between them', () => {
    const engine = makeEngine({ breakpoints: { 640: { slidesPerView: 2 } } });
    const p0 = engine.params;
    expect(engine.params).toBe(p0);
    engine.setParams({ spaceBetween: 10 });
    expect(engine.params).not.toBe(p0);
    expect(engine.params.spaceBetween).toBe(10);
    const p1 = engine.params;
    engine.setBreakpointDimensions({ width: 700 });
    expect(engine.params).not.toBe(p1);
    expect(engine.params.slidesPerView).toBe(2);
    expect(engine.params.spaceBetween).toBe(10);
    engine.setBreakpointDimensions({ width: 500 });
    expect(engine.params.slidesPerView).toBe(1);
  });

  it('hasPendingWrap is true from a loop wrap until its deferred final runs or a nav flushes it', () => {
    const queue: (() => void)[] = [];
    const engine = makeEngine({ loop: true, speed: 0 }, (fn) => queue.push(fn));
    expect(engine.hasPendingWrap).toBe(false);
    for (let i = 0; i < 12 && !engine.hasPendingWrap; i++) engine.slideNext();
    expect(engine.hasPendingWrap).toBe(true);
    queue.splice(0).forEach((fn) => fn());
    expect(engine.hasPendingWrap).toBe(false);

    for (let i = 0; i < 12 && !engine.hasPendingWrap; i++) engine.slidePrev();
    expect(engine.hasPendingWrap).toBe(true);
    engine.slideTo(engine.state.activeIndex); // a new nav settles the pending wrap first
    expect(engine.hasPendingWrap).toBe(false);
    queue.splice(0).forEach((fn) => fn()); // the superseded callback does nothing
    expect(engine.hasPendingWrap).toBe(false);
  });
});
