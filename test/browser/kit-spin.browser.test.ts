/**
 * The spin module driving a real drum in a real browser — the slot machine it exists for.
 *
 * The point the unit tests cannot make: the drum's rotation follows `slide.progress`, which
 * is bounded to the strip, so the only way it can roll through several revolutions is if the
 * strip really rotates underneath. Here the transforms are live, so the faces can be watched
 * turning and the landing can be read off the DOM.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import EffectDrum, { EffectDrumModule } from '../../src/vue/effects/drum';
import Spin, { SpinModule } from '../../src/vue/modules/spin';
import type { ModuleHost } from '../../src/vue/module-host';
import type { SpinApi } from '../../src/vue/modules/spin';
import '../../src/vue/styles/core.css';
import '../../src/vue/styles/effect-drum.css';

const COUNT = 10;

let app: App | undefined;
let el: HTMLElement | undefined;

function mountWheel() {
  el = document.createElement('div');
  el.style.cssText = 'width:220px;height:300px;background:#101014';
  document.body.appendChild(el);

  let resolved: ModuleHost | null = null;
  app = createApp({
    render() {
      return h(
        Surfer,
        {
          modules: [EffectDrumModule, SpinModule],
          direction: 'vertical',
          slidesPerView: 3,
          spaceBetween: 0,
          loop: true,
          speed: 300,
          style: { width: '100%', height: '100%' },
          onReady: (h2: ModuleHost) => {
            resolved = h2;
          },
        },
        {
          default: () => [
            ...Array.from({ length: COUNT }, (_, i) =>
              h(
                Item,
                { data: i, key: i },
                { default: () => h('div', { style: { width: '100%', height: '100%' } }, `${i}`) },
              ),
            ),
            h(EffectDrum),
            h(Spin),
          ],
        },
      );
    },
  });
  app.mount(el);
  return () => {
    if (!resolved) throw new Error('host not ready');
    return resolved;
  };
}

const settle = async () => {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await nextTick();
};

/** The active face's rotateX, in degrees, straight off the live transform. */
const activeAngle = (): number => {
  const face = el!.querySelector('.v-surfer-slide-active') as HTMLElement;
  const m = /rotateX\((-?[\d.]+)deg\)/.exec(face.style.transform);
  return m ? Number(m[1]) : 0;
};

const activeLabel = (): string =>
  (el!.querySelector('.v-surfer-slide-active') as HTMLElement).textContent!.trim();

afterEach(() => {
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

describe('spin (browser, a drum as a slot wheel)', () => {
  it('rolls through several revolutions and stops on the symbol asked for', async () => {
    const host = mountWheel();
    await settle();
    const api = host().modules.spin as SpinApi;

    // sample which symbol is at the window as the wheel turns
    const seen = new Set<string>();
    const sampler = setInterval(() => seen.add(activeLabel()), 8);
    const landed = await api.spin({ to: 7, turns: 2, duration: 700 });
    clearInterval(sampler);
    await settle();

    expect(landed).toBe(7);
    expect(activeLabel()).toBe('7');
    // every symbol passed the window: the strip really rotated, it did not just re-render
    expect(seen.size).toBe(COUNT);
    expect(api.spinning).toBe(false);
    expect(host().state.value.animating).toBe(false);
  });

  it('leaves the wheel square on its face, not between two', async () => {
    const host = mountWheel();
    await settle();
    const api = host().modules.spin as SpinApi;
    await api.spin({ to: 4, turns: 1, duration: 500 });
    await settle();
    // the drum's front face sits at 0°; a wheel stopped mid-step would not
    expect(Math.abs(activeAngle())).toBeLessThan(0.5);
    expect(activeLabel()).toBe('4');
  });

  it('actually turns the faces while it flies', async () => {
    const host = mountWheel();
    await settle();
    const api = host().modules.spin as SpinApi;
    const angles: number[] = [];
    const sampler = setInterval(() => angles.push(activeAngle()), 8);
    await api.spin({ to: 2, turns: 1, duration: 500 });
    clearInterval(sampler);

    // mid-flight the active face is caught part-way round rather than parked at 0
    expect(angles.some((a) => Math.abs(a) > 3)).toBe(true);
  });

  it('lands on every symbol asked for, one after another', async () => {
    const host = mountWheel();
    await settle();
    const api = host().modules.spin as SpinApi;
    for (const target of [3, 8, 0, 5]) {
      const landed = await api.spin({ to: target, turns: 1, duration: 260 });
      await settle();
      expect(landed).toBe(target);
      expect(activeLabel()).toBe(String(target));
    }
  });
});
