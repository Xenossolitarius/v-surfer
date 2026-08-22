/**
 * Pure math for a slot-wheel spin: how many slides to pass, and how far that is in px.
 *
 * Distance is a sum of the slides actually passed rather than turns × strip, so a wheel
 * whose symbols are different widths (`slidesPerView: 'auto'`) lands on the right one.
 */
import { describe, it, expect } from 'vitest';
import { spinTravel, EASE_SPIN } from '../../src/headless/spin';

const uniform = (n: number, size = 200) => Array.from({ length: n }, () => size);

describe('spinTravel', () => {
  it('counts the whole turns plus the walk to the target', () => {
    const r = spinTravel({
      fromRealIndex: 0,
      toRealIndex: 3,
      count: 12,
      turns: 2,
      direction: 'next',
      sizes: uniform(12),
      gap: 0,
    });
    expect(r.steps).toBe(2 * 12 + 3);
    expect(r.distance).toBe(27 * 200);
  });

  it('lands on the target from anywhere in the strip', () => {
    for (const from of [0, 5, 11]) {
      for (const to of [0, 4, 11]) {
        const r = spinTravel({
          fromRealIndex: from,
          toRealIndex: to,
          count: 12,
          turns: 1,
          direction: 'next',
          sizes: uniform(12),
          gap: 0,
        });
        // whole turns, then however far round the target sits
        expect((from + r.steps) % 12).toBe(to);
        expect(r.steps).toBeGreaterThanOrEqual(12);
      }
    }
  });

  it('walks the other way round for a prev spin', () => {
    const r = spinTravel({
      fromRealIndex: 2,
      toRealIndex: 9,
      count: 12,
      turns: 1,
      direction: 'prev',
      sizes: uniform(12),
      gap: 0,
    });
    expect(r.steps).toBe(12 + 5); // 2 → 9 backwards is five steps
    expect((((2 - r.steps) % 12) + 12) % 12).toBe(9);
  });

  it('counts the gap between symbols as part of the travel', () => {
    const r = spinTravel({
      fromRealIndex: 0,
      toRealIndex: 1,
      count: 4,
      turns: 0,
      direction: 'next',
      sizes: uniform(4, 100),
      gap: 10,
    });
    expect(r.steps).toBe(1);
    expect(r.distance).toBe(110);
  });

  it('sums the sizes actually passed, not an average', () => {
    // a wheel of unequal symbols: passing 1 and 2 must cover exactly their widths
    const sizes = [100, 300, 50, 120];
    const r = spinTravel({
      fromRealIndex: 0,
      toRealIndex: 3,
      count: 4,
      turns: 0,
      direction: 'next',
      sizes,
      gap: 0,
    });
    expect(r.steps).toBe(3);
    expect(r.distance).toBe(100 + 300 + 50); // leaves 0, 1, 2 behind
  });

  it('a zero-turn spin to where it already is goes nowhere', () => {
    const r = spinTravel({
      fromRealIndex: 4,
      toRealIndex: 4,
      count: 12,
      turns: 0,
      direction: 'next',
      sizes: uniform(12),
      gap: 0,
    });
    expect(r.steps).toBe(0);
    expect(r.distance).toBe(0);
  });

  it('survives a strip too short to have sizes for every index', () => {
    const r = spinTravel({
      fromRealIndex: 0,
      toRealIndex: 1,
      count: 3,
      turns: 1,
      direction: 'next',
      sizes: [100],
      gap: 0,
    });
    expect(Number.isFinite(r.distance)).toBe(true);
    expect(r.steps).toBe(4);
  });
});

describe('EASE_SPIN', () => {
  it('starts and ends where a curve must', () => {
    expect(EASE_SPIN(0)).toBe(0);
    expect(EASE_SPIN(1)).toBe(1);
  });

  it('winds up before it lets go — slower than linear at the start', () => {
    expect(EASE_SPIN(0.1)).toBeLessThan(0.1);
  });

  it('spends its last stretch crawling, which is what reads as a wheel losing momentum', () => {
    // most of the distance is behind it well before the end
    expect(EASE_SPIN(0.7)).toBeGreaterThan(0.85);
    expect(EASE_SPIN(0.9)).toBeGreaterThan(0.97);
  });

  it('never doubles back', () => {
    let prev = -1;
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const v = EASE_SPIN(Math.min(1, t));
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});
