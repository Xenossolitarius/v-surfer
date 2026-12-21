import { describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h, type VNode } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import SurferPagination, {
  PaginationModule,
  type PaginationBulletSlotProps,
} from '../../src/vue/modules/pagination';
import type { ModuleHost } from '../../src/vue/module-host';

function mountPagination(
  props: Record<string, unknown> = {},
  count = 5,
  surferProps: Record<string, unknown> = {},
) {
  let host: ModuleHost | null = null;
  const wrapper = mount(Surfer, {
    props: {
      slidesPerView: 1,
      spaceBetween: 0,
      modules: [PaginationModule],
      onReady: (h2: ModuleHost) => (host = h2),
      ...surferProps,
    },
    slots: {
      default: () => [
        ...Array.from({ length: count }, (_, i) => h(Item, { data: i, key: i })),
        h(SurferPagination, props),
      ],
    },
  });
  return { wrapper, getHost: () => host! };
}

describe('pagination module + <SurferPagination>', () => {
  it('renders one clickable bullet per slide and reflects the active index', async () => {
    const { wrapper, getHost } = mountPagination();
    await flushPromises();
    const bullets = wrapper.findAll('.v-surfer-pagination-bullet');
    expect(bullets.length).toBe(5);
    expect(bullets[0].classes()).toContain('v-surfer-pagination-bullet-active');
    getHost().goTo(2, { speed: 0 });
    await flushPromises();
    expect(wrapper.findAll('.v-surfer-pagination-bullet')[2].classes()).toContain(
      'v-surfer-pagination-bullet-active',
    );
  });

  it('reflects the active index under rtl', async () => {
    const { wrapper, getHost } = mountPagination({}, 5, { rtl: true });
    await flushPromises();
    getHost().goTo(2, { speed: 0 });
    await flushPromises();
    expect(getHost().state.value.translate).toBeGreaterThan(0); // rtl: the mirrored translate
    const bullets = wrapper.findAll('.v-surfer-pagination-bullet');
    expect(bullets.map((b) => b.classes().includes('v-surfer-pagination-bullet-active'))).toEqual([
      false,
      false,
      true,
      false,
      false,
    ]);
  });

  it('clicking a bullet drives the host', async () => {
    const { wrapper, getHost } = mountPagination();
    await flushPromises();
    await wrapper.findAll('.v-surfer-pagination-bullet')[3].trigger('click');
    await flushPromises();
    expect(getHost().state.value.activeIndex).toBe(3);
  });

  it('#bullet slot renders custom bullets, drives the host, and reflects active', async () => {
    let host: ModuleHost | null = null;
    const wrapper = mount(Surfer, {
      props: {
        slidesPerView: 1,
        spaceBetween: 0,
        modules: [PaginationModule],
        onReady: (h2: ModuleHost) => (host = h2),
      },
      slots: {
        default: () => [
          ...Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })),
          h(SurferPagination, null, {
            bullet: ({ index, isActive, count, goTo }: PaginationBulletSlotProps) =>
              h('button', {
                class: ['dot', isActive ? 'dot-active' : ''],
                'data-index': index,
                'data-count': count,
                onClick: () => goTo(index),
              }),
          }),
        ],
      },
    });
    await flushPromises();

    // Consumer markup wins; the default <span> bullets are not rendered.
    const dots = wrapper.findAll('button.dot');
    expect(dots.length).toBe(3);
    expect(dots[0].classes()).toContain('dot-active');
    expect(wrapper.findAll('.v-surfer-pagination-bullet').length).toBe(0);
    // Container is still owned by the component (events / hideOnClick unaffected).
    expect(wrapper.find('.v-surfer-pagination').exists()).toBe(true);

    // goTo from slot props drives the engine, and active reflects back.
    await dots[2].trigger('click');
    await flushPromises();
    expect(host!.state.value.activeIndex).toBe(2);
    expect(wrapper.findAll('button.dot')[2].classes()).toContain('dot-active');
  });

  it('#bullet slot exposes realIndex for logical-dot mapping over duplicated slides', async () => {
    // Duplicated-slides loop recipe: 3 logical slides rendered twice (6 real) to satisfy
    // the loop minimum; the slot renders only 3 logical dots and maps activity through
    // realIndex % 3 (see docs guide "Looping with few slides").
    const LOGICAL = 3;
    let host: ModuleHost | null = null;
    const wrapper = mount(Surfer, {
      props: {
        slidesPerView: 1,
        spaceBetween: 0,
        loop: true,
        speed: 0,
        modules: [PaginationModule],
        onReady: (h2: ModuleHost) => (host = h2),
      },
      slots: {
        default: () => [
          ...Array.from({ length: LOGICAL * 2 }, (_, i) => h(Item, { data: i, key: i })),
          h(SurferPagination, null, {
            bullet: ({ index, realIndex }: PaginationBulletSlotProps) =>
              (index < LOGICAL
                ? h('button', {
                    class: ['dot', realIndex % LOGICAL === index ? 'dot-active' : ''],
                    'data-real': realIndex,
                  })
                : null) as VNode,
          }),
        ],
      },
    });
    await flushPromises();

    let dots = wrapper.findAll('button.dot');
    expect(dots.length).toBe(LOGICAL);
    expect(dots[0].attributes('data-real')).toBe('0');
    expect(dots[0].classes()).toContain('dot-active');

    // Move to the second COPY of logical slide 1 (real index 4): the slot must see the
    // updated realIndex and light the logical dot, not a duplicate's.
    host!.engine.slideToLoop(4, { speed: 0 });
    await flushPromises();
    dots = wrapper.findAll('button.dot');
    expect(dots[0].attributes('data-real')).toBe('4');
    expect(dots[1].classes()).toContain('dot-active');
    wrapper.unmount();
  });

  it('#bullet slot returning null for an index renders no bullet there and does not throw', async () => {
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1, spaceBetween: 0, modules: [PaginationModule] },
      slots: {
        default: () => [
          ...Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })),
          h(SurferPagination, null, {
            bullet: ({ index }: PaginationBulletSlotProps) =>
              (index === 1 ? null : h('button', { class: 'dot', 'data-index': index })) as VNode,
          }),
        ],
      },
    });
    await flushPromises();
    expect(wrapper.findAll('button.dot').length).toBe(2);
    wrapper.unmount();
  });

  it('fraction type renders current/total', async () => {
    const { wrapper } = mountPagination({ type: 'fraction' });
    await flushPromises();
    expect(wrapper.find('.v-surfer-pagination-fraction').exists()).toBe(true);
    expect(wrapper.text()).toContain('1');
    expect(wrapper.text()).toContain('5');
  });

  it('progressbar type renders a fill whose transform scaleX tracks progress', async () => {
    const { wrapper, getHost } = mountPagination({ type: 'progressbar' });
    await flushPromises();
    const fill = wrapper.find('.v-surfer-pagination-progressbar-fill');
    expect(fill.exists()).toBe(true);
    // At index 0 with 5 slides: progress = (0 + 1) / 5 = 0.2
    expect(fill.attributes('style') ?? '').toContain('scaleX(0.2)');
    // Navigate to index 2: progress = (2 + 1) / 5 = 0.6
    getHost().goTo(2, { speed: 0 });
    await flushPromises();
    expect(
      wrapper.find('.v-surfer-pagination-progressbar-fill').attributes('style') ?? '',
    ).toContain('scaleX(0.6)');
  });
});
