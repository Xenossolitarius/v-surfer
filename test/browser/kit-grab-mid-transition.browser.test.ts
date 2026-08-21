import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { mountKitSurfer, type MountedKit } from '../../test/setup/browser-harness';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import type { ModuleHost } from '../../src/vue/module-host';
import EffectFade, { EffectFadeModule } from '../../src/vue/effects/fade';
import EffectDrum, { EffectDrumModule } from '../../src/vue/effects/drum';
import EffectDeck, { EffectDeckModule } from '../../src/vue/effects/deck';
import '../../src/vue/styles/index.css';

let kitMounted: MountedKit | undefined;

afterEach(() => {
  kitMounted?.destroy();
  kitMounted = undefined;
});

async function settle() {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await new Promise((r) => requestAnimationFrame(() => r(null)));
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fire(type: string, x: number, target: EventTarget) {
  target.dispatchEvent(
    new PointerEvent(type, {
      pointerId: 1,
      clientX: x,
      clientY: 100,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function liveX(wrapper: HTMLElement): number {
  return new DOMMatrixReadOnly(getComputedStyle(wrapper).transform).m41;
}

/**
 * Grabbing the surfer while a slide transition is animating must catch the strip at
 * its LIVE (interpolated) position — not at the engine's stored target translate.
 * Grab-to-stop is an intentional divergence from frozen (which halts only on the
 * first move): pointerdown itself stops the transition, dragging continues from the
 * caught position, and a release without a real move settles to the closest snap.
 */
describe('grab mid-transition (browser, real CSS transitions)', () => {
  it('dragging during a slow transition continues from the live position (no jump)', async () => {
    kitMounted = mountKitSurfer(
      5,
      { slidesPerView: 1, spaceBetween: 0, speed: 3000 },
      600,
      160,
      600,
    );
    await settle();
    const { host, el } = kitMounted;
    const container = el.querySelector('.v-surfer') as HTMLElement;
    const wrapper = host.wrapperEl.value as HTMLElement;

    host.engine.slideNext(); // animate 0 → -600 over 3000ms
    await wait(400); // mid-flight

    const before = liveX(wrapper);
    expect(before).toBeLessThan(-5); // sanity: transition really started
    expect(before).toBeGreaterThan(-450); // sanity: nowhere near the -600 target yet

    // frozen getSwiperTranslate parity: host.getTranslate() reads the LIVE position
    // mid-transition (state.translate already holds the -600 target)
    expect(Math.abs(host.getTranslate() - before)).toBeLessThan(10);
    expect(host.state.value.translate).toBe(-600);

    // frozen onTouchMove parity: the interrupt dispatches a synthetic transitionend
    let syntheticEnds = 0;
    wrapper.addEventListener('transitionend', (e) => {
      if ((e as CustomEvent).detail?.bySurferTouchStart) syntheticEnds += 1;
    });

    // default threshold is 5: move1 = first move (hold), move2 arms + re-anchors
    // at x=280, move3 follows the finger 1:1 (-30px from the anchor).
    fire('pointerdown', 300, container);
    fire('pointermove', 295, document);
    fire('pointermove', 280, document);
    fire('pointermove', 250, document);
    await settle();

    const after = liveX(wrapper);
    // continuity: live position + post-anchor finger travel (small drift allowance
    // for the milliseconds the transition kept running before the first committed move)
    expect(Math.abs(after - (before - 30))).toBeLessThan(40);
    // the interrupted transition is finished, not stranded
    expect(host.state.value.animating).toBe(false);
    expect(syntheticEnds).toBe(1);

    fire('pointerup', 250, document);
    await settle();
  });

  it('rtl: dragging during a slow transition continues from the live position', async () => {
    kitMounted = mountKitSurfer(
      5,
      { slidesPerView: 1, spaceBetween: 0, speed: 3000, rtl: true },
      600,
      160,
      600,
    );
    await settle();
    const { host, el } = kitMounted;
    const container = el.querySelector('.v-surfer') as HTMLElement;
    const wrapper = host.wrapperEl.value as HTMLElement;

    host.engine.slideNext(); // rtl: animate 0 → +600 over 3000ms
    await wait(400);

    const before = liveX(wrapper);
    expect(before).toBeGreaterThan(5);
    expect(before).toBeLessThan(450);

    // rtl parity: getTranslate() un-mirrors the DOM value back to the canonical sign
    expect(Math.abs(host.getTranslate() - -before)).toBeLessThan(10);

    fire('pointerdown', 300, container);
    fire('pointermove', 305, document);
    fire('pointermove', 320, document); // arms threshold, re-anchors at 320
    fire('pointermove', 350, document); // +30px from the anchor
    await settle();

    const after = liveX(wrapper);
    expect(Math.abs(after - (before + 30))).toBeLessThan(40);
    expect(host.state.value.animating).toBe(false);

    fire('pointerup', 350, document);
    await settle();
  });

  it('grabbing (pointerdown alone) stops the transition; releasing snaps to the closest slide', async () => {
    kitMounted = mountKitSurfer(
      5,
      { slidesPerView: 1, spaceBetween: 0, speed: 3000 },
      600,
      160,
      600,
    );
    await settle();
    const { host, el } = kitMounted;
    const container = el.querySelector('.v-surfer') as HTMLElement;
    const wrapper = host.wrapperEl.value as HTMLElement;

    host.engine.slideNext();
    await wait(400); // ~15% of the way — well under the half-way snap threshold

    fire('pointerdown', 300, container);
    await settle();

    // the strip froze where it was caught…
    const caught = liveX(wrapper);
    expect(caught).toBeLessThan(-5);
    expect(caught).toBeGreaterThan(-450);
    expect(host.state.value.animating).toBe(false);
    await wait(120);
    // …and stays frozen while held (an uncancelled transition would move ~20px here)
    expect(Math.abs(liveX(wrapper) - caught)).toBeLessThan(3);

    // release without a move: settle to the closest snap — back to slide 0 (< half-way)
    fire('pointerup', 300, document);
    await settle();
    expect(host.state.value.activeIndex).toBe(0);
    expect(host.state.value.translate).toBeCloseTo(0, 0);
  });
});

/**
 * The same grab, under an effect that parks the wrapper.
 *
 * `virtualTranslate` effects leave the wrapper alone and move the slides themselves, so
 * the wrapper's computed transform is the identity matrix — a perfectly readable
 * measurement that says "the strip is at 0", which is not a measurement of anything.
 * Taking it for the live position rewinds the whole strip to the start on any pointerdown
 * that lands mid-transition: a plain click a moment after a swipe undoes the swipe.
 */
const VT_EFFECTS = [
  { name: 'fade', module: EffectFadeModule, component: EffectFade },
  { name: 'drum', module: EffectDrumModule, component: EffectDrum },
  { name: 'deck', module: EffectDeckModule, component: EffectDeck },
] as const;

let vtApp: App | undefined;
let vtEl: HTMLElement | undefined;

function mountVt(effect: (typeof VT_EFFECTS)[number]): () => ModuleHost {
  vtEl = document.createElement('div');
  vtEl.style.cssText = 'width:600px;height:240px';
  document.body.appendChild(vtEl);

  let resolved: ModuleHost | null = null;
  vtApp = createApp({
    render() {
      return h(
        Surfer,
        {
          modules: [effect.module],
          speed: 3000,
          initialSlide: 3,
          style: { width: '100%', height: '100%' },
          onReady: (h2: ModuleHost) => {
            resolved = h2;
          },
        },
        {
          default: () => [
            ...Array.from({ length: 6 }, (_, i) =>
              h(Item, { data: i, key: i }, { default: () => h('div', `Slide ${i + 1}`) }),
            ),
            h(effect.component),
          ],
        },
      );
    },
  });
  vtApp.mount(vtEl);
  return () => {
    if (!resolved) throw new Error('host not ready');
    return resolved;
  };
}

afterEach(() => {
  vtApp?.unmount();
  vtEl?.remove();
  vtApp = undefined;
  vtEl = undefined;
});

describe('grab mid-transition under a virtualTranslate effect', () => {
  for (const effect of VT_EFFECTS) {
    it(`${effect.name}: a click mid-transition leaves the move alone instead of rewinding it`, async () => {
      const host = mountVt(effect);
      await settle();
      const container = vtEl!.querySelector('.v-surfer') as HTMLElement;
      const wrapper = host().wrapperEl.value as HTMLElement;

      host().engine.slideNext(); // 3 → 4, over 3000ms
      await wait(400); // mid-flight
      const target = host().state.value.translate;
      // sanity: the wrapper is parked, so its transform says 0 while the strip is elsewhere
      expect(liveX(wrapper)).toBe(0);
      expect(Math.abs(target)).toBeGreaterThan(100);

      // a plain click: pointerdown, pointerup, no movement in between
      fire('pointerdown', 300, container);
      await settle();
      expect(host().state.value.translate).toBe(target);
      expect(host().state.value.animating).toBe(true);

      fire('pointerup', 300, document);
      await wait(3200);
      await settle();
      // the swipe still lands where it was going — the click did not undo it
      expect(host().state.value.activeIndex).toBe(4);
      expect(host().state.value.translate).toBe(target);
    });
  }
});
