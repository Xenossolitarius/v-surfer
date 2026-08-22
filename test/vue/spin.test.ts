/**
 * The spin module: a slot wheel that turns several times and lands on a chosen symbol.
 *
 * A single engine move cannot express this — `slideTo` resolves against the snap grid, so a
 * beyond-count index clamps, and under loop the translate spans one strip while the order
 * rotates underneath. So the module drives frames itself and rotates the strip with
 * `engine.loopWrap()` as it passes, the way a finger spinning a looped wheel does.
 *
 * What it must guarantee is the landing: a slot machine that stops one symbol off is broken.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import KitSpin, { SpinModule } from '../../src/vue/modules/spin';
import type { ModuleHost } from '../../src/vue/module-host';
import type { SpinApi } from '../../src/vue/modules/spin';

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

/** Advance the clock by `by` ms and run whatever frames were pending. Relative, so a
 *  second spin in the same test starts from where the first one left the clock. */
const advance = async (by: number) => {
  now += by;
  const pending = frames;
  frames = [];
  for (const f of pending) f(now);
  await flushPromises();
};

/** Run a whole flight in `steps` frames, plus the landing one. */
const flight = async (duration: number, steps = 12) => {
  for (let i = 0; i < steps; i++) await advance(duration / steps);
  await advance(2);
};

const COUNT = 12;

function mountSpin(props: Record<string, unknown> = {}, surfer: Record<string, unknown> = {}) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      slidesPerView: 4,
      spaceBetween: 0,
      loop: true,
      speed: 300,
      // oxlint-disable-next-line typescript/no-explicit-any -- module list is untyped in tests
      modules: [SpinModule] as any,
      onReady: (h2: ModuleHost) => (host = h2),
      ...surfer,
    },
    slots: {
      default: () => [
        ...Array.from({ length: COUNT }, (_, i) => h(Item, { data: i, key: i })),
        h(KitSpin, props),
      ],
    },
  });
  const api = () => {
    if (!host) throw new Error('host not ready');
    return host.modules.spin as SpinApi;
  };
  return {
    wrapper,
    host: () => {
      if (!host) throw new Error('host not ready');
      return host;
    },
    api,
  };
}

describe('spin', () => {
  it('lands exactly on the symbol it was told to', async () => {
    const { wrapper, host, api } = mountSpin();
    await flushPromises();
    expect(host().state.value.realIndex).toBe(0);

    const landed = api().spin({ to: 5, turns: 2, duration: 1200 });
    await flight(1200);

    expect(await landed).toBe(5);
    expect(host().state.value.realIndex).toBe(5);
    expect(api().spinning).toBe(false);
    wrapper.unmount();
  });

  it('turns the whole way round more than once on the way', async () => {
    const { wrapper, host, api } = mountSpin();
    await flushPromises();
    const seen: number[] = [];
    const off = host().engine.subscribe((s) => seen.push(s.realIndex));

    const landed = api().spin({ to: 3, turns: 2, duration: 1200 });
    await flight(1200, 40);
    await landed;
    off();

    // the target symbol came past the window once per turn before it stopped there
    const passes = seen.filter((r, i) => r === 3 && seen[i - 1] !== 3).length;
    expect(passes).toBeGreaterThanOrEqual(3);
    // and it never stalled: plenty of distinct symbols were active during the flight
    expect(new Set(seen).size).toBe(COUNT);
    wrapper.unmount();
  });

  it('reports itself spinning for the flight, and settles on a snap', async () => {
    const { wrapper, host, api } = mountSpin();
    await flushPromises();
    const landed = api().spin({ to: 7, turns: 1, duration: 800 });
    await advance(100);
    expect(api().spinning).toBe(true);

    await flight(800);
    await landed;
    expect(api().spinning).toBe(false);
    expect(host().state.value.animating).toBe(false);
    // exactly on a snap, not between two symbols
    const s = host().state.value;
    const nearest = s.snapGrid.reduce((a, b) =>
      Math.abs(-b - s.translate) < Math.abs(-a - s.translate) ? b : a,
    );
    expect(Math.abs(-nearest - s.translate)).toBeLessThan(0.5);
    wrapper.unmount();
  });

  it('emits its own start and end, with the landing in the end payload', async () => {
    const { wrapper, host, api } = mountSpin();
    await flushPromises();
    const starts: unknown[] = [];
    const ends: unknown[] = [];
    host().on('spinStart', (p) => starts.push(p));
    host().on('spinEnd', (p) => ends.push(p));

    const landed = api().spin({ to: 9, turns: 1, duration: 600 });
    await flight(600);
    await landed;

    expect(starts.length).toBe(1);
    expect(ends).toEqual([{ at: 9 }]);
    wrapper.unmount();
  });

  it('stop() gives up where it is rather than jumping to the target', async () => {
    const { wrapper, host, api } = mountSpin();
    await flushPromises();
    const landed = api().spin({ to: 6, turns: 3, duration: 2000 });
    await advance(200);
    const mid = host().state.value.realIndex;
    api().stop();
    await flushPromises();

    expect(api().spinning).toBe(false);
    const at = await landed;
    expect(at).not.toBe(6); // it did not teleport to the target
    expect(Math.abs(at - mid)).toBeLessThanOrEqual(1);
    expect(host().state.value.animating).toBe(false);
    wrapper.unmount();
  });

  it('lets a finger take the wheel mid-spin', async () => {
    const { wrapper, api } = mountSpin();
    await flushPromises();
    const landed = api().spin({ to: 6, turns: 3, duration: 2000 });
    await advance(300);

    const slide = wrapper.findAll('.v-surfer-slide')[0]!.element;
    slide.dispatchEvent(
      new PointerEvent('pointerdown', { pointerId: 1, bubbles: true, clientX: 400, clientY: 100 }),
    );
    await flushPromises();
    expect(api().spinning).toBe(false);
    await landed;
    document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
    wrapper.unmount();
  });

  it('walks the other way for a prev spin', async () => {
    const { wrapper, host, api } = mountSpin();
    await flushPromises();
    host().engine.slideToLoop(6, { speed: 0 });
    await flushPromises();

    const landed = api().spin({ to: 2, turns: 1, duration: 800, direction: 'prev' });
    await flight(800);
    expect(await landed).toBe(2);
    expect(host().state.value.realIndex).toBe(2);
    wrapper.unmount();
  });

  it('takes its defaults from the component, overridable per call', async () => {
    const { wrapper, host, api } = mountSpin({ turns: 1, duration: 500 });
    await flushPromises();
    const starts: { turns: number; duration: number }[] = [];
    host().on('spinStart', (p) => starts.push(p as { turns: number; duration: number }));

    const first = api().spin({ to: 4 });
    await flight(500);
    await first;
    expect(starts[0]).toMatchObject({ turns: 1, duration: 500 });

    const second = api().spin({ to: 8, turns: 3, duration: 900 });
    await flight(900);
    await second;
    expect(starts[1]).toMatchObject({ turns: 3, duration: 900 });
    wrapper.unmount();
  });

  it('degrades to a plain move when the strip does not loop', async () => {
    const { wrapper, host, api } = mountSpin({}, { loop: false });
    await flushPromises();
    const landed = api().spin({ to: 5, turns: 3, duration: 600 });
    await flight(600);
    expect(await landed).toBe(5);
    expect(host().state.value.realIndex).toBe(5);
    wrapper.unmount();
  });
});
