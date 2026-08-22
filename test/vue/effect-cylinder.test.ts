import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import KitEffectCylinder, { EffectCylinderModule } from '../../src/vue/effects/cylinder';

type CylinderConfig = {
  radius?: number | 'auto';
  light?: number;
  shade?: number;
  specular?: number;
  gloss?: number;
  hideBackFace?: boolean;
};

// oxlint-disable-next-line typescript/no-explicit-any -- host is the untyped module host in tests
function mountCylinder(cylinder?: CylinderConfig, extra: Record<string, unknown> = {}, count = 8) {
  // oxlint-disable-next-line typescript/no-explicit-any -- captured host ref
  let host: any = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      modules: [EffectCylinderModule],
      config: cylinder !== undefined ? { cylinder } : {},
      // oxlint-disable-next-line typescript/no-explicit-any -- onReady payload
      onReady: (h2: any) => (host = h2),
      ...extra,
    },
    slots: {
      default: () => [
        ...Array.from({ length: count }, (_, i) => h(Item, { data: i, key: i })),
        h(KitEffectCylinder),
      ],
    },
  });
  return { wrapper, host: () => host };
}

const slides = (wrapper: ReturnType<typeof mountCylinder>['wrapper']) =>
  wrapper.findAll('.v-surfer-slide').map((s) => s.element as HTMLElement);

describe('cylinder effect', () => {
  it('claims its classes and parks the wrapper', async () => {
    const { wrapper, host } = mountCylinder();
    await flushPromises();
    const container = wrapper.element as HTMLElement;
    expect(container.classList.contains('v-surfer-cylinder')).toBe(true);
    expect(container.classList.contains('v-surfer-3d')).toBe(true);
    expect(container.classList.contains('v-surfer-cylinder-hide-back')).toBe(true);
    expect(host().virtualTranslate.value).toBe(true);
    wrapper.unmount();
  });

  it('drops the cull class when the far side is kept', async () => {
    const { wrapper } = mountCylinder({ hideBackFace: false });
    await flushPromises();
    expect((wrapper.element as HTMLElement).classList.contains('v-surfer-cylinder-hide-back')).toBe(
      false,
    );
    wrapper.unmount();
  });

  it('centres the strip, since the front of the barrel is the active slide', async () => {
    const { wrapper, host } = mountCylinder();
    await flushPromises();
    expect(host().state.value.layout.centeredSlides).toBe(true);
    wrapper.unmount();
  });

  it('rolls every face onto the barrel', async () => {
    const { wrapper } = mountCylinder();
    await flushPromises();
    for (const el of slides(wrapper)) {
      expect(el.style.transform).toMatch(/rotateY\(-?\d/);
      expect(el.style.transform).toMatch(/translateZ\(-?[\d.]+px\)/);
    }
    wrapper.unmount();
  });

  it('lights each face with two overlays', async () => {
    const { wrapper } = mountCylinder();
    await flushPromises();
    for (const el of slides(wrapper)) {
      expect(el.querySelectorAll('.v-surfer-slide-shadow-cylinder-shade').length).toBe(1);
      expect(el.querySelectorAll('.v-surfer-slide-shadow-cylinder-spec').length).toBe(1);
    }
    wrapper.unmount();
  });

  it('leaves the front face unshaded and darkens the ones turning away', async () => {
    const { wrapper } = mountCylinder();
    await flushPromises();
    const shade = (el: HTMLElement) =>
      Number(
        (el.querySelector('.v-surfer-slide-shadow-cylinder-shade') as HTMLElement).style.opacity,
      );
    const [front, second, third] = slides(wrapper);
    expect(shade(front)).toBe(0);
    expect(shade(second)).toBeGreaterThan(0);
    expect(shade(third)).toBeGreaterThan(shade(second));
    wrapper.unmount();
  });

  it('emits no overlays at all with the lighting turned off', async () => {
    const { wrapper } = mountCylinder({ shade: 0, specular: 0 });
    await flushPromises();
    expect(
      wrapper.element.querySelectorAll('[class*="v-surfer-slide-shadow-cylinder"]').length,
    ).toBe(0);
    wrapper.unmount();
  });

  it('hides the faces past the quarter turn', async () => {
    const { wrapper } = mountCylinder();
    await flushPromises();
    const opacities = slides(wrapper).map((el) => el.style.opacity);
    expect(opacities.filter((o) => o === '0').length).toBeGreaterThan(0);
    expect(opacities.filter((o) => o === '1').length).toBeGreaterThan(0);
    wrapper.unmount();
  });

  it('keeps them when the far side is kept', async () => {
    const { wrapper } = mountCylinder({ hideBackFace: false });
    await flushPromises();
    for (const el of slides(wrapper)) expect(el.style.opacity).toBe('1');
    wrapper.unmount();
  });

  it('clears its per-slide styles on teardown', async () => {
    const { wrapper } = mountCylinder();
    await flushPromises();
    const el = slides(wrapper)[0];
    expect(el.style.transform).not.toBe('');
    wrapper.unmount();
    expect(el.style.transform).toBe('');
    expect(el.querySelectorAll('[class*="v-surfer-slide-shadow"]').length).toBe(0);
  });
});
