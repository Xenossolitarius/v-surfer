/**
 * `easing` reaches the DOM the same way `speed` does: the engine reports a timing
 * function beside its duration, and whoever writes the duration writes this too — the
 * wrapper for a plain strip, every slide for a `virtualTranslate` effect.
 */
import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h, ref, defineComponent } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import KitEffectFade, { EffectFadeModule } from '../../src/vue/effects/fade';
import type { ModuleHost } from '../../src/vue/module-host';

const BEZIER = 'cubic-bezier(0.05, 0.9, 0.1, 1)';

function mountSurfer(props: Record<string, unknown> = {}, withFade = false) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      speed: 300,
      // oxlint-disable-next-line typescript/no-explicit-any -- module list is untyped in tests
      ...(withFade ? { modules: [EffectFadeModule] as any } : {}),
      onReady: (h2: ModuleHost) => (host = h2),
      ...props,
    },
    slots: {
      default: () => [
        ...Array.from({ length: 5 }, (_, i) => h(Item, { data: i, key: i })),
        ...(withFade ? [h(KitEffectFade)] : []),
      ],
    },
  });
  return { wrapper, getHost: () => host! };
}

const wrapperEl = (w: ReturnType<typeof mountSurfer>['wrapper']): HTMLElement =>
  w.find('.v-surfer-wrapper').element as HTMLElement;

describe('easing', () => {
  it('writes nothing when unset, so the stylesheet decides', async () => {
    const { wrapper, getHost } = mountSurfer();
    await flushPromises();
    getHost().next();
    await flushPromises();
    expect(wrapperEl(wrapper).style.transitionDuration).toBe('300ms');
    expect(wrapperEl(wrapper).style.transitionTimingFunction).toBe('');
    wrapper.unmount();
  });

  it('puts the prop on the wrapper, beside the duration', async () => {
    const { wrapper, getHost } = mountSurfer({ easing: BEZIER });
    await flushPromises();
    getHost().next();
    await flushPromises();
    expect(wrapperEl(wrapper).style.transitionTimingFunction).toBe(BEZIER);
    wrapper.unmount();
  });

  it('puts it on every slide under a virtualTranslate effect', async () => {
    const { wrapper, getHost } = mountSurfer({ easing: BEZIER }, true);
    await flushPromises();
    getHost().next();
    await flushPromises();
    const slides = wrapper.findAll('.v-surfer-slide');
    expect(slides.length).toBeGreaterThan(1);
    for (const slide of slides) {
      const el = slide.element as HTMLElement;
      expect(el.style.transitionDuration).toBe('300ms');
      expect(el.style.transitionTimingFunction).toBe(BEZIER);
    }
    wrapper.unmount();
  });

  it('takes a per-call easing through the host, for that move only', async () => {
    const { wrapper, getHost } = mountSurfer({ easing: BEZIER });
    await flushPromises();

    getHost().goTo(2, { easing: 'linear' });
    await flushPromises();
    expect(wrapperEl(wrapper).style.transitionTimingFunction).toBe('linear');

    getHost().engine.onTransitionEnd();
    getHost().goTo(3);
    await flushPromises();
    expect(wrapperEl(wrapper).style.transitionTimingFunction).toBe(BEZIER);
    wrapper.unmount();
  });

  it('drops back off the slides when the effect is torn down', async () => {
    // The effect writes it imperatively, so nothing but the effect's own teardown
    // clears it — same story as the transform and the duration beside it.
    const showEffect = ref(true);
    let host: ModuleHost | null = null;
    const App = defineComponent({
      setup() {
        return () =>
          h(
            Surfer,
            {
              slidesPerView: 1,
              speed: 300,
              easing: BEZIER,
              // oxlint-disable-next-line typescript/no-explicit-any -- module list is untyped in tests
              modules: [EffectFadeModule] as any,
              onReady: (h2: ModuleHost) => (host = h2),
            },
            {
              default: () => [
                ...Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })),
                showEffect.value ? h(KitEffectFade) : null,
              ],
            },
          );
      },
    });

    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    host!.next();
    await flushPromises();
    const el = wrapper.element.querySelector('.v-surfer-slide') as HTMLElement;
    expect(el.style.transitionTimingFunction).toBe(BEZIER);

    showEffect.value = false;
    await flushPromises();
    expect(el.style.transitionTimingFunction).toBe('');
    wrapper.unmount();
  });
});
