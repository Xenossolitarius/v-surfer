/**
 * Real-layout check for the deck effect: the fan only exists once a real browser applies
 * `perspective` and projects the receding cards, which happy-dom cannot do. The transform
 * strings themselves are covered by test/headless/effects/deck.test.ts.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import EffectDeck, { EffectDeckModule } from '../../src/vue/effects/deck';
import type { ModuleHost } from '../../src/vue/module-host';
import '../../src/vue/styles/core.css';
import '../../src/vue/styles/effect-deck.css';

const PALETTE = ['#dc0d15', '#ab1917', '#1e1e25', '#3a3a44', '#0d0d11', '#2a2a33'];

let app: App | undefined;
let el: HTMLElement | undefined;

function mountDeck(slideCount: number, params: Record<string, unknown> = {}) {
  el = document.createElement('div');
  el.style.cssText = 'width:600px;height:300px;background:#121217';
  document.body.appendChild(el);

  let resolved: ModuleHost | null = null;
  app = createApp({
    render() {
      return h(
        Surfer,
        {
          modules: [EffectDeckModule],
          loop: true,
          style: { width: '100%', height: '100%' },
          onReady: (h2: ModuleHost) => {
            resolved = h2;
          },
          ...params,
        },
        {
          default: () => [
            ...Array.from({ length: slideCount }, (_, i) =>
              h(
                Item,
                { data: i, key: i },
                {
                  default: () =>
                    h(
                      'div',
                      {
                        style: {
                          width: '100%',
                          height: '100%',
                          boxSizing: 'border-box',
                          border: '3px solid rgba(255,255,255,0.35)',
                          borderRadius: '8px',
                          background: PALETTE[i % PALETTE.length],
                        },
                      },
                      `${i + 1}`,
                    ),
                },
              ),
            ),
            h(EffectDeck),
          ],
        },
      );
    },
  });
  app.mount(el);
  return {
    root: el,
    host: () => {
      if (!resolved) throw new Error('host not ready');
      return resolved;
    },
  };
}

const settle = async () => {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await nextTick();
};

/** Each card's projected box, measured against the window's centre. */
const cards = (root: HTMLElement) => {
  const cr = root.getBoundingClientRect();
  return (Array.from(root.querySelectorAll('.v-surfer-slide')) as HTMLElement[]).map((slide) => {
    const r = slide.getBoundingClientRect();
    return {
      el: slide,
      dx: r.left + r.width / 2 - (cr.left + cr.width / 2),
      width: r.width,
      z: Number(getComputedStyle(slide).zIndex),
      active: slide.classList.contains('v-surfer-slide-active'),
    };
  });
};

afterEach(() => {
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

describe('deck effect (browser, real 3D layout)', () => {
  it('lands the front card dead centre at its natural size', async () => {
    const { root } = mountDeck(6);
    await settle();
    const front = cards(root).find((c) => c.active)!;
    expect(Math.abs(front.dx)).toBeLessThan(1);
    expect(Math.round(front.width)).toBe(600);
  });

  it('fans the neighbours out to either side and shrinks them by perspective alone', async () => {
    const { root } = mountDeck(6);
    await settle();
    const all = cards(root);
    const front = all.find((c) => c.active)!;
    const right = all.filter((c) => c.dx > 1).sort((a, b) => a.dx - b.dx);
    const left = all.filter((c) => c.dx < -1).sort((a, b) => b.dx - a.dx);

    expect(right.length).toBeGreaterThan(0);
    expect(left.length).toBeGreaterThan(0);
    // pushed back, so the projection makes them narrower than the front card
    expect(right[0]!.width).toBeLessThan(front.width);
    expect(left[0]!.width).toBeLessThan(front.width);
    // and symmetric: one step either way is the same size, the same distance out
    expect(Math.abs(right[0]!.dx + left[0]!.dx)).toBeLessThan(1);
    expect(Math.abs(right[0]!.width - left[0]!.width)).toBeLessThan(1);
  });

  it('recedes further with every step out from the front', async () => {
    const { root } = mountDeck(8, { config: { deck: { limit: 3 } } });
    await settle();
    const right = cards(root)
      .filter((c) => c.dx > 1)
      .sort((a, b) => a.dx - b.dx);
    expect(right.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < 3; i++) {
      expect(right[i]!.dx).toBeGreaterThan(right[i - 1]!.dx);
      expect(right[i]!.width).toBeLessThan(right[i - 1]!.width);
    }
  });

  it('pins the stack at the limit, so a long list piles up instead of marching off', async () => {
    const { root } = mountDeck(12, { config: { deck: { limit: 2 } } });
    await settle();
    const positions = cards(root).map((c) => Math.round(c.dx));
    // two steps either side plus the centre — everything deeper shares those slots
    expect(new Set(positions).size).toBeLessThanOrEqual(5);
    // and nothing has left the window's own width behind
    for (const p of positions) expect(Math.abs(p)).toBeLessThan(600);
  });

  it('paints the front card above its neighbours once settled', async () => {
    const { root } = mountDeck(6);
    await settle();
    const all = cards(root);
    const front = all.find((c) => c.active)!;
    for (const other of all.filter((c) => !c.active)) {
      expect(front.z).toBeGreaterThan(other.z);
    }
  });

  it('sends the arriving card under the stack for the length of the move', async () => {
    // The whole point of the effect: painted in front from the start, it would cut straight
    // through every card it passes on the way to the centre.
    const { root, host } = mountDeck(6, { speed: 300 });
    await settle();

    host().engine.slideNext();
    await settle();
    expect(host().state.value.animating).toBe(true);

    const mid = cards(root);
    const arriving = mid.find((c) => c.active)!;
    for (const other of mid.filter((c) => !c.active)) {
      expect(arriving.z).toBeLessThan(other.z);
    }

    // …and it takes the top of the stack the moment it lands
    host().engine.onTransitionEnd();
    await settle();
    const done = cards(root);
    const front = done.find((c) => c.active)!;
    for (const other of done.filter((c) => !c.active)) {
      expect(front.z).toBeGreaterThan(other.z);
    }
  });

  it('fans along the cross axis when the slider is vertical', async () => {
    const { root } = mountDeck(6, { direction: 'vertical' });
    await settle();
    const cr = root.getBoundingClientRect();
    const dys = (Array.from(root.querySelectorAll('.v-surfer-slide')) as HTMLElement[]).map((s) => {
      const r = s.getBoundingClientRect();
      return r.top + r.height / 2 - (cr.top + cr.height / 2);
    });
    expect(dys.some((d) => d > 1)).toBe(true);
    expect(dys.some((d) => d < -1)).toBe(true);
  });
});
