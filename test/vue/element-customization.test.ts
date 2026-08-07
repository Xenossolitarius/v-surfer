import { describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import SurferNavigation, { NavigationModule } from '../../src/vue/modules/navigation';
import SurferPagination, { PaginationModule } from '../../src/vue/modules/pagination';
import SurferScrollbar, { ScrollbarModule } from '../../src/vue/modules/scrollbar';

describe('slide element customization via <Item>', () => {
  it('empty <Item tag class> renders that tag as the slide element with merged classes', async () => {
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1, wrapperTag: 'ul' },
      slots: {
        default: () =>
          Array.from({ length: 3 }, (_, i) =>
            h(Item, { data: i, key: i, tag: 'li', class: 'my-card' }),
          ),
      },
    });
    await flushPromises();
    const slides = wrapper.findAll('li.v-surfer-slide');
    expect(slides).toHaveLength(3);
    expect(slides[0].classes()).toContain('my-card');
    wrapper.unmount();
  });

  it('content <Item tag class> renders that tag with merged classes and slot content inside', async () => {
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1 },
      slots: {
        default: () =>
          Array.from({ length: 3 }, (_, i) =>
            h(
              Item,
              { data: i, key: i, tag: 'article', class: ['my-card', { odd: i % 2 === 1 }] },
              { default: () => h('span', { class: 'content' }, `slide ${i}`) },
            ),
          ),
      },
    });
    await flushPromises();
    const slides = wrapper.findAll('article.v-surfer-slide');
    expect(slides).toHaveLength(3);
    expect(slides[0].classes()).toContain('my-card');
    expect(slides[1].classes()).toContain('odd');
    expect(slides[0].find('span.content').text()).toBe('slide 0');
    // No extra element between the slide root and the slot content.
    expect(slides[0].element.firstElementChild?.className).toBe('content');
    wrapper.unmount();
  });

  it('extra attrs and listeners on <Item> fall through to the slide element', async () => {
    const onClick = vi.fn();
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1 },
      slots: {
        default: () => [
          h(
            Item,
            { data: 0, key: 0, id: 'first-slide', 'data-test': 'x', onClick },
            { default: () => h('span', 'a') },
          ),
          h(Item, { data: 1, key: 1 }, { default: () => h('span', 'b') }),
        ],
      },
    });
    await flushPromises();
    const slide = wrapper.find('#first-slide');
    expect(slide.exists()).toBe(true);
    expect(slide.classes()).toContain('v-surfer-slide');
    expect(slide.attributes('data-test')).toBe('x');
    await slide.trigger('click');
    expect(onClick).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('user style merges onto the slide element but engine layout keys win', async () => {
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1 },
      slots: {
        default: () =>
          Array.from({ length: 2 }, (_, i) =>
            h(Item, {
              data: i,
              key: i,
              style: { background: 'red', flexShrink: '1' },
            }),
          ),
      },
    });
    await flushPromises();
    const style = wrapper.find('.v-surfer-slide').attributes('style') ?? '';
    expect(style).toContain('background: red');
    expect(style).toContain('flex-shrink: 0');
    wrapper.unmount();
  });
});

describe('wrapper + chrome element customization', () => {
  it('wrapperClass merges onto the wrapper element', async () => {
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1, wrapperClass: 'my-track' },
      slots: {
        default: () => Array.from({ length: 2 }, (_, i) => h(Item, { data: i, key: i })),
      },
    });
    await flushPromises();
    const track = wrapper.find('.v-surfer-wrapper');
    expect(track.classes()).toContain('my-track');
    wrapper.unmount();
  });

  it('Navigation renders a custom root tag and keeps class fallthrough', async () => {
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1, modules: [NavigationModule] },
      slots: {
        default: () => [
          ...Array.from({ length: 2 }, (_, i) => h(Item, { data: i, key: i })),
          h(SurferNavigation, { tag: 'nav', class: 'my-nav' }),
        ],
      },
    });
    await flushPromises();
    const nav = wrapper.find('nav.v-surfer-navigation');
    expect(nav.exists()).toBe(true);
    expect(nav.classes()).toContain('my-nav');
    expect(nav.find('.v-surfer-button-next').exists()).toBe(true);
    wrapper.unmount();
  });

  it('Pagination renders a custom root tag and keeps class fallthrough', async () => {
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1, modules: [PaginationModule] },
      slots: {
        default: () => [
          ...Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })),
          h(SurferPagination, { tag: 'nav', class: 'my-dots' }),
        ],
      },
    });
    await flushPromises();
    const pag = wrapper.find('nav.v-surfer-pagination');
    expect(pag.exists()).toBe(true);
    expect(pag.classes()).toContain('my-dots');
    expect(pag.findAll('.v-surfer-pagination-bullet')).toHaveLength(3);
    wrapper.unmount();
  });

  it('Scrollbar renders a custom root tag and keeps class fallthrough', async () => {
    const wrapper = mount(Surfer, {
      props: { slidesPerView: 1, modules: [ScrollbarModule] },
      slots: {
        default: () => [
          ...Array.from({ length: 2 }, (_, i) => h(Item, { data: i, key: i })),
          h(SurferScrollbar, { tag: 'aside', class: 'my-bar' }),
        ],
      },
    });
    await flushPromises();
    const bar = wrapper.find('aside.v-surfer-scrollbar');
    expect(bar.exists()).toBe(true);
    expect(bar.classes()).toContain('my-bar');
    expect(bar.find('.v-surfer-scrollbar-drag').exists()).toBe(true);
    wrapper.unmount();
  });
});
