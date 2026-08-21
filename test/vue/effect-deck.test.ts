import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import KitEffectDeck, { EffectDeckModule } from '../../src/vue/effects/deck';

type DeckConfig = {
  spread?: number | string;
  depth?: number;
  limit?: number | 'auto';
  scale?: number;
  opacity?: number;
  shuffle?: boolean;
  slideShadows?: boolean;
};

// oxlint-disable-next-line typescript/no-explicit-any -- host is the untyped module host in tests
function mountDeck(deck?: DeckConfig, extra: Record<string, unknown> = {}, count = 6) {
  // oxlint-disable-next-line typescript/no-explicit-any -- captured host ref
  let host: any = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      modules: [EffectDeckModule],
      config: deck !== undefined ? { deck } : {},
      // oxlint-disable-next-line typescript/no-explicit-any -- onReady payload
      onReady: (h2: any) => (host = h2),
      ...extra,
    },
    slots: {
      default: () => [
        ...Array.from({ length: count }, (_, i) => h(Item, { data: i, key: i })),
        h(KitEffectDeck),
      ],
    },
  });
  return { wrapper, host: () => host };
}

const slides = (wrapper: ReturnType<typeof mountDeck>['wrapper']) =>
  wrapper.findAll('.v-surfer-slide').map((s) => s.element as HTMLElement);

describe('deck effect (module + component)', () => {
  it('adds v-surfer-deck and v-surfer-3d classes to the container', async () => {
    const { wrapper } = mountDeck();
    await flushPromises();
    const container = wrapper.element as HTMLElement;
    expect(container.classList.contains('v-surfer-deck')).toBe(true);
    expect(container.classList.contains('v-surfer-3d')).toBe(true);
    wrapper.unmount();
  });

  it('uses virtualTranslate — the cards carry the transform, not the wrapper', async () => {
    const { wrapper } = mountDeck();
    await flushPromises();
    const wrapperEl = wrapper.element.querySelector('.v-surfer-wrapper') as HTMLElement;
    const t = wrapperEl.style.transform;
    expect(t === '' || t === 'translate3d(0px, 0px, 0px)' || t === 'none').toBe(true);
    wrapper.unmount();
  });

  it('forces centeredSlides so the active slide is the front card', async () => {
    const { wrapper, host } = mountDeck();
    await flushPromises();
    expect(host().state.value.layout.centeredSlides).toBe(true);
    wrapper.unmount();
  });

  it('asks the loop for enough extra slides to fill the stack', async () => {
    const { wrapper, host } = mountDeck({ limit: 4 });
    await flushPromises();
    expect(host().paramOverrides.value.loopAdditionalSlides).toBe(4);
    wrapper.unmount();

    const shallow = mountDeck({ limit: 1 });
    await flushPromises();
    // never fewer than two, or a loop rotation lands inside the visible stack
    expect(shallow.host().paramOverrides.value.loopAdditionalSlides).toBe(2);
    shallow.wrapper.unmount();
  });

  it('fans every card out from the centre, without rotating any of them', async () => {
    const { wrapper } = mountDeck();
    await flushPromises();
    for (const el of slides(wrapper)) {
      expect(el.style.transform).toMatch(/translate3d\(calc\(/);
      expect(el.style.transform).not.toMatch(/rotate/);
    }
    wrapper.unmount();
  });

  it('honours spread and depth', async () => {
    const { wrapper } = mountDeck({ spread: 30, depth: 80 });
    await flushPromises();
    const all = slides(wrapper).map((el) => el.style.transform);
    expect(all.some((t) => t.includes('(30px * 1)'))).toBe(true);
    expect(all.some((t) => t.includes('-80px'))).toBe(true);
    wrapper.unmount();
  });

  it('emits no scale unless one is asked for', async () => {
    const plain = mountDeck();
    await flushPromises();
    expect(slides(plain.wrapper)[0]!.style.transform).not.toContain('scale');
    plain.wrapper.unmount();

    const { wrapper } = mountDeck({ scale: 0.9 });
    await flushPromises();
    expect(slides(wrapper).some((el) => el.style.transform.includes('scale('))).toBe(true);
    wrapper.unmount();
  });

  it('injects one shadow per card by default, and none when turned off', async () => {
    const { wrapper } = mountDeck();
    await flushPromises();
    for (const el of slides(wrapper)) {
      expect(el.querySelectorAll('.v-surfer-slide-shadow-deck').length).toBe(1);
    }
    wrapper.unmount();

    const bare = mountDeck({ slideShadows: false });
    await flushPromises();
    expect(bare.wrapper.element.querySelectorAll('.v-surfer-slide-shadow-deck').length).toBe(0);
    bare.wrapper.unmount();
  });

  describe('the shuffle', () => {
    const zOf = (el: HTMLElement) => Number(el.style.zIndex);

    it('drops the arriving card behind the stack while the move is in flight', async () => {
      const { wrapper, host } = mountDeck(undefined, { loop: true, speed: 300 });
      await flushPromises();

      host().engine.slideNext();
      await flushPromises();
      expect(host().state.value.animating).toBe(true);

      const els = slides(wrapper);
      const active = els.find((el) => el.classList.contains('v-surfer-slide-active'))!;
      const others = els.filter((el) => el !== active);
      // it is being promoted to the front, so for the length of the trip it goes under
      // everything it has to pass
      for (const other of others) expect(zOf(active)).toBeLessThan(zOf(other));
      wrapper.unmount();
    });

    it('hands it the top of the stack the moment the move settles', async () => {
      const { wrapper, host } = mountDeck(undefined, { loop: true, speed: 300 });
      await flushPromises();

      host().engine.slideNext();
      await flushPromises();
      host().engine.onTransitionEnd();
      await flushPromises();

      const els = slides(wrapper);
      const active = els.find((el) => el.classList.contains('v-surfer-slide-active'))!;
      const others = els.filter((el) => el !== active);
      for (const other of others) expect(zOf(active)).toBeGreaterThan(zOf(other));
      wrapper.unmount();
    });

    it('leaves the paint order alone when the shuffle is off', async () => {
      const { wrapper, host } = mountDeck({ shuffle: false }, { loop: true, speed: 300 });
      await flushPromises();

      host().engine.slideNext();
      await flushPromises();

      const els = slides(wrapper);
      const active = els.find((el) => el.classList.contains('v-surfer-slide-active'))!;
      const others = els.filter((el) => el !== active);
      for (const other of others) expect(zOf(active)).toBeGreaterThan(zOf(other));
      wrapper.unmount();
    });
  });
});
