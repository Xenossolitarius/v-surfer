import { describe, it, expect } from 'vitest';
import { stepWalk } from '../../src/headless/step-through';

const walk = (over: Partial<Parameters<typeof stepWalk>[0]> = {}) =>
  stepWalk({ from: 0, to: 0, total: 6, loop: false, maxSteps: 0, ...over });

describe('stepWalk', () => {
  it('has nothing to walk when the target is where we already are', () => {
    expect(walk({ from: 2, to: 2 })).toBeNull();
  });

  it('has nothing to walk for a single hop — a plain move already does that', () => {
    expect(walk({ from: 2, to: 3 })).toBeNull();
    expect(walk({ from: 2, to: 1 })).toBeNull();
  });

  it('counts the hops forward', () => {
    expect(walk({ from: 0, to: 3 })).toEqual({ dir: 'next', steps: 3 });
  });

  it('counts the hops backward', () => {
    expect(walk({ from: 4, to: 1 })).toEqual({ dir: 'prev', steps: 3 });
  });

  it('takes the shortest way round when the slider loops', () => {
    // 0 → 4 of 6 is four hops forward but only two back
    expect(walk({ from: 0, to: 4, loop: true })).toEqual({ dir: 'prev', steps: 2 });
    expect(walk({ from: 4, to: 0, loop: true })).toEqual({ dir: 'next', steps: 2 });
  });

  it('keeps to the straight path when the slider does not loop', () => {
    expect(walk({ from: 0, to: 4, loop: false })).toEqual({ dir: 'next', steps: 4 });
    expect(walk({ from: 4, to: 0, loop: false })).toEqual({ dir: 'prev', steps: 4 });
  });

  it('breaks a tie forward, so an exactly-opposite card always turns the same way', () => {
    // 0 → 3 of 6 is three hops either way; picking at random would look like a bug
    expect(walk({ from: 0, to: 3, total: 6, loop: true })).toEqual({ dir: 'next', steps: 3 });
  });

  it('goes straight there when the walk would be longer than maxSteps', () => {
    expect(walk({ from: 0, to: 5, maxSteps: 3 })).toBeNull();
    expect(walk({ from: 0, to: 3, maxSteps: 3 })).toEqual({ dir: 'next', steps: 3 });
  });

  it('treats maxSteps 0 as no limit', () => {
    expect(walk({ from: 0, to: 5, total: 20, maxSteps: 0 })).toEqual({ dir: 'next', steps: 5 });
  });

  it('has nothing to walk on a list too short to have a middle', () => {
    expect(walk({ from: 0, to: 1, total: 2, loop: true })).toBeNull();
    expect(walk({ from: 0, to: 0, total: 1 })).toBeNull();
    expect(walk({ from: 0, to: 3, total: 0 })).toBeNull();
  });
});
