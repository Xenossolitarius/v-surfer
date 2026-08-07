import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import SurferScrollbar, { ScrollbarModule } from '../../src/vue/modules/scrollbar';

// The metric under test: document-level pointer listeners are the per-instance
// cost that scales with carousel count (a lobby page mounts dozens). Idle cost
// must be ZERO — listeners exist only for the duration of an active drag.
const POINTER_EVENTS = new Set(['pointermove', 'pointerup', 'pointercancel']);

function pointerListenerCalls(spy: ReturnType<typeof vi.spyOn>): string[] {
  return spy.mock.calls.map((c) => c[0] as string).filter((n) => POINTER_EVENTS.has(n));
}

function mountSurfer(extra: Record<string, unknown> = {}) {
  return mount(Surfer, {
    attachTo: document.body,
    props: { slidesPerView: 1, spaceBetween: 0, threshold: 0, ...extra },
    slots: {
      default: () => [
        ...Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })),
        ...((extra.modules as unknown[] | undefined) ? [h(SurferScrollbar)] : []),
      ],
    },
  });
}

function pointer(type: string, x: number): PointerEvent {
  return new PointerEvent(type, {
    pointerId: 1,
    bubbles: true,
    clientX: x,
    clientY: 100,
    pointerType: 'touch',
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('document pointer listener hygiene (Surfer)', () => {
  it('mounting surfers attaches ZERO idle document pointer listeners', async () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const wrappers = Array.from({ length: 3 }, () => mountSurfer());
    await flushPromises();
    expect(pointerListenerCalls(addSpy)).toEqual([]);
    wrappers.forEach((w) => w.unmount());
  });

  it('a drag attaches the 3 document listeners and pointerup detaches them', async () => {
    const wrapper = mountSurfer();
    await flushPromises();
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');

    const slide = wrapper.findAll('.v-surfer-slide')[0].element;
    slide.dispatchEvent(pointer('pointerdown', 200));
    expect(pointerListenerCalls(addSpy).sort()).toEqual([
      'pointercancel',
      'pointermove',
      'pointerup',
    ]);

    // The drag itself still works through the just-attached listeners.
    slide.dispatchEvent(pointer('pointermove', 100));
    await flushPromises();
    const transform = (wrapper.find('.v-surfer-wrapper').element as HTMLElement).style.transform;
    expect(transform).not.toBe('translate3d(0px, 0px, 0px)');

    document.dispatchEvent(pointer('pointerup', 100));
    await flushPromises();
    expect(pointerListenerCalls(removeSpy).sort()).toEqual([
      'pointercancel',
      'pointermove',
      'pointerup',
    ]);
    wrapper.unmount();
  });

  it('unmounting mid-drag detaches the document listeners', async () => {
    const wrapper = mountSurfer();
    await flushPromises();
    const slide = wrapper.findAll('.v-surfer-slide')[0].element;
    slide.dispatchEvent(pointer('pointerdown', 200));
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    wrapper.unmount();
    expect(pointerListenerCalls(removeSpy).sort()).toEqual([
      'pointercancel',
      'pointermove',
      'pointerup',
    ]);
  });
});

describe('document pointer listener hygiene (Scrollbar)', () => {
  it('a mounted scrollbar attaches ZERO idle document pointer listeners', async () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const wrapper = mountSurfer({ modules: [ScrollbarModule] });
    await flushPromises();
    expect(pointerListenerCalls(addSpy)).toEqual([]);
    wrapper.unmount();
  });

  it('a track drag attaches drag-scoped listeners and pointerup detaches them all', async () => {
    const wrapper = mountSurfer({ modules: [ScrollbarModule] });
    await flushPromises();
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');

    // The track pointerdown bubbles to the surfer container, so BOTH the scrollbar
    // and the surfer core scope their 3 drag listeners to this gesture (pre-existing
    // interplay) — 6 adds, and all 6 must detach on pointerup.
    const dragScoped = [
      'pointercancel',
      'pointercancel',
      'pointermove',
      'pointermove',
      'pointerup',
      'pointerup',
    ];
    const track = wrapper.find('.v-surfer-scrollbar').element;
    track.dispatchEvent(pointer('pointerdown', 10));
    expect(pointerListenerCalls(addSpy).sort()).toEqual(dragScoped);

    document.dispatchEvent(pointer('pointerup', 10));
    await flushPromises();
    expect(pointerListenerCalls(removeSpy).sort()).toEqual(dragScoped);
    wrapper.unmount();
  });
});

describe('shared prefers-reduced-motion listener', () => {
  it('N surfers share ONE media-query change listener', async () => {
    const listeners = new Set<() => void>();
    let addCalls = 0;
    let removeCalls = 0;
    const mql = {
      matches: false,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addEventListener: (_: string, cb: () => void) => {
        addCalls += 1;
        listeners.add(cb);
      },
      removeEventListener: (_: string, cb: () => void) => {
        removeCalls += 1;
        listeners.delete(cb);
      },
      dispatchEvent: () => false,
    };
    const original = window.matchMedia;
    window.matchMedia = (() => mql) as typeof window.matchMedia;
    try {
      const wrappers = Array.from({ length: 3 }, () => mountSurfer());
      await flushPromises();
      expect(addCalls).toBe(1);

      // The shared listener still reaches every instance.
      mql.matches = true;
      listeners.forEach((cb) => cb());
      await flushPromises();
      for (const w of wrappers) expect(w.classes()).toContain('v-surfer-reduced-motion');

      wrappers.forEach((w) => w.unmount());
      expect(removeCalls).toBe(1);
    } finally {
      window.matchMedia = original;
    }
  });
});
