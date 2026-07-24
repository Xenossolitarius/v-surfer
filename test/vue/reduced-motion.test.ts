import { describe, it, expect } from 'vitest';
import { useSurferHost } from '../../src/vue/module-host';

describe('host.reducedMotion', () => {
  it('exposes a reactive boolean ref defaulting to false', () => {
    const host = useSurferHost();
    expect(host.reducedMotion.value).toBe(false);
    host.reducedMotion.value = true;
    expect(host.reducedMotion.value).toBe(true);
    host.dispose();
  });
});
