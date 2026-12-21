/**
 * `virtual` draws what the same <Surfer> without it draws: centered strips (whose snap grid
 * starts off the layout origin) and every frame of a far animated move. Real layout and real
 * CSS transitions.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { nextTick } from 'vue';
import { mountKitSurfer, type MountedKit } from '../../test/setup/browser-harness';
import '../../src/vue/styles/core.css';

const mounted: MountedKit[] = [];
afterEach(() => {
  mounted.forEach((m) => m.destroy());
  mounted.length = 0;
});

const frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await nextTick();
    await frame();
  }
}

/** Slides showing at least `minVisible` px inside the container, in container px. */
function slideRects(
  m: MountedKit,
  minVisible = 2,
): { label: string; left: number; right: number }[] {
  const root = m.el.querySelector('.v-surfer') as HTMLElement;
  const c = root.getBoundingClientRect();
  return [...root.querySelectorAll('.v-surfer-slide')]
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => Math.min(r.right, c.right) - Math.max(r.left, c.left) >= minVisible)
    .map(({ el, r }) => ({
      label: el.textContent?.trim() ?? '',
      left: r.left - c.left,
      right: r.right - c.left,
    }));
}

/** Every slide drawn inside the container: its label and left edge, in container px. */
const drawn = (m: MountedKit): string[] =>
  slideRects(m)
    .map((s) => `${s.label}@${Math.round(s.left)}`)
    .sort();

/** Container px no slide covers. */
function blank(m: MountedKit, width: number): number {
  let covered = 0;
  let reach = 0;
  for (const s of slideRects(m, 0).sort((a, b) => a.left - b.left)) {
    const left = Math.max(s.left, reach, 0);
    const right = Math.min(s.right, width);
    if (right > left) covered += right - left;
    reach = Math.max(reach, right);
  }
  return width - covered;
}

function pair(params: Record<string, unknown>, width: number) {
  const plain = mountKitSurfer(12, params, 540, 220, width);
  const virtual = mountKitSurfer(12, { ...params, virtual: true }, 540, 220, width);
  mounted.push(plain, virtual);
  return { plain, virtual };
}

describe('virtual draws what the plain surfer draws', () => {
  for (const [name, params, width] of [
    ['centered, 3 per view', { slidesPerView: 3, centeredSlides: true }, 100],
    ['centered, 3 per view, loop', { slidesPerView: 3, centeredSlides: true, loop: true }, 100],
    ['centered, auto', { slidesPerView: 'auto', centeredSlides: true }, 200],
    ['centered, auto, loop', { slidesPerView: 'auto', centeredSlides: true, loop: true }, 200],
  ] as const) {
    it(`${name}: after mount and after every next / prev`, async () => {
      const { plain, virtual } = pair({ spaceBetween: 10, speed: 0, ...params }, width);
      await settle();
      expect(drawn(virtual), 'after mount').toEqual(drawn(plain));
      for (const dir of ['next', 'prev'] as const) {
        for (let i = 1; i <= 14; i++) {
          plain.host[dir]();
          virtual.host[dir]();
          await settle();
          expect(virtual.host.state.value.realIndex, `${dir} #${i}`).toBe(
            plain.host.state.value.realIndex,
          );
          expect(drawn(virtual), `${dir} #${i}`).toEqual(drawn(plain));
        }
      }
    });
  }

  for (const [name, params] of [
    ['3 per view', { slidesPerView: 3 }],
    ['3 per view, loop', { slidesPerView: 3, loop: true }],
    ['auto', { slidesPerView: 'auto' }],
    ['auto, loop', { slidesPerView: 'auto', loop: true }],
  ] as const) {
    it(`${name}: a far animated move is never blank on screen`, async () => {
      // No gap between slides, so any uncovered pixel is a slide that should be drawn.
      const m = mountKitSurfer(
        40,
        { spaceBetween: 0, speed: 400, virtual: true, ...params },
        540,
        220,
        180,
      );
      mounted.push(m);
      await settle();
      expect(blank(m, 540), 'before').toBeLessThan(1);
      for (const to of [30, 3, 20, 0]) {
        m.host.goTo(to);
        const worst = { px: 0, frame: -1 };
        for (let f = 0; f < 40 && (f < 2 || m.host.state.value.animating); f++) {
          const px = blank(m, 540);
          if (px > worst.px) Object.assign(worst, { px, frame: f });
          await frame();
        }
        await settle();
        expect(worst.px, `goTo ${to}: blank px at frame ${worst.frame}`).toBeLessThan(1);
        expect(blank(m, 540), `goTo ${to}: landed`).toBeLessThan(1);
      }
    });
  }
});
