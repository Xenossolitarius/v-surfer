/**
 * Thumbs and slideToClickedSlide under real input: Playwright's mouse produces the browser's
 * own pointerdown → pointerup → click sequence, which the unit tests can only imitate, and
 * the thumbs' visibility is real layout rather than the 800px every element gets in happy-dom.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { userEvent } from 'vitest/browser';
import { createApp, h, nextTick, type App } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import Thumbs, { ThumbsModule } from '../../src/vue/modules/thumbs';
import { useSurferHost, type ModuleHost } from '../../src/vue/module-host';
import '../../src/vue/styles/core.css';

const COUNT = 10;
let app: App | undefined;
let el: HTMLElement | undefined;

afterEach(() => {
  app?.unmount();
  el?.remove();
  app = undefined;
  el = undefined;
});

const frames = (n = 3) =>
  new Promise<void>((resolve) => {
    let left = n;
    const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  });

function mountGallery() {
  el = document.createElement('div');
  el.style.cssText = 'width:600px';
  document.body.appendChild(el);
  const main = useSurferHost({
    slidesPerView: 1,
    spaceBetween: 0,
    speed: 0,
    modules: [ThumbsModule],
  });
  const thumbs = useSurferHost({ slidesPerView: 4, spaceBetween: 10, speed: 0 });
  const slides = (prefix: string) =>
    Array.from({ length: COUNT }, (_, i) =>
      h(Item, { data: i, key: i }, () => h('div', { style: 'height:100%' }, `${prefix}${i}`)),
    );
  app = createApp({
    render: () =>
      h('div', [
        h(
          Surfer,
          { host: main, class: 'main', style: { height: '200px' } },
          {
            default: () => [...slides('m'), h(Thumbs, { surfer: thumbs as unknown as ModuleHost })],
          },
        ),
        h(Surfer, { host: thumbs, class: 'thumbs', style: { height: '60px' } }, () => slides('t')),
      ]),
  });
  app.mount(el);
  const thumb = (i: number) =>
    [...el!.querySelectorAll<HTMLElement>('.thumbs .v-surfer-slide')].find(
      (s) => s.textContent === `t${i}`,
    )!;
  /** Whether thumb i lies inside the thumbs container's box, by real layout. */
  const inView = (i: number) => {
    const box = el!.querySelector('.thumbs')!.getBoundingClientRect();
    const r = thumb(i).getBoundingClientRect();
    return r.left >= box.left - 1 && r.right <= box.right + 1;
  };
  return { main, thumbs, thumb, inView };
}

describe('Thumbs in a real browser', () => {
  it('a real click on a thumb moves the main surfer and marks that thumb', async () => {
    const g = mountGallery();
    await nextTick();
    await frames();
    await userEvent.click(g.thumb(2));
    await frames();
    expect(g.main.realIndex.value).toBe(2);
    expect(g.thumb(2).classList.contains('v-surfer-slide-thumb-active')).toBe(true);
    expect(g.thumb(0).classList.contains('v-surfer-slide-thumb-active')).toBe(false);
  });

  it('scrolls an out-of-view active thumb into the thumbs box', async () => {
    const g = mountGallery();
    await nextTick();
    await frames();
    expect(g.inView(8)).toBe(false);
    g.main.goTo(8);
    await frames();
    expect(g.inView(8)).toBe(true);
  });
});

describe('slideToClickedSlide in a real browser', () => {
  it('a real click on a visible slide makes it the active one', async () => {
    el = document.createElement('div');
    el.style.cssText = 'width:600px;height:200px';
    document.body.appendChild(el);
    let host: ModuleHost | null = null;
    app = createApp({
      render: () =>
        h(
          Surfer,
          {
            slidesPerView: 3,
            spaceBetween: 0,
            speed: 0,
            slideToClickedSlide: true,
            style: { height: '100%' },
            onReady: (h2: ModuleHost) => (host = h2),
          },
          () =>
            Array.from({ length: 6 }, (_, i) =>
              h(Item, { data: i, key: i }, () => h('div', { class: 'cell' }, `s${i}`)),
            ),
        ),
    });
    app.mount(el);
    await nextTick();
    await frames();
    await userEvent.click(el.querySelectorAll<HTMLElement>('.cell')[2]!);
    await frames();
    expect(host!.activeIndex.value).toBe(2);
  });
});
