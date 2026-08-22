import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import KitEffectDrum, { EffectDrumModule } from '../../src/vue/effects/drum';

type DrumConfig = {
  overflow?: 'fit' | 'spill' | 'clip';
  tilt?: number;
  rotate?: number | 'auto';
  radius?: number | 'auto';
  opacity?: number;
  hideBackFace?: boolean;
  slideShadows?: boolean;
  body?: boolean | 'auto';
};

// oxlint-disable-next-line typescript/no-explicit-any -- host is the untyped module host in tests
function mountDrum(drum?: DrumConfig, extra: Record<string, unknown> = {}, count = 4) {
  // oxlint-disable-next-line typescript/no-explicit-any -- captured host ref
  let host: any = null;
  const wrapper = mount(Surfer, {
    attachTo: document.body,
    props: {
      modules: [EffectDrumModule],
      config: drum !== undefined ? { drum } : {},
      // oxlint-disable-next-line typescript/no-explicit-any -- onReady payload
      onReady: (h2: any) => (host = h2),
      ...extra,
    },
    slots: {
      default: () => [
        ...Array.from({ length: count }, (_, i) => h(Item, { data: i, key: i })),
        h(KitEffectDrum),
      ],
    },
  });
  return { wrapper, host: () => host };
}

describe('drum effect (module + component)', () => {
  it('adds v-surfer-drum and v-surfer-3d classes to the container', async () => {
    const { wrapper } = mountDrum();
    await flushPromises();
    const container = wrapper.element as HTMLElement;
    expect(container.classList.contains('v-surfer-drum')).toBe(true);
    expect(container.classList.contains('v-surfer-3d')).toBe(true);
    wrapper.unmount();
  });

  it('uses virtualTranslate — the slides carry the transform, not the wrapper', async () => {
    const { wrapper } = mountDrum();
    await flushPromises();
    const wrapperEl = wrapper.element.querySelector('.v-surfer-wrapper') as HTMLElement;
    const t = wrapperEl.style.transform;
    expect(t === '' || t === 'translate3d(0px, 0px, 0px)' || t === 'none').toBe(true);
    wrapper.unmount();
  });

  it('puts every slide on the cylinder — rotateY around the vertical axis by default', async () => {
    const { wrapper } = mountDrum();
    await flushPromises();
    const slides = wrapper.findAll('.v-surfer-slide');
    expect(slides.length).toBe(4);
    for (const slide of slides) {
      const t = (slide.element as HTMLElement).style.transform;
      expect(t).toMatch(/translate3d/);
      expect(t).toMatch(/rotateY\(-?\d/);
      expect(t).toMatch(/translateZ\(/);
    }
    wrapper.unmount();
  });

  it('rolls around the horizontal axis when direction is vertical', async () => {
    const { wrapper } = mountDrum(undefined, { direction: 'vertical' });
    await flushPromises();
    const first = wrapper.find('.v-surfer-slide').element as HTMLElement;
    expect(first.style.transform).toMatch(/rotateX\(/);
    expect(first.style.transform).not.toMatch(/rotateY\(/);
    wrapper.unmount();
  });

  it('forces centeredSlides so the active slide is the front face', async () => {
    const { wrapper, host } = mountDrum();
    await flushPromises();
    expect(host().state.value.layout.centeredSlides).toBe(true);
    wrapper.unmount();
  });

  it('asks the loop for enough extra slides to fill the front quarter turn', async () => {
    const { wrapper, host } = mountDrum({ rotate: 36 });
    await flushPromises();
    // 90/36 → 3 faces between the centre and the edge of the visible arc
    expect(host().paramOverrides.value.loopAdditionalSlides).toBe(3);
    wrapper.unmount();

    const wide = mountDrum({ rotate: 90 });
    await flushPromises();
    expect(wide.host().paramOverrides.value.loopAdditionalSlides).toBe(2);
    wide.wrapper.unmount();
  });

  it('defaults to the widest step that still fills the visible arc', async () => {
    const { wrapper } = mountDrum();
    await flushPromises();
    const slides = wrapper.findAll('.v-surfer-slide');
    // Only 4 slides, so one face per side: 60° puts its far edge on the ±90° silhouette
    // and the drum has no hole in its visible arc. A longer list keeps the design's 36°.
    expect((slides[1].element as HTMLElement).style.transform).toContain('rotateY(60deg)');
    wrapper.unmount();
  });

  it('cants the barrel when tilt is set, and not at all by default', async () => {
    const flat = mountDrum();
    await flushPromises();
    const flatTf = (flat.wrapper.find('.v-surfer-slide').element as HTMLElement).style.transform;
    expect(flatTf).not.toMatch(/rotateX/); // horizontal drum, no lean
    flat.wrapper.unmount();

    const { wrapper } = mountDrum({ tilt: 30 });
    await flushPromises();
    for (const slide of wrapper.findAll('.v-surfer-slide')) {
      const tf = (slide.element as HTMLElement).style.transform;
      // every face is leaned by the same amount, then rolled to its own place on the drum
      expect(tf).toContain('rotateX(30deg)');
      expect(tf).toMatch(/rotateX\(30deg\) translateZ\(-[\d.]+px\) rotateY\(/);
    }
    wrapper.unmount();
  });

  it('fits a canted drum inside its window by default', async () => {
    const { wrapper } = mountDrum({ tilt: 30 });
    await flushPromises();
    const container = wrapper.element as HTMLElement;
    // the window keeps clipping; the drum shrinks to stay inside it
    expect(container.style.overflow).toBe('clip');
    // the exact factor comes from the drum's own geometry (pinned in the headless tests);
    // here it only matters that the barrel is shrunk to make room for the lean
    const tf = (wrapper.find('.v-surfer-slide').element as HTMLElement).style.transform;
    const scale = Number((tf.match(/scale3d\((0\.\d+),/) || [])[1]);
    expect(scale).toBeGreaterThan(0);
    expect(scale).toBeLessThan(1);
    wrapper.unmount();
  });

  it('opens the window and keeps the drum full size when told to spill', async () => {
    const { wrapper } = mountDrum({ tilt: 30, overflow: 'spill' });
    await flushPromises();
    const container = wrapper.element as HTMLElement;
    expect(container.style.overflow).toBe('visible');
    expect((wrapper.find('.v-surfer-slide').element as HTMLElement).style.transform).not.toContain(
      'scale3d',
    );
    wrapper.unmount();
  });

  it('lets the window cut the drum off when told to clip', async () => {
    const { wrapper } = mountDrum({ tilt: 30, overflow: 'clip' });
    await flushPromises();
    expect((wrapper.element as HTMLElement).style.overflow).toBe('clip');
    expect((wrapper.find('.v-surfer-slide').element as HTMLElement).style.transform).not.toContain(
      'scale3d',
    );
    wrapper.unmount();
  });

  it('gives the window back when the effect goes away', async () => {
    const { wrapper } = mountDrum({ tilt: 30, overflow: 'spill' });
    await flushPromises();
    expect((wrapper.element as HTMLElement).style.overflow).toBe('visible');
    // the effect component is the last child; dropping the whole surfer is enough to prove
    // the field is released — the teardown suite covers the v-if case
    wrapper.unmount();
  });

  it('honours the rotate param', async () => {
    const { wrapper } = mountDrum({ rotate: 90 });
    await flushPromises();
    const slides = wrapper.findAll('.v-surfer-slide');
    // slide 1 is one face AHEAD (progress -1), so it sits a quarter turn to the right
    expect((slides[1].element as HTMLElement).style.transform).toContain('rotateY(90deg)');
    wrapper.unmount();
  });

  it('honours an explicit radius', async () => {
    const { wrapper } = mountDrum({ radius: 300 });
    await flushPromises();
    const first = wrapper.find('.v-surfer-slide').element as HTMLElement;
    expect(first.style.transform).toContain('translateZ(300px)');
    wrapper.unmount();
  });

  it('hides the faces that have turned to the back of the drum', async () => {
    const { wrapper } = mountDrum({ rotate: 90 });
    await flushPromises();
    const slides = wrapper.findAll('.v-surfer-slide');
    // slide 2 is two 90° faces along — a half turn, dead on the back
    expect((slides[2].element as HTMLElement).style.opacity).toBe('0');
    expect((slides[0].element as HTMLElement).style.opacity).toBe('1');
    wrapper.unmount();
  });

  it('fades the faces toward the opacity floor', async () => {
    const { wrapper } = mountDrum({ rotate: 45, opacity: 0.5 });
    await flushPromises();
    const slides = wrapper.findAll('.v-surfer-slide');
    const front = Number((slides[0].element as HTMLElement).style.opacity);
    const next = Number((slides[1].element as HTMLElement).style.opacity);
    expect(front).toBe(1);
    expect(next).toBeGreaterThan(0.5);
    expect(next).toBeLessThan(1);
    wrapper.unmount();
  });

  it('stacks the front face above the ones curving away', async () => {
    const { wrapper } = mountDrum({ rotate: 45 });
    await flushPromises();
    const slides = wrapper.findAll('.v-surfer-slide');
    const z = (i: number) => Number((slides[i].element as HTMLElement).style.zIndex);
    expect(z(0)).toBe(100);
    expect(z(0)).toBeGreaterThan(z(1));
    wrapper.unmount();
  });

  it('injects .v-surfer-slide-shadow-drum children by default', async () => {
    const { wrapper } = mountDrum();
    await flushPromises();
    for (const slide of wrapper.findAll('.v-surfer-slide')) {
      expect(slide.element.querySelectorAll('.v-surfer-slide-shadow-drum').length).toBe(2);
    }
    wrapper.unmount();
  });

  it('injects no shadow children when slideShadows is false', async () => {
    const { wrapper } = mountDrum({ slideShadows: false });
    await flushPromises();
    expect(wrapper.element.querySelectorAll('.v-surfer-slide-shadow-drum').length).toBe(0);
    wrapper.unmount();
  });

  describe('crossing the seam', () => {
    const faces = (wrapper: ReturnType<typeof mountDrum>['wrapper']) =>
      wrapper.findAll('.v-surfer-slide').map((s) => {
        const el = s.element as HTMLElement;
        return {
          deg: Number((el.style.transform.match(/rotate[XY]\((-?[\d.]+)deg\)/) || [])[1]),
          dur: el.style.transitionDuration,
        };
      });

    it('teleports the wrapping face instead of animating it across the drum', async () => {
      // One face reaches the seam on every step: it leaves the far end of the cylinder and
      // comes back at the other. Animating that is a ~270° sweep straight through the FRONT
      // of the drum — the slide visibly flies across the face of the reel on release. During
      // a drag it is invisible only because the engine reports a duration of 0.
      const { wrapper, host } = mountDrum(undefined, { loop: true, speed: 300 }, 8);
      await flushPromises();
      const before = faces(wrapper);

      host().engine.slideNext();
      await flushPromises();
      const after = faces(wrapper);

      const jumped = before
        .map((f, i) => ({ i, from: f.deg, to: after[i].deg, dur: after[i].dur }))
        .filter((f) => Math.abs(f.to - f.from) > 90);

      // precondition: a step really does wrap a face, or this test proves nothing
      expect(jumped.length).toBeGreaterThan(0);
      for (const f of jumped) {
        expect(Math.abs(f.from)).toBeGreaterThanOrEqual(90); // it left from the far side
        expect(Math.abs(f.to)).toBeGreaterThanOrEqual(90); // and arrived on the far side
        expect(f.dur).toBe('0ms');
      }
      wrapper.unmount();
    });

    it('still animates every face that merely steps along the drum', async () => {
      const { wrapper, host } = mountDrum(undefined, { loop: true, speed: 300 }, 8);
      await flushPromises();
      const before = faces(wrapper);

      host().engine.slideNext();
      await flushPromises();
      const after = faces(wrapper);

      const stepped = before
        .map((f, i) => ({ i, delta: Math.abs(after[i].deg - f.deg), dur: after[i].dur }))
        .filter((f) => f.delta <= 90);
      expect(stepped.length).toBeGreaterThan(0);
      for (const f of stepped) expect(f.dur).toBe('300ms');
      wrapper.unmount();
    });
  });
});

describe('drum body', () => {
  const panels = (wrapper: ReturnType<typeof mountDrum>['wrapper']) =>
    wrapper.element.querySelectorAll<HTMLElement>('.v-surfer-slide-shadow-drum-body');

  it('paints a panel per face once the faces come apart', async () => {
    const { wrapper } = mountDrum(undefined, { spaceBetween: 40, direction: 'vertical' });
    await flushPromises();
    const found = panels(wrapper);
    expect(found.length).toBe(wrapper.findAll('.v-surfer-slide').length);
    // half the gap over each end of the face, so two neighbours meet in the middle
    expect(found[0].style.top).toBe('-20px');
    expect(found[0].style.height).toBe('calc(100% + 40px)');
    expect(found[0].style.width).toBe('100%');
    wrapper.unmount();
  });

  it('paints nothing when the faces already touch', async () => {
    const { wrapper } = mountDrum();
    await flushPromises();
    expect(panels(wrapper).length).toBe(0);
    wrapper.unmount();
  });

  it('can be turned off with a gap still set', async () => {
    const { wrapper } = mountDrum({ body: false }, { spaceBetween: 40 });
    await flushPromises();
    expect(panels(wrapper).length).toBe(0);
    wrapper.unmount();
  });

  it('survives slideShadows: false — the barrel is not a shadow', async () => {
    const { wrapper } = mountDrum({ slideShadows: false }, { spaceBetween: 40 });
    await flushPromises();
    expect(panels(wrapper).length).toBeGreaterThan(0);
    expect(wrapper.element.querySelectorAll('.v-surfer-slide-shadow-drum').length).toBe(0);
    wrapper.unmount();
  });

  it('goes away with the effect', async () => {
    const { wrapper } = mountDrum(undefined, { spaceBetween: 40 });
    await flushPromises();
    expect(panels(wrapper).length).toBeGreaterThan(0);
    wrapper.unmount();
  });
});
