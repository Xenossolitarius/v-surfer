/**
 * Real-layout check for the cylinder: the barrel only exists once a browser applies
 * `perspective` and projects the receding faces, which happy-dom cannot do. The transform
 * strings themselves are covered by test/headless/effects/cylinder.test.ts.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import EffectCylinder, { EffectCylinderModule } from '../../src/vue/effects/cylinder';
import type { ModuleHost } from '../../src/vue/module-host';
import '../../src/vue/styles/core.css';
import '../../src/vue/styles/effect-cylinder.css';

const COUNT = 16;

let app: App | undefined;
let el: HTMLElement | undefined;

function mountCylinder(
  params: Record<string, unknown> = {},
  cylinder: Record<string, unknown> = {},
) {
  el = document.createElement('div');
  el.style.cssText = 'width:600px;height:240px;background:#101014';
  document.body.appendChild(el);

  let resolved: ModuleHost | null = null;
  app = createApp({
    render() {
      return h(
        Surfer,
        {
          modules: [EffectCylinderModule],
          slidesPerView: 6,
          spaceBetween: 0,
          loop: true,
          speed: 300,
          config: { cylinder },
          style: { width: '100%', height: '100%' },
          onReady: (h2: ModuleHost) => {
            resolved = h2;
          },
          ...params,
        },
        {
          default: () => [
            ...Array.from({ length: COUNT }, (_, i) =>
              h(
                Item,
                { data: i, key: i },
                { default: () => h('div', { style: { width: '100%', height: '100%' } }, `${i}`) },
              ),
            ),
            h(EffectCylinder),
          ],
        },
      );
    },
  });
  app.mount(el);
  return () => {
    if (!resolved) throw new Error('host not ready');
    return resolved;
  };
}

const settle = async () => {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await nextTick();
};

/** Every painted face, measured against the window's centre. */
const faces = (root: HTMLElement) => {
  const cr = root.getBoundingClientRect();
  return (Array.from(root.querySelectorAll('.v-surfer-slide')) as HTMLElement[])
    .map((slide) => {
      const r = slide.getBoundingClientRect();
      const shade = slide.querySelector('.v-surfer-slide-shadow-cylinder-shade') as HTMLElement;
      return {
        dx: r.left + r.width / 2 - (cr.left + cr.width / 2),
        width: r.width,
        opacity: Number(getComputedStyle(slide).opacity),
        shade: shade ? Number(getComputedStyle(shade).opacity) : 0,
        active: slide.classList.contains('v-surfer-slide-active'),
      };
    })
    .filter((f) => f.opacity > 0);
};

afterEach(() => {
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

describe('cylinder effect (browser, real 3D layout)', () => {
  it('stands the front face in the window at its natural size', async () => {
    const host = mountCylinder();
    await settle();
    const front = faces(el!).find((f) => f.active)!;
    expect(Math.abs(front.dx)).toBeLessThan(1);
    expect(Math.round(front.width)).toBe(100); // 600 / 6 across
    expect(host().state.value.animating).toBe(false);
  });

  it('rolls the strip in reading order: the next slide is further along the axis', async () => {
    const host = mountCylinder();
    await settle();
    const centre = (
      el!.querySelector('.v-surfer-slide-active') as HTMLElement
    ).getBoundingClientRect();
    const next = (el!.querySelector('.v-surfer-slide-next') as HTMLElement).getBoundingClientRect();
    expect(next.left).toBeGreaterThan(centre.left);
    expect(host().state.value.layout.rtl).toBe(false);
  });

  it('curves the faces away to either side, narrowing as they turn', async () => {
    mountCylinder();
    await settle();
    const all = faces(el!);
    const right = all.filter((f) => f.dx > 1).sort((a, b) => a.dx - b.dx);
    const left = all.filter((f) => f.dx < -1).sort((a, b) => b.dx - a.dx);

    expect(right.length).toBeGreaterThan(1);
    expect(left.length).toBeGreaterThan(1);
    // foreshortening: each step out is narrower than the last
    for (let i = 1; i < right.length; i++) {
      expect(right[i]!.width).toBeLessThanOrEqual(right[i - 1]!.width + 0.5);
    }
    // and the two sides mirror each other
    expect(Math.abs(right[0]!.dx + left[0]!.dx)).toBeLessThan(2);
    expect(Math.abs(right[0]!.width - left[0]!.width)).toBeLessThan(1);
  });

  it('keeps the whole barrel inside the window it wraps', async () => {
    mountCylinder();
    await settle();
    // radius = strip / 2π, so the barrel's diameter is strip/π — with 16 faces of 100 that
    // is 509, comfortably wider than the 600 window is tall but not off its sides
    for (const f of faces(el!)) expect(Math.abs(f.dx)).toBeLessThan(300);
  });

  it('lights it as one surface: brightest at the front, darkening either way', async () => {
    mountCylinder();
    await settle();
    const all = faces(el!).sort((a, b) => a.dx - b.dx);
    const front = all.findIndex((f) => f.active);
    expect(all[front]!.shade).toBeLessThan(0.02);
    // monotonic away from the front, in both directions — the ramp is what reads as curved
    for (let i = front; i < all.length - 1; i++) {
      expect(all[i + 1]!.shade).toBeGreaterThanOrEqual(all[i]!.shade - 0.01);
    }
    for (let i = front; i > 0; i--) {
      expect(all[i - 1]!.shade).toBeGreaterThanOrEqual(all[i]!.shade - 0.01);
    }
  });

  it('moves the lit side when the light does', async () => {
    mountCylinder({}, { light: 60 });
    await settle();
    const all = faces(el!);
    const front = all.find((f) => f.active)!;
    const lit = all.reduce((a, b) => (a.shade <= b.shade ? a : b));
    expect(front.shade).toBeGreaterThan(0.05); // no longer the brightest face
    expect(lit.dx).toBeGreaterThan(20); // the bright side has moved round the barrel
  });

  it('turns with a drag rather than in steps', async () => {
    const host = mountCylinder();
    await settle();
    const container = el!.querySelector('.v-surfer') as HTMLElement;
    const fire = (type: string, x: number, target: EventTarget) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          clientX: x,
          clientY: 120,
          bubbles: true,
          cancelable: true,
        }),
      );

    const front = () => faces(el!).find((f) => f.active)!;
    const before = front().dx;
    // default threshold is 5: the first move holds, the second arms it and re-anchors,
    // the third is the one that follows the finger
    fire('pointerdown', 300, container);
    fire('pointermove', 292, document);
    fire('pointermove', 280, document);
    fire('pointermove', 260, document);
    await settle();
    const mid = front().dx;
    // a fraction of a face: the barrel followed the finger instead of snapping a step
    expect(Math.abs(mid - before)).toBeGreaterThan(2);
    expect(Math.abs(mid - before)).toBeLessThan(100);
    expect(host().state.value.animating).toBe(false);
    fire('pointerup', 260, document);
    await settle();
  });
});
