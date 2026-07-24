import { describe, it, expect } from 'vitest';
import {
  applyEffectOverrides,
  clearEffectOverrides,
} from '../../../src/vue/effects/effect-overrides';

describe('applyEffectOverrides', () => {
  it('merges the effect keys over foreign keys already present', () => {
    const prev = { speed: 0, direction: 'vertical' as const };
    const result = applyEffectOverrides(prev, [], { slidesPerView: 1, spaceBetween: 0 });
    expect(result).toEqual({ speed: 0, direction: 'vertical', slidesPerView: 1, spaceBetween: 0 });
  });

  it('drops previously-owned keys that are no longer in next, keeping foreign keys', () => {
    const prev = { speed: 0, slidesPerView: 1, spaceBetween: 0 };
    // Effect previously owned slidesPerView + spaceBetween; now owns only slidesPerView.
    const result = applyEffectOverrides(prev, ['slidesPerView', 'spaceBetween'], {
      slidesPerView: 1,
    });
    expect(result).toEqual({ speed: 0, slidesPerView: 1 });
  });

  it('returns the SAME reference when nothing changes (skip-write signal)', () => {
    const prev = { speed: 0, slidesPerView: 1 };
    const result = applyEffectOverrides(prev, ['slidesPerView'], { slidesPerView: 1 });
    expect(result).toBe(prev);
  });
});

describe('clearEffectOverrides', () => {
  it('removes only the owned keys, preserving foreign ones', () => {
    const prev = { speed: 0, direction: 'vertical' as const, slidesPerView: 1, spaceBetween: 0 };
    const result = clearEffectOverrides(prev, ['slidesPerView', 'spaceBetween']);
    expect(result).toEqual({ speed: 0, direction: 'vertical' });
  });

  it('returns an empty object when the effect owned everything', () => {
    const prev = { slidesPerView: 1, spaceBetween: 0 };
    expect(clearEffectOverrides(prev, ['slidesPerView', 'spaceBetween'])).toEqual({});
  });
});
