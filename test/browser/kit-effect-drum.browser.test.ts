/**
 * Real-layout check for the drum effect: the cylinder's geometry only exists once a real
 * browser applies `perspective` and composes the 3D transforms, which happy-dom cannot do.
 * The transform strings themselves are covered by test/headless/effects/drum.test.ts.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import EffectDrum, { EffectDrumModule } from '../../src/vue/effects/drum';
import '../../src/vue/styles/core.css';
import '../../src/vue/styles/effect-drum.css';

const PALETTE = ['#dc0d15', '#ab1917', '#1e1e25', '#3a3a44', '#0d0d11'];

let app: App | undefined;
let el: HTMLElement | undefined;

function mountDrum(slideCount: number, params: Record<string, unknown> = {}) {
  el = document.createElement('div');
  el.style.cssText = 'width:300px;height:400px;background:#121217';
  document.body.appendChild(el);

  app = createApp({
    render() {
      return h(
        Surfer,
        {
          modules: [EffectDrumModule],
          direction: 'vertical',
          slidesPerView: 4,
          loop: true,
          style: { width: '100%', height: '100%' },
          ...params,
        },
        {
          default: () => [
            ...Array.from({ length: slideCount }, (_, i) =>
              h(
                Item,
                { data: i, key: i },
                {
                  default: () =>
                    h(
                      'div',
                      {
                        style: {
                          width: '100%',
                          height: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxSizing: 'border-box',
                          border: '4px solid rgba(255,255,255,0.3)',
                          borderRadius: '10px',
                          background: PALETTE[i % PALETTE.length],
                          color: '#fff',
                          font: '700 28px Roboto, sans-serif',
                        },
                      },
                      `${i + 1}`,
                    ),
                },
              ),
            ),
            h(EffectDrum),
          ],
        },
      );
    },
  });
  app.mount(el);
  return el;
}

const settle = async () => {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await nextTick();
};

afterEach(() => {
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

describe('drum effect (browser, real 3D layout)', () => {
  it('lands the front face centred in the container at its natural size', async () => {
    const root = mountDrum(10);
    await settle();
    const container = root.getBoundingClientRect();
    const active = root.querySelector('.v-surfer-slide-active') as HTMLElement;
    const face = active.getBoundingClientRect();

    // slidesPerView 4 over a 400px container → a 100px face, unscaled at z=0
    expect(Math.round(face.height)).toBe(100);
    expect(Math.round(face.width)).toBe(Math.round(container.width));
    // and dead centre on the drum axis
    expect(
      Math.abs(face.top + face.height / 2 - (container.top + container.height / 2)),
    ).toBeLessThan(1);
  });

  it('foreshortens the neighbouring faces and stacks them around the centre', async () => {
    const root = mountDrum(10);
    await settle();
    const slides = Array.from(root.querySelectorAll('.v-surfer-slide')) as HTMLElement[];
    const centre = root.getBoundingClientRect().top + 200;
    const active = root.querySelector('.v-surfer-slide-active') as HTMLElement;
    const activeRect = active.getBoundingClientRect();

    const next = slides[1].getBoundingClientRect();
    // one face along the drum: shorter than the front face, and below the axis
    expect(next.height).toBeLessThan(activeRect.height);
    expect(next.top + next.height / 2).toBeGreaterThan(centre);

    const prev = slides[slides.length - 1].getBoundingClientRect();
    // the previous face rides up the other side
    expect(prev.top + prev.height / 2).toBeLessThan(centre);
  });

  it('tilt cants the barrel: front face tipped and highest, the rest dropping away', async () => {
    const faces = (root: HTMLElement) => {
      const cr = root.getBoundingClientRect();
      return (Array.from(root.querySelectorAll('.v-surfer-slide')) as HTMLElement[])
        .filter((el) => Number(getComputedStyle(el).opacity) > 0)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            deg: Number((el.style.transform.match(/rotateY\((-?[\d.]+)deg\)/) || [])[1]),
            dx: r.left + r.width / 2 - (cr.left + cr.width / 2),
            dy: r.top + r.height / 2 - (cr.top + cr.height / 2),
            height: r.height,
          };
        })
        .sort((a, b) => Math.abs(a.deg) - Math.abs(b.deg));
    };

    const flatRoot = mountDrum(10, { direction: 'horizontal', initialSlide: 5 });
    await settle();
    const flat = faces(flatRoot);
    // untilted, every face rides level with the front one
    for (const f of flat) expect(Math.abs(f.dy)).toBeLessThan(1);

    const leanedRoot = mountDrum(10, {
      direction: 'horizontal',
      initialSlide: 5,
      config: { drum: { tilt: 45 } },
    });
    await settle();
    const leaned = faces(leanedRoot);
    expect(leaned.length).toBeGreaterThan(2);

    // the front face stays on the travel axis — the lean is about the other one
    expect(Math.abs(leaned[0].dx)).toBeLessThan(1);
    // and it is genuinely tipped: a 45° face projects shorter than a square-on one
    expect(leaned[0].height).toBeLessThan(flat[0].height * 0.9);
    // the further round the canted circle a face sits, the lower it hangs (mirrored faces
    // share an angle and hang equally, so compare across distinct angles)
    const byAngle = [...new Set(leaned.map((f) => Math.abs(Math.round(f.deg))))]
      .sort((a, b) => a - b)
      .map((deg) => leaned.find((f) => Math.abs(Math.round(f.deg)) === deg)!);
    expect(byAngle.length).toBeGreaterThan(2);
    for (let i = 1; i < byAngle.length; i++) {
      expect(byAngle[i].dy).toBeGreaterThan(byAngle[i - 1].dy + 1);
    }
    // symmetrically on both sides
    for (const f of leaned) {
      const mirror = leaned.find((o) => Math.abs(o.deg + f.deg) < 0.01 && o !== f);
      if (mirror) expect(Math.abs(mirror.dy - f.dy)).toBeLessThan(1);
    }
  });

  it('fits a canted drum inside its window, and spills only when told to', async () => {
    const spill = (root: HTMLElement) => {
      const c = root.querySelector('.v-surfer') as HTMLElement;
      const cr = c.getBoundingClientRect();
      let out = 0;
      for (const el of Array.from(c.querySelectorAll('.v-surfer-slide')) as HTMLElement[]) {
        if (Number(getComputedStyle(el).opacity) === 0) continue;
        const r = el.getBoundingClientRect();
        out = Math.max(
          out,
          r.bottom - cr.bottom,
          cr.top - r.top,
          cr.left - r.left,
          r.right - cr.right,
        );
      }
      return { out, overflow: getComputedStyle(c).overflow, el: c };
    };

    // default: the drum shrinks so nothing leaves the box
    for (const tilt of [30, 55]) {
      const root = mountDrum(10, {
        direction: 'horizontal',
        initialSlide: 5,
        config: { drum: { tilt } },
      });
      await settle();
      const fit = spill(root);
      expect(fit.overflow).toBe('clip');
      expect(fit.out).toBeLessThan(1);
      root.remove();
    }

    // told to spill: full size, out of the box, window opened
    const spilling = mountDrum(10, {
      direction: 'horizontal',
      initialSlide: 5,
      config: { drum: { tilt: 55, overflow: 'spill' } },
    });
    await settle();
    const loose = spill(spilling);
    expect(loose.overflow).toBe('visible');
    expect(loose.out).toBeGreaterThan(20);
    // and an open window is still not a scroll container, so focus cannot displace it
    loose.el.scrollTop = 500;
    expect(loose.el.scrollTop).toBe(0);
  });

  it('leaves no hole in the visible arc at the default rotate', async () => {
    // Regression: a fixed 36° default only closed a 10-face drum; 8 faces left a 72° gap
    // above the front face, with the slides that should fill it hidden round the back.
    const root = mountDrum(8);
    await settle();
    const container = root.getBoundingClientRect();
    const centre = container.top + container.height / 2;
    const lit = (Array.from(root.querySelectorAll('.v-surfer-slide')) as HTMLElement[])
      .filter((s) => Number(getComputedStyle(s).opacity) > 0)
      .map((s) => {
        const r = s.getBoundingClientRect();
        return r.top + r.height / 2 - centre;
      });
    expect(lit.some((d) => d < -1)).toBe(true); // a face above the axis
    expect(lit.some((d) => d > 1)).toBe(true); // and one below
  });

  it('hides the faces that have turned past the quarter turn', async () => {
    const root = mountDrum(10);
    await settle();
    const slides = Array.from(root.querySelectorAll('.v-surfer-slide')) as HTMLElement[];
    // 10 faces at 36° close the drum, so slide 5 is exactly on the back
    expect(getComputedStyle(slides[5]).opacity).toBe('0');
    expect(getComputedStyle(slides[0]).opacity).toBe('1');
  });

  it('cannot be scrolled out of view by a focused control inside it', async () => {
    // Regression: `overflow: hidden` still makes a scroll container, and the wrapper's
    // LAYOUT height is slideCount × pitch (all the faces are stacked by transform, not by
    // layout). Focusing anything low in that strip — a nav button, a link in a slide —
    // made the browser scroll-into-view the container and slide the whole drum away.
    const root = mountDrum(10);
    await settle();
    const surfer = root.querySelector('.v-surfer') as HTMLElement;
    const dyOfFront = () => {
      const cr = surfer.getBoundingClientRect();
      const ar = (
        surfer.querySelector('.v-surfer-slide-active') as HTMLElement
      ).getBoundingClientRect();
      return ar.top + ar.height / 2 - (cr.top + cr.height / 2);
    };
    expect(Math.abs(dyOfFront())).toBeLessThan(1);

    const deep = document.createElement('button');
    deep.textContent = 'deep';
    deep.style.cssText = 'position:absolute;top:900px;left:0';
    surfer.append(deep);
    deep.focus();
    await settle();

    expect(surfer.scrollTop).toBe(0);
    expect(Math.abs(dyOfFront())).toBeLessThan(1);
    deep.remove();
  });

  describe('the far side of the cylinder', () => {
    /** The faces past the quarter turn, i.e. the ones on the drum's far side. */
    const farFaces = (root: HTMLElement) =>
      (Array.from(root.querySelectorAll('.v-surfer-slide')) as HTMLElement[]).filter((el) => {
        const deg = Number((el.style.transform.match(/rotate[XY]\((-?[\d.]+)deg\)/) || [])[1]);
        return Math.abs(deg) > 90;
      });

    it('culls it by default, so the drum reads as solid', async () => {
      const root = mountDrum(10);
      await settle();
      const far = farFaces(root);
      expect(far.length).toBeGreaterThan(0);
      for (const el of far) {
        expect(getComputedStyle(el).backfaceVisibility).toBe('hidden');
        expect(Number(getComputedStyle(el).opacity)).toBe(0);
      }
    });

    it('shows it when hideBackFace is off, so gaps are not see-through', async () => {
      // spaceBetween opens a gap between the faces; with the far side culled you look
      // straight through the drum at the page behind it. `hideBackFace: false` is the
      // documented way to close it, so it has to actually reach the browser's own cull —
      // opacity alone cannot, because a face turned away is never painted.
      const root = mountDrum(10, { spaceBetween: 40, config: { drum: { hideBackFace: false } } });
      await settle();
      const far = farFaces(root);
      expect(far.length).toBeGreaterThan(0);
      for (const el of far) {
        expect(getComputedStyle(el).backfaceVisibility).toBe('visible');
        expect(Number(getComputedStyle(el).opacity)).toBeGreaterThan(0);
      }
    });

    it('keeps a face and its own shadow on the same side of the cull', async () => {
      const root = mountDrum(10, { config: { drum: { hideBackFace: false } } });
      await settle();
      const shadow = root.querySelector('.v-surfer-slide-shadow-drum') as HTMLElement;
      expect(shadow).toBeTruthy();
      expect(getComputedStyle(shadow).backfaceVisibility).toBe('visible');
    });
  });

  it('rolls the drum on the horizontal axis too', async () => {
    const root = mountDrum(10, { direction: 'horizontal' });
    await settle();
    const active = root.querySelector('.v-surfer-slide-active') as HTMLElement;
    expect(active.style.transform).toMatch(/rotateY\(/);
    const slides = Array.from(root.querySelectorAll('.v-surfer-slide')) as HTMLElement[];
    const centre = root.getBoundingClientRect().left + 150;
    const next = slides[1].getBoundingClientRect();
    // the next face rolls in from the right
    expect(next.left + next.width / 2).toBeGreaterThan(centre);
    expect(next.width).toBeLessThan(active.getBoundingClientRect().width);
  });
});
