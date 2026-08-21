/**
 * `easing` end to end: only a real browser interpolates a timing function, so the proof
 * that the curve is followed — rather than merely written to the style attribute — lives
 * here. Sampled a fifth of the way into a 1000ms move: the default `ease` is barely under
 * way, the front-loaded bezier is most of the way there.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { mountKitSurfer, type MountedKit } from '../../test/setup/browser-harness';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';
import EffectDrum, { EffectDrumModule } from '../../src/vue/effects/drum';
import '../../src/vue/styles/index.css';

/** Sprints away, coasts in — nothing like the default `ease` at a fifth of the way. */
const BEZIER = 'cubic-bezier(0.05, 0.9, 0.1, 1)';
const SPEED = 1000;
const SAMPLE_AT = 200;

let kitMounted: MountedKit | undefined;
let app: App | undefined;
let el: HTMLElement | undefined;

const settle = async () => {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  kitMounted?.destroy();
  kitMounted = undefined;
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

/** How far through a 600px move the wrapper has travelled, as a fraction. */
async function wrapperProgress(easing?: string): Promise<number> {
  kitMounted = mountKitSurfer(
    5,
    { slidesPerView: 1, spaceBetween: 0, speed: SPEED, ...(easing ? { easing } : {}) },
    600,
    160,
    600,
  );
  await settle();
  const wrapper = kitMounted.host.wrapperEl.value as HTMLElement;
  kitMounted.host.engine.slideNext();
  await wait(SAMPLE_AT);
  const x = new DOMMatrixReadOnly(getComputedStyle(wrapper).transform).m41;
  return Math.abs(x) / 600;
}

/** The same fraction for an effect that parks the wrapper and turns the slides instead. */
async function drumProgress(easing?: string): Promise<number> {
  el = document.createElement('div');
  el.style.cssText = 'width:600px;height:240px';
  document.body.appendChild(el);
  let resolved: ModuleHost | null = null;
  app = createApp({
    render() {
      return h(
        Surfer,
        {
          modules: [EffectDrumModule],
          slidesPerView: 3,
          speed: SPEED,
          ...(easing ? { easing } : {}),
          style: { width: '100%', height: '100%' },
          onReady: (h2: ModuleHost) => {
            resolved = h2;
          },
        },
        {
          default: () => [
            ...Array.from({ length: 10 }, (_, i) => h(Item, { data: i, key: i })),
            h(EffectDrum),
          ],
        },
      );
    },
  });
  app.mount(el);
  await settle();

  const first = el.querySelector('.v-surfer-slide') as HTMLElement;
  const angle = (): number => {
    const m = new DOMMatrixReadOnly(getComputedStyle(first).transform);
    return Math.abs((Math.asin(Math.max(-1, Math.min(1, -m.m31))) * 180) / Math.PI);
  };
  resolved!.engine.slideNext();
  await wait(SAMPLE_AT);
  // one step of a 10-face drum is 36°
  return angle() / 36;
}

describe('easing (browser, real interpolation)', () => {
  it('follows the curve on the wrapper, not just the style attribute', async () => {
    const plain = await wrapperProgress();
    kitMounted?.destroy();
    kitMounted = undefined;
    const eased = await wrapperProgress(BEZIER);

    expect(plain).toBeLessThan(0.45);
    expect(eased).toBeGreaterThan(0.55);
    expect(eased).toBeGreaterThan(plain);
  });

  it('follows it on the slides of a virtualTranslate effect too', async () => {
    const plain = await drumProgress();
    app?.unmount();
    el?.remove();
    app = undefined;
    el = undefined;
    const eased = await drumProgress(BEZIER);

    expect(plain).toBeLessThan(0.45);
    expect(eased).toBeGreaterThan(0.55);
  });

  it('honours the slide-level CSS var when no easing param is set', async () => {
    // The stylesheet hook the docs point at, for consumers who never touch JS.
    const style = document.createElement('style');
    style.textContent = `.v-surfer-slide { --v-surfer-slide-transition-timing-function: ${BEZIER}; }`;
    document.head.appendChild(style);
    try {
      const viaCss = await drumProgress();
      expect(viaCss).toBeGreaterThan(0.55);
    } finally {
      style.remove();
    }
  });
});
