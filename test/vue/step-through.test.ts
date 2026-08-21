import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import KitStepThrough, { StepThroughModule } from '../../src/vue/modules/step-through';

// oxlint-disable-next-line typescript/no-explicit-any -- host is the untyped module host in tests
function mountWalker(props: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  // oxlint-disable-next-line typescript/no-explicit-any -- captured host ref
  let host: any = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      modules: [StepThroughModule],
      speed: 300,
      // oxlint-disable-next-line typescript/no-explicit-any -- onReady payload
      onReady: (h2: any) => (host = h2),
      ...extra,
    },
    slots: {
      default: () => [
        ...Array.from({ length: 6 }, (_, i) => h(Item, { data: i, key: i })),
        h(KitStepThrough, props),
      ],
    },
  });
  return { wrapper, host: () => host };
}

/** Run a walk to completion, settling each hop the way a real transition end would. */
const settleAll = async (host: () => any, max = 10) => {
  for (let i = 0; i < max; i++) {
    await flushPromises();
    if (!host().state.value.animating) break;
    host().engine.onTransitionEnd();
  }
  await flushPromises();
};

describe('step-through', () => {
  it('walks a multi-slide jump one slide at a time', async () => {
    const { wrapper, host } = mountWalker();
    await flushPromises();

    const seen: number[] = [];
    const stop = host().on('slideChange', () => seen.push(host().state.value.activeIndex));

    host().engine.slideTo(3);
    await settleAll(host);

    expect(host().state.value.activeIndex).toBe(3);
    // the point of the module: it stopped at 1 and 2 on the way rather than jumping
    expect(seen).toEqual([1, 2, 3]);
    stop();
    wrapper.unmount();
  });

  it('leaves a single hop alone', async () => {
    const { wrapper, host } = mountWalker();
    await flushPromises();
    const api = host().modules.stepThrough;

    host().engine.slideTo(1);
    await flushPromises();
    // nothing to walk, so no walk was started
    expect(api.walking).toBe(false);
    expect(host().state.value.activeIndex).toBe(1);
    wrapper.unmount();
  });

  it('passes a speed-0 jump straight through, so a reset never crawls', async () => {
    const { wrapper, host } = mountWalker();
    await flushPromises();

    host().engine.slideTo(4, { speed: 0 });
    await flushPromises();
    expect(host().state.value.activeIndex).toBe(4);
    expect(host().modules.stepThrough.walking).toBe(false);
    wrapper.unmount();
  });

  it('reports the walk through its api and events', async () => {
    const { wrapper, host } = mountWalker();
    await flushPromises();
    const api = host().modules.stepThrough;

    const starts: number[] = [];
    let ended = 0;
    const offStart = host().on('walkStart', (n: number) => starts.push(n));
    const offEnd = host().on('walkEnd', () => (ended += 1));

    host().engine.slideTo(3);
    await flushPromises();
    expect(starts).toEqual([3]);
    expect(api.walking).toBe(true);

    await settleAll(host);
    expect(api.walking).toBe(false);
    expect(ended).toBe(1);

    offStart();
    offEnd();
    wrapper.unmount();
  });

  it('goes straight there when the walk would exceed maxSteps', async () => {
    const { wrapper, host } = mountWalker({ maxSteps: 2 });
    await flushPromises();

    host().engine.slideTo(5);
    await flushPromises();
    expect(host().modules.stepThrough.walking).toBe(false);
    expect(host().state.value.activeIndex).toBe(5);
    wrapper.unmount();
  });

  it('does nothing at all while disabled', async () => {
    const { wrapper, host } = mountWalker({ enabled: false });
    await flushPromises();

    host().engine.slideTo(3);
    await flushPromises();
    expect(host().state.value.activeIndex).toBe(3);
    expect(host().modules.stepThrough.walking).toBe(false);
    wrapper.unmount();
  });

  it('can be abandoned mid-walk, staying where it got to', async () => {
    const { wrapper, host } = mountWalker();
    await flushPromises();
    const api = host().modules.stepThrough;

    host().engine.slideTo(4);
    await flushPromises();
    host().engine.onTransitionEnd();
    await flushPromises();

    api.stop();
    const stopped = host().state.value.activeIndex;
    await settleAll(host);
    expect(api.walking).toBe(false);
    expect(host().state.value.activeIndex).toBe(stopped);
    expect(stopped).toBeLessThan(4);
    wrapper.unmount();
  });

  it('gives the engine its own methods back on unmount', async () => {
    const { wrapper, host } = mountWalker();
    await flushPromises();
    const patched = host().engine.slideTo;

    wrapper.unmount();
    expect(host().engine.slideTo).not.toBe(patched);
  });
});
