/**
 * Loop navigation under a `virtualTranslate` effect.
 *
 * These effects leave the wrapper where it is and move the slides themselves, so the
 * wrapper's transform never changes and its `transitionend` never fires. Nothing then
 * calls `engine.onTransitionEnd()`, `animating` stays true forever, and
 * `loopPreventsSliding` (engine.ts) reads that as "a loop transition is still in flight"
 * and blocks every later slideNext/slidePrev — one move and the slider is dead.
 *
 * Only a real browser runs CSS transitions and fires the events, so this lives here.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';
import EffectFade, { EffectFadeModule } from '../../src/vue/effects/fade';
import EffectFlip, { EffectFlipModule } from '../../src/vue/effects/flip';
import EffectCards, { EffectCardsModule } from '../../src/vue/effects/cards';
import EffectCreative, { EffectCreativeModule } from '../../src/vue/effects/creative';
import EffectDrum, { EffectDrumModule } from '../../src/vue/effects/drum';
import '../../src/vue/styles/index.css';

const SPEED = 60;

const EFFECTS = [
  { name: 'fade', module: EffectFadeModule, component: EffectFade },
  { name: 'flip', module: EffectFlipModule, component: EffectFlip },
  { name: 'cards', module: EffectCardsModule, component: EffectCards },
  { name: 'creative', module: EffectCreativeModule, component: EffectCreative },
  { name: 'drum', module: EffectDrumModule, component: EffectDrum },
] as const;

let app: App | undefined;
let el: HTMLElement | undefined;

function mountLooped(effect: (typeof EFFECTS)[number]): () => ModuleHost {
  el = document.createElement('div');
  el.style.cssText = 'width:320px;height:240px';
  document.body.appendChild(el);

  let resolved: ModuleHost | null = null;
  app = createApp({
    render() {
      return h(
        Surfer,
        {
          modules: [effect.module],
          loop: true,
          speed: SPEED,
          style: { width: '100%', height: '100%' },
          onReady: (h2: ModuleHost) => {
            resolved = h2;
          },
        },
        {
          default: () => [
            ...Array.from({ length: 8 }, (_, i) =>
              h(Item, { data: i, key: i }, { default: () => h('div', `Slide ${i + 1}`) }),
            ),
            h(effect.component),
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

/** Wait out a real CSS transition of `SPEED` ms, plus a frame for the event to land. */
const settle = async () => {
  await nextTick();
  await new Promise((r) => setTimeout(r, SPEED * 3));
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await nextTick();
};

afterEach(() => {
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

describe('loop navigation settles under virtualTranslate effects', () => {
  for (const effect of EFFECTS) {
    it(`${effect.name}: keeps advancing past the first move`, async () => {
      const host = mountLooped(effect);
      await settle();
      expect(host().state.value.realIndex).toBe(0);

      // realIndex, not activeIndex: a loop buffer rotates the rendered order and parks
      // activeIndex, so the logical slide is the only meaningful index here.
      // Real transitions (no speed override) — the whole point is that one has to end.
      host().engine.slideNext();
      await settle();
      expect(host().state.value.realIndex).toBe(1);

      host().engine.slideNext();
      await settle();
      expect(host().state.value.realIndex).toBe(2);

      host().engine.slidePrev();
      await settle();
      expect(host().state.value.realIndex).toBe(1);
    });

    it(`${effect.name}: clears \`animating\` once the slides stop moving`, async () => {
      const host = mountLooped(effect);
      await settle();

      host().engine.slideNext();
      await settle();

      // A stuck `animating` also suppresses clicks and stalls autoplay, so assert the
      // flag itself and not just the index it happens to block.
      expect(host().state.value.animating).toBe(false);
    });
  }
});
