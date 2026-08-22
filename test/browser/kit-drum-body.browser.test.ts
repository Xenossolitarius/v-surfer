/**
 * The drum's barrel, measured. `spaceBetween` pulls the faces apart and the page shows
 * through the gaps; the far side cannot fill them (a face at θ and its counterpart at
 * 180−θ project to the same x), so the effect paints the barrel: one panel per face,
 * each overhanging half the gap either side.
 *
 * Only a real browser projects those panels through the container's perspective, which is
 * what makes "do the panels actually meet on screen?" a question worth asking here.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import EffectDrum, { EffectDrumModule } from '../../src/vue/effects/drum';
import type { ModuleHost } from '../../src/vue/module-host';
import '../../src/vue/styles/core.css';
import '../../src/vue/styles/effect-drum.css';

const GAP = 40;

let app: App | undefined;
let el: HTMLElement | undefined;

const settle = async () => {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await nextTick();
};

function mountDrum(drum: Record<string, unknown> = {}) {
  el = document.createElement('div');
  el.style.cssText = 'width:600px;height:240px;background:#ff00ff';
  document.body.appendChild(el);

  let resolved: ModuleHost | null = null;
  app = createApp({
    render() {
      return h(
        Surfer,
        {
          modules: [EffectDrumModule],
          slidesPerView: 3,
          spaceBetween: GAP,
          loop: true,
          config: { drum },
          style: { width: '100%', height: '100%' },
          onReady: (h2: ModuleHost) => {
            resolved = h2;
          },
        },
        {
          default: () => [
            ...Array.from({ length: 10 }, (_, i) =>
              h(
                Item,
                { data: i, key: i },
                { default: () => h('div', { style: { width: '100%', height: '100%' } }, `${i}`) },
              ),
            ),
            h(EffectDrum),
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

afterEach(() => {
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

/** The active face and the one after it, with each one's barrel panel. */
function pair() {
  const active = el!.querySelector('.v-surfer-slide-active') as HTMLElement;
  const next = el!.querySelector('.v-surfer-slide-next') as HTMLElement;
  const panel = (slide: HTMLElement) =>
    slide.querySelector('.v-surfer-slide-shadow-drum-body') as HTMLElement | null;
  return {
    active: active.getBoundingClientRect(),
    next: next.getBoundingClientRect(),
    activePanel: panel(active)?.getBoundingClientRect(),
    nextPanel: panel(next)?.getBoundingClientRect(),
    panelEl: panel(active),
  };
}

describe('drum body (browser, real projection)', () => {
  it('closes the gap the faces leave between them', async () => {
    mountDrum();
    await settle();
    const p = pair();

    // the faces really are apart — that is the hole being filled
    expect(p.next.left - p.active.right).toBeGreaterThan(GAP / 2);

    // …and the two panels meet across it, so nothing behind the drum shows through
    expect(p.activePanel).toBeDefined();
    expect(p.nextPanel).toBeDefined();
    expect(p.activePanel!.right).toBeGreaterThanOrEqual(p.nextPanel!.left - 2);
    // each panel starts before its own face and ends after it
    expect(p.activePanel!.left).toBeLessThan(p.active.left);
    expect(p.activePanel!.right).toBeGreaterThan(p.active.right);
  });

  it('sits behind the face content rather than over it', async () => {
    mountDrum();
    await settle();
    const { panelEl } = pair();
    expect(getComputedStyle(panelEl!).zIndex).toBe('-1');
    // and it is opaque: a see-through barrel would be no barrel at all
    expect(getComputedStyle(panelEl!).backgroundColor).toBe('rgb(28, 28, 34)');
  });

  it('takes its colour from a CSS var', async () => {
    const style = document.createElement('style');
    style.textContent = '.v-surfer-drum { --v-surfer-drum-body-color: rgb(1, 2, 3); }';
    document.head.appendChild(style);
    try {
      mountDrum();
      await settle();
      expect(getComputedStyle(pair().panelEl!).backgroundColor).toBe('rgb(1, 2, 3)');
    } finally {
      style.remove();
    }
  });

  it('is hidden on the far side only when the drum hides its back', async () => {
    mountDrum({ hideBackFace: true });
    await settle();
    expect(getComputedStyle(pair().panelEl!).backfaceVisibility).toBe('hidden');

    app?.unmount();
    el?.remove();
    mountDrum({ hideBackFace: false });
    await settle();
    expect(getComputedStyle(pair().panelEl!).backfaceVisibility).toBe('visible');
  });
});
