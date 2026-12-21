/**
 * `slidesPerView: 'auto'` + `virtual` draws exactly what the same <Surfer> without `virtual`
 * draws: the same slides at the same places, after mount, through next / prev across the
 * loop seam, and after a resize. Real layout, so the slide sizes are measured.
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

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await nextTick();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  }
}

/** Every slide drawn inside the container: its label and left edge, in container px. */
function drawn(m: MountedKit): string[] {
  const root = m.el.querySelector('.v-surfer') as HTMLElement;
  const c = root.getBoundingClientRect();
  return [...root.querySelectorAll('.v-surfer-slide')]
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => Math.min(r.right, c.right) - Math.max(r.left, c.left) >= 2)
    .map(({ el, r }) => `${el.textContent?.trim()}@${Math.round(r.left - c.left)}`)
    .sort();
}

function pair(params: Record<string, unknown>, width: number | ((i: number) => number)) {
  const base = { slidesPerView: 'auto', spaceBetween: 10, speed: 0, ...params };
  const plain = mountKitSurfer(12, base, 540, 220, width);
  const virtual = mountKitSurfer(12, { ...base, virtual: true }, 540, 220, width);
  mounted.push(plain, virtual);
  return { plain, virtual };
}

const variable = (i: number): number => 120 + (i % 4) * 60;

describe('virtual + slidesPerView auto draws what the plain surfer draws', () => {
  for (const [name, params, width] of [
    ['uniform', {}, 200],
    ['uniform, loop', { loop: true }, 200],
    ['variable widths', {}, variable],
    ['variable widths, loop', { loop: true }, variable],
  ] as const) {
    it(`${name}: after mount and after every next / prev`, async () => {
      const { plain, virtual } = pair(params, width);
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

  it('after the container is resized', async () => {
    const { plain, virtual } = pair({ loop: true }, 200);
    await settle();
    plain.host.next();
    virtual.host.next();
    await settle();
    for (const w of [800, 360, 540]) {
      plain.el.style.width = `${w}px`;
      virtual.el.style.width = `${w}px`;
      await settle();
      await settle();
      expect(drawn(virtual), `${w}px`).toEqual(drawn(plain));
    }
  });

  it('a far animated jump to slides never rendered lands where the plain surfer does', async () => {
    const { plain, virtual } = pair({ speed: 300 }, variable);
    await settle();
    for (const to of [11, 4, 0]) {
      plain.host.goTo(to);
      virtual.host.goTo(to);
      await new Promise((r) => setTimeout(r, 500));
      await settle();
      await settle();
      expect(virtual.host.state.value.activeIndex, `goTo ${to}`).toBe(
        plain.host.state.value.activeIndex,
      );
      expect(drawn(virtual), `goTo ${to}`).toEqual(drawn(plain));
    }
  });
});
