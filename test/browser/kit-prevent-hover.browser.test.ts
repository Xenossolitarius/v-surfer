/**
 * `preventHover` in a real browser: the class is only half the feature — what stops an
 * app's `:hover` from firing under a moving strip is the pointer-events cull in core.css,
 * and only a real engine resolves that cascade (specificity against the effect sheets,
 * inheritance down into the slide's own content, live hit-testing).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import EffectCylinder, { EffectCylinderModule } from '../../src/vue/effects/cylinder';
import '../../src/vue/styles/core.css';
import '../../src/vue/styles/effect-cylinder.css';

let app: App | undefined;
let el: HTMLElement | undefined;

function mountSurfer(props: Record<string, unknown> = {}, withCylinder = false) {
  el = document.createElement('div');
  el.style.cssText = 'width:400px;height:200px';
  document.body.appendChild(el);

  app = createApp({
    render() {
      return h(
        Surfer,
        {
          slidesPerView: 2,
          spaceBetween: 0,
          threshold: 0,
          speed: 300,
          preventHover: true,
          style: { width: '100%', height: '100%' },
          ...(withCylinder ? { modules: [EffectCylinderModule], loop: true } : {}),
          ...props,
        },
        {
          default: () => [
            ...Array.from({ length: 6 }, (_, i) =>
              h(
                Item,
                { data: i, key: i },
                {
                  default: () =>
                    h(
                      'button',
                      { class: 'card', style: { width: '100%', height: '100%' } },
                      `${i}`,
                    ),
                },
              ),
            ),
            ...(withCylinder ? [h(EffectCylinder)] : []),
          ],
        },
      );
    },
  });
  app.mount(el);
}

const settle = async () => {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await nextTick();
};

const container = () => el!.querySelector('.v-surfer') as HTMLElement;
const activeSlide = () => el!.querySelector('.v-surfer-slide-active') as HTMLElement;
const pe = (node: Element) => getComputedStyle(node).pointerEvents;

/** What the browser would actually deliver a mouse event to, at the active slide's centre. */
function hitAtActive(): Element | null {
  const r = activeSlide().getBoundingClientRect();
  return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
}

const fire = (type: string, x: number, target: EventTarget) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      pointerId: 1,
      clientX: x,
      clientY: 100,
      bubbles: true,
      cancelable: true,
    }),
  );

/** A real drag that stays down. */
function grab(): void {
  fire('pointerdown', 300, container());
  fire('pointermove', 290, document);
  fire('pointermove', 270, document);
  fire('pointermove', 250, document);
}

afterEach(() => {
  fire('pointerup', 250, document);
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

describe('preventHover (browser, real cascade)', () => {
  it('leaves the slides hit-testable at rest', async () => {
    mountSurfer();
    await settle();
    expect(pe(activeSlide())).toBe('auto');
    expect(hitAtActive()!.classList.contains('card')).toBe(true);
  });

  it('makes the slides — and their own content — ignore the pointer mid-drag', async () => {
    mountSurfer();
    await settle();
    grab();
    await settle();
    expect(container().classList.contains('v-surfer-no-hover')).toBe(true);
    expect(pe(activeSlide())).toBe('none');
    expect(pe(activeSlide().querySelector('.card')!)).toBe('none');
    // the cursor now lands on the slider itself, so no `:hover` inside a slide can match
    const hit = hitAtActive()!;
    expect(hit.classList.contains('card')).toBe(false);
    expect(hit.closest('.v-surfer')).toBe(container());
  });

  it('hands the pointer back once the strip has stopped', async () => {
    mountSurfer();
    await settle();
    grab();
    await settle();
    fire('pointerup', 250, document);
    // the release snaps: wait out the transition rather than faking its end
    await new Promise((r) => setTimeout(r, 450));
    await settle();
    expect(container().classList.contains('v-surfer-no-hover')).toBe(false);
    expect(pe(activeSlide())).toBe('auto');
    expect(hitAtActive()!.classList.contains('card')).toBe(true);
  });

  it('never culls when preventHover is off', async () => {
    mountSurfer({ preventHover: false });
    await settle();
    grab();
    await settle();
    expect(container().classList.contains('v-surfer-dragging')).toBe(true);
    expect(pe(activeSlide())).toBe('auto');
  });

  it('outranks an effect sheet that hands the active slide its own pointer events', async () => {
    // the cylinder's stylesheet sets `pointer-events: auto` on the active face — the cull
    // has to beat it, or the one slide under the cursor would keep firing hover
    mountSurfer({}, true);
    await settle();
    expect(pe(activeSlide())).toBe('auto');
    grab();
    await settle();
    expect(pe(activeSlide())).toBe('none');
  });
});
