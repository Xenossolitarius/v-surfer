/**
 * The tween module in a real browser, where a CSS transition would be competing for the
 * same property. A linear curve is the giveaway: half way through the time is half way
 * along the strip — `ease` (the CSS default) is at ~65% by then, and `ease-out` further
 * still. If any CSS duration survived, the numbers would not land on the line.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import Tween, { TweenModule } from '../../src/vue/modules/tween';
import EffectDrum, { EffectDrumModule } from '../../src/vue/effects/drum';
import type { ModuleHost } from '../../src/vue/module-host';
import '../../src/vue/styles/index.css';

const SPEED = 1000;

let app: App | undefined;
let el: HTMLElement | undefined;

const settle = async () => {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await nextTick();
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

function mountTween(opts: {
  ease?: (t: number) => number;
  drum?: boolean;
  slidesPerView?: number;
}): () => ModuleHost {
  el = document.createElement('div');
  el.style.cssText = 'width:600px;height:240px';
  document.body.appendChild(el);

  let resolved: ModuleHost | null = null;
  app = createApp({
    render() {
      return h(
        Surfer,
        {
          modules: opts.drum ? [TweenModule, EffectDrumModule] : [TweenModule],
          slidesPerView: opts.slidesPerView ?? 1,
          spaceBetween: 0,
          speed: SPEED,
          style: { width: '100%', height: '100%' },
          onReady: (h2: ModuleHost) => {
            resolved = h2;
          },
        },
        {
          default: () => [
            ...Array.from({ length: 10 }, (_, i) =>
              h(Item, { data: i, key: i }, { default: () => h('div', `Slide ${i + 1}`) }),
            ),
            ...(opts.drum ? [h(EffectDrum)] : []),
            h(Tween, opts.ease ? { ease: opts.ease } : {}),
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

const wrapperX = (host: ModuleHost): number =>
  new DOMMatrixReadOnly(getComputedStyle(host.wrapperEl.value as HTMLElement).transform).m41;

describe('tween (browser, real frames)', () => {
  it('walks a linear curve along the strip and lands on the slide', async () => {
    const host = mountTween({ ease: (t) => t });
    await settle();
    host().engine.slideNext();
    await settle();

    // no CSS duration: the frames are the animation
    expect(getComputedStyle(host().wrapperEl.value as HTMLElement).transitionDuration).toBe('0s');

    await wait(SPEED / 2);
    const half = Math.abs(wrapperX(host())) / 600;
    // linear: half the time, half the way — CSS `ease` would be past 0.6 here
    expect(half).toBeGreaterThan(0.35);
    expect(half).toBeLessThan(0.65);
    expect(host().state.value.animating).toBe(true);

    await wait(SPEED);
    expect(wrapperX(host())).toBe(-600);
    expect(host().state.value.activeIndex).toBe(1);
    expect(host().state.value.animating).toBe(false);
  });

  it('takes a curve CSS cannot express — an overshoot that comes back', async () => {
    // Past the slide at 60% of the way through, then settling back onto it.
    const host = mountTween({ ease: (t) => (t < 0.6 ? t * 1.9 : 1.14 - (t - 0.6) * 0.35) });
    await settle();
    host().engine.slideNext();
    await settle();

    await wait(SPEED * 0.6);
    // sailed past the slide it is travelling to
    expect(Math.abs(wrapperX(host()))).toBeGreaterThan(620);

    await wait(SPEED * 0.6);
    expect(wrapperX(host())).toBe(-600);
    expect(host().state.value.animating).toBe(false);
  });

  it('makes a 3D effect follow the same curve, because progress is driven per frame', async () => {
    const host = mountTween({ ease: (t) => t, drum: true, slidesPerView: 3 });
    await settle();
    const first = el!.querySelector('.v-surfer-slide') as HTMLElement;
    const angle = (): number => {
      const m = new DOMMatrixReadOnly(getComputedStyle(first).transform);
      return Math.abs((Math.asin(Math.max(-1, Math.min(1, -m.m31))) * 180) / Math.PI);
    };

    host().engine.slideNext();
    await settle();
    await wait(SPEED / 2);
    // one step of a 10-face drum is 36°, and a linear curve is half way there
    const half = angle() / 36;
    expect(half).toBeGreaterThan(0.35);
    expect(half).toBeLessThan(0.65);

    await wait(SPEED);
    expect(angle()).toBeCloseTo(36, 0);
  });
});
