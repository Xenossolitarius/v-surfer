import { describe, it, expect, afterEach } from 'vitest';
import { nextTick } from 'vue';
import { mountKitSurfer, type MountedKit } from '../../test/setup/browser-harness';
import '../../src/vue/styles/core.css';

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
