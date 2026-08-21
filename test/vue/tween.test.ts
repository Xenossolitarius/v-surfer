/**
 * The tween module drives a programmatic move frame by frame instead of handing it to a
 * CSS transition, so the curve can be any function — a spring, a bounce, anything a
 * cubic-bezier cannot express.
 *
 * What it must not disturb is the engine's contract: the move's start events have already
 * fired when it takes over, `animating` stays true for the whole flight, and the end
 * events fire once, when the strip actually arrives.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import KitTween, { TweenModule } from '../../src/vue/modules/tween';
import type { ModuleHost } from '../../src/vue/module-host';

/** Hand-cranked frames: nothing runs until the test says so. */
let frames: ((t: number) => void)[] = [];
let now = 0;

beforeEach(() => {
  frames = [];
  now = 1000;
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Advance to `at` ms past the tween's start and run the pending frame. */
const frame = async (at: number) => {
  now = 1000 + at;
  const pending = frames;
  frames = [];
  for (const f of pending) f(now);
  await flushPromises();
};

function mountTween(props: Record<string, unknown> = {}) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      speed: 300,
      // oxlint-disable-next-line typescript/no-explicit-any -- module list is untyped in tests
      modules: [TweenModule] as any,
      onReady: (h2: ModuleHost) => (host = h2),
    },
    slots: {
      default: () => [
        ...Array.from({ length: 5 }, (_, i) => h(Item, { data: i, key: i })),
        h(KitTween, props),
      ],
    },
  });
  return { wrapper, getHost: () => host! };
}

/** A sized container, so translates are real numbers rather than zero. */
const sized = (host: ModuleHost) => host.engine.setGeometry({ containerSize: 600 });

describe('tween', () => {
  it('claims the transition while mounted, so CSS stops driving', async () => {
    const { wrapper, getHost } = mountTween();
    await flushPromises();
    expect(getHost().transitionOwner.value).toBe('tween');

    sized(getHost());
    await flushPromises();
    getHost().next();
    await flushPromises();
    // The move is in flight and the DOM carries no duration: CSS would otherwise
    // interpolate between the frames this module is about to write.
    expect(getHost().state.value.animating).toBe(true);
    const el = wrapper.find('.v-surfer-wrapper').element as HTMLElement;
    expect(el.style.transitionDuration).toBe('0ms');
    wrapper.unmount();
  });

  it('walks the strip along the curve and lands exactly on the slide', async () => {
    const { wrapper, getHost } = mountTween({ ease: (t: number) => t });
    await flushPromises();
    sized(getHost());
    await flushPromises();

    const from = getHost().state.value.translate;
    getHost().next();
    await flushPromises();
    const to = -600;

    // Taken over: the strip is back at the start with the move still in flight. The
    // engine's index tracks the strip on the way, exactly as it does during a drag.
    await frame(0);
    expect(getHost().state.value.translate).toBe(from);
    expect(getHost().state.value.animating).toBe(true);

    await frame(150); // linear, halfway
    expect(getHost().state.value.translate).toBeCloseTo((from + to) / 2, 0);
    expect(getHost().state.value.animating).toBe(true);

    await frame(300);
    expect(getHost().state.value.translate).toBe(to);
    expect(getHost().state.value.activeIndex).toBe(1);
    expect(getHost().state.value.animating).toBe(false);
    wrapper.unmount();
  });

  it('fires the transition-end family once, when it arrives', async () => {
    const { wrapper, getHost } = mountTween({ ease: (t: number) => t });
    await flushPromises();
    sized(getHost());
    await flushPromises();

    const seen: string[] = [];
    const off = getHost().on('transitionEnd', () => seen.push('end'));
    getHost().next();
    await flushPromises();
    await frame(0);
    await frame(150);
    expect(seen).toEqual([]); // still travelling
    await frame(300);
    expect(seen).toEqual(['end']);
    off();
    wrapper.unmount();
  });

  it('hands a drag the strip where it had got to', async () => {
    const { wrapper, getHost } = mountTween({ ease: (t: number) => t });
    await flushPromises();
    sized(getHost());
    await flushPromises();

    getHost().next();
    await flushPromises();
    await frame(0);
    await frame(150);
    const caught = getHost().state.value.translate;

    getHost().engine.pointerStart({ x: 300, y: 10, time: 0 });
    await flushPromises();
    // the tween let go: no further frame moves the strip, and the transition is closed
    await frame(299);
    expect(getHost().state.value.translate).toBe(caught);
    expect(getHost().state.value.animating).toBe(false);
    wrapper.unmount();
  });

  it('leaves the move to CSS while disabled', async () => {
    const { wrapper, getHost } = mountTween({ enabled: false });
    await flushPromises();
    expect(getHost().transitionOwner.value).toBe(null);
    sized(getHost());
    await flushPromises();

    getHost().next();
    await flushPromises();
    const el = wrapper.find('.v-surfer-wrapper').element as HTMLElement;
    expect(el.style.transitionDuration).toBe('300ms');
    expect(getHost().state.value.translate).toBe(-600);
    wrapper.unmount();
  });

  it('gives the transition back on unmount, mid-flight and all', async () => {
    const { wrapper, getHost } = mountTween({ ease: (t: number) => t });
    await flushPromises();
    sized(getHost());
    await flushPromises();

    getHost().next();
    await flushPromises();
    await frame(0);
    await frame(150);

    const host = getHost();
    wrapper.unmount();
    await flushPromises();
    expect(host.transitionOwner.value).toBe(null);
    // nothing is left animating, so loopPreventsSliding cannot strand the slider
    // (read the engine, not the snapshot ref — the host's scope is gone with the surfer)
    expect(host.engine.state.animating).toBe(false);
  });

  it('reports the tween through its api', async () => {
    const { wrapper, getHost } = mountTween({ ease: (t: number) => t });
    await flushPromises();
    sized(getHost());
    await flushPromises();
    const api = getHost().modules.tween;

    expect(api.tweening).toBe(false);
    getHost().next();
    await flushPromises();
    await frame(0);
    expect(api.tweening).toBe(true);
    await frame(300);
    expect(api.tweening).toBe(false);
    wrapper.unmount();
  });
});
