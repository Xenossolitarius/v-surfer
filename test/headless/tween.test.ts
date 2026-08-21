/**
 * The frame maths behind the tween module: elapsed time to a position on the curve.
 * Pure, so the module itself is left with nothing but frames and engine calls.
 */
import { describe, it, expect } from 'vitest';
import { tweenAt, EASE_OUT_CUBIC } from '../../src/headless/tween';

const linear = (t: number): number => t;

describe('tweenAt', () => {
  it('starts at the start and ends exactly on the target', () => {
    expect(tweenAt({ from: 0, to: -600, duration: 300 }, 0, linear)).toEqual({
      value: 0,
      done: false,
    });
    expect(tweenAt({ from: 0, to: -600, duration: 300 }, 300, linear)).toEqual({
      value: -600,
      done: true,
    });
  });

  it('reads the curve in between', () => {
    expect(tweenAt({ from: 0, to: -600, duration: 300 }, 150, linear).value).toBe(-300);
    // easeOutCubic is most of the way there at the halfway point
    expect(tweenAt({ from: 0, to: -600, duration: 300 }, 150, EASE_OUT_CUBIC).value).toBeCloseTo(
      -525,
      0,
    );
  });

  it('lands on the target rather than on the curve, so overshoot always resolves', () => {
    const overshoot = (t: number): number => (t < 1 ? t * 1.4 : 1.2);
    const mid = tweenAt({ from: 0, to: -100, duration: 300 }, 150, overshoot);
    expect(mid.value).toBeCloseTo(-70, 5); // free to sail past on the way…
    const end = tweenAt({ from: 0, to: -100, duration: 300 }, 300, overshoot);
    expect(end).toEqual({ value: -100, done: true }); // …never to end past it
  });

  it('is done immediately when there is no duration to spend', () => {
    expect(tweenAt({ from: 0, to: -600, duration: 0 }, 0, linear)).toEqual({
      value: -600,
      done: true,
    });
  });

  it('never runs past the end, however late the frame', () => {
    expect(tweenAt({ from: 0, to: -600, duration: 300 }, 5000, linear)).toEqual({
      value: -600,
      done: true,
    });
  });

  it('survives an easing that returns nonsense', () => {
    // A consumer function is a consumer function: NaN must not strand the strip.
    const bad = (): number => Number.NaN;
    expect(tweenAt({ from: 0, to: -600, duration: 300 }, 150, bad).value).toBe(0);
  });
});
