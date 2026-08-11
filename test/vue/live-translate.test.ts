import { describe, it, expect } from 'vitest';
import { readLiveTranslate } from '../../src/vue/live-translate';

function elWithTransform(transform: string): HTMLElement {
  const el = document.createElement('div');
  el.style.transform = transform;
  document.body.appendChild(el);
  return el;
}

describe('readLiveTranslate (frozen utils/getTranslate port)', () => {
  it('reads tx from a 2d matrix (horizontal)', () => {
    const el = elWithTransform('matrix(1, 0, 0, 1, -88.5, 0)');
    expect(readLiveTranslate(el, 'horizontal', false)).toBe(-88.5);
    el.remove();
  });

  it('reads m41/m42 from a 3d matrix', () => {
    const el = elWithTransform('matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -120, -40, 0, 1)');
    expect(readLiveTranslate(el, 'horizontal', false)).toBe(-120);
    expect(readLiveTranslate(el, 'vertical', false)).toBe(-40);
    el.remove();
  });

  it('reads ty from a 2d matrix (vertical)', () => {
    const el = elWithTransform('matrix(1, 0, 0, 1, 0, -300)');
    expect(readLiveTranslate(el, 'vertical', false)).toBe(-300);
    el.remove();
  });

  it('un-mirrors horizontal rtl back to the canonical sign', () => {
    const el = elWithTransform('matrix(1, 0, 0, 1, 88, 0)');
    expect(readLiveTranslate(el, 'horizontal', true)).toBe(-88);
    el.remove();
  });

  it('vertical rtl is cosmetic: no mirroring', () => {
    const el = elWithTransform('matrix(1, 0, 0, 1, 0, -300)');
    expect(readLiveTranslate(el, 'vertical', true)).toBe(-300);
    el.remove();
  });

  it('returns undefined when nothing is measurable', () => {
    expect(readLiveTranslate(null, 'horizontal', false)).toBeUndefined();
    const none = elWithTransform('none');
    expect(readLiveTranslate(none, 'horizontal', false)).toBeUndefined();
    none.remove();
    // non-browser DOMs may echo the raw function string instead of a resolved matrix
    const raw = elWithTransform('translate3d(-600px, 0px, 0px)');
    expect(readLiveTranslate(raw, 'horizontal', false)).toBeUndefined();
    raw.remove();
  });
});
