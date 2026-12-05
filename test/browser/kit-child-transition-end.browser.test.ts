import { describe, it, expect, afterEach } from 'vitest';
import { nextTick } from 'vue';
import { mountKitSurfer, type MountedKit } from '../../test/setup/browser-harness';
import '../../src/vue/styles/core.css';

// transitionend bubbles. A slide's content finishing its own transition (a fade-in, a hover
// scale — even one on `transform`) must not end the strip's transition early: only the
// wrapper's own transform settles it (Swiper #8229).

let kit: MountedKit | undefined;

afterEach(() => {
  kit?.destroy();
  kit = undefined;
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('a child transitionend does not end the slide transition (browser)', () => {
  it('stays animating through the content transitions, settles once on the wrapper', async () => {
    kit = mountKitSurfer(4, { slidesPerView: 1, speed: 400 }, 600, 300, 600);
    await nextTick();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const { host } = kit;
    let ends = 0;
    host.on('transitionEnd', () => (ends += 1));

    const box = kit.el.querySelector<HTMLElement>('.slide-box')!;
    box.style.transition = 'opacity 30ms linear';
    let childEnds = 0;
    box.addEventListener('transitionend', () => (childEnds += 1));

    host.engine.slideNext();
    expect(host.state.value.animating).toBe(true);
    // A real content transition, and a descendant `transform` transition ending.
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    box.style.opacity = '0.5';
    box.dispatchEvent(
      new TransitionEvent('transitionend', { bubbles: true, propertyName: 'transform' }),
    );

    await wait(150);
    expect(childEnds).toBeGreaterThanOrEqual(2);
    expect(host.state.value.animating).toBe(true);
    expect(ends).toBe(0);

    await wait(450);
    expect(host.state.value.animating).toBe(false);
    expect(ends).toBe(1);
  });
});
