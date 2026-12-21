/**
 * The host's `params`, `width` and `height` accessors: their place and form on the host
 * object, and what each one reads.
 */
import { describe, it, expect } from 'vitest';
import { useSurferHost } from '../../src/vue/module-host';

const ACCESSORS = ['params', 'width', 'height'];

describe('host accessors', () => {
  it('sit between slidesSizesGrid and goTo, as getter-only own properties', () => {
    const host = useSurferHost({});
    const keys = Object.keys(host);
    const at = keys.indexOf('params');
    expect(keys.slice(at - 1, at + 4)).toEqual(['slidesSizesGrid', ...ACCESSORS, 'goTo']);
    expect(Object.getPrototypeOf(host)).toBe(Object.prototype);
    for (const key of ACCESSORS) {
      const d = Object.getOwnPropertyDescriptor(host, key)!;
      expect(d).toMatchObject({ enumerable: true, configurable: true, set: undefined });
      expect(d.get?.name).toBe(`get ${key}`);
    }
    host.dispose();
  });

  it('params is the engine params, after every change to them', () => {
    const host = useSurferHost({ slidesPerView: 1 });
    expect(host.params).toBe(host.engine.params);
    host.engine.setParams({ spaceBetween: 7 });
    expect(host.params).toBe(host.engine.params);
    expect(host.params.spaceBetween).toBe(7);
    host.dispose();
  });

  it('width and height read the container element, 0 without one', () => {
    const host = useSurferHost({});
    expect([host.width, host.height]).toEqual([0, 0]);
    host.containerEl.value = { clientWidth: 321, clientHeight: 123 } as HTMLElement;
    expect([host.width, host.height]).toEqual([321, 123]);
    host.containerEl.value = null;
    expect([host.width, host.height]).toEqual([0, 0]);
    host.dispose();
  });
});
