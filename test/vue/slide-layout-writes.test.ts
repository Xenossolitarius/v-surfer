/**
 * Write hygiene for the per-slide LAYOUT style (size + virtual offset), the counterpart to
 * effect-style-writes.ts.
 *
 * A drag recommits on every pointer move and each commit re-renders every slide — but a
 * slide's measured size does not change while the finger moves. Vue's patchStyle writes
 * every key of a style object it is handed, and only skips the call when the object's
 * identity is unchanged, so a freshly built object per render means size + flexShrink are
 * re-written for every slide on every commit (~4.9k redundant writes for a 60-slide drag).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import { installStyleCounter, type StyleCounter } from '../setup/style-writes';

type Shape = 'plain' | 'content';
const COUNT = 10;
const MOVES = 6;

function mountSurfer(shape: Shape, props: Record<string, unknown> = {}) {
  return mount(Surfer, {
    attachTo: document.body,
    props: { slidesPerView: 3, spaceBetween: 0, threshold: 0, ...props },
    slots: {
      default: () =>
        Array.from({ length: COUNT }, (_, i) =>
          shape === 'plain'
            ? h(Item, { data: i, key: i })
            : h(Item, { data: i, key: i }, { default: () => h('div', `slide ${i}`) }),
        ),
    },
  });
}

async function drag(w: VueWrapper): Promise<void> {
  const slide = w.findAll('.v-surfer-slide')[0]!.element;
  slide.dispatchEvent(
    new PointerEvent('pointerdown', { pointerId: 1, bubbles: true, clientX: 400, clientY: 100 }),
  );
  for (let i = 1; i <= MOVES; i++) {
    document.dispatchEvent(
      new PointerEvent('pointermove', {
        pointerId: 1,
        bubbles: true,
        clientX: 400 - i * 6,
        clientY: 100,
      }),
    );
    await flushPromises();
  }
  document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
  await flushPromises();
}

let counter: StyleCounter | undefined;
afterEach(() => {
  counter?.restore();
  counter = undefined;
});

describe.each(['plain', 'content'] as Shape[])('slide layout writes (%s slides)', (shape) => {
  it('does not re-write a size the engine never re-measured', async () => {
    const wrapper = mountSurfer(shape);
    await flushPromises();

    counter = installStyleCounter();
    await drag(wrapper);

    // the strip moved MOVES times over COUNT slides; the size held the whole way
    expect(counter.counts.width ?? 0).toBeLessThanOrEqual(COUNT);
    expect(counter.counts.flexShrink ?? 0).toBeLessThanOrEqual(COUNT);
    expect(counter.counts.width ?? 0).toBeLessThan(COUNT * MOVES);
    wrapper.unmount();
  });

  it('still writes the size the moment the engine re-measures', async () => {
    const wrapper = mountSurfer(shape);
    await flushPromises();
    await drag(wrapper);

    counter = installStyleCounter();
    await wrapper.setProps({ slidesPerView: 5 });
    await flushPromises();
    expect(counter.counts.width ?? 0).toBeGreaterThan(0);
    expect((wrapper.findAll('.v-surfer-slide')[0]!.element as HTMLElement).style.width).toBe(
      '160px',
    );
    wrapper.unmount();
  });
});
