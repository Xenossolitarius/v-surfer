import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { h, defineComponent, shallowRef, effectScope } from 'vue';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';
import { useSurferHost, type ModuleHost } from '../../src/vue/module-host';
import {
  useSurferRoute,
  type SurferRouteOptions,
  type SurferRouteLocation,
  type SurferRouter,
} from '../../src/vue/use-surfer-route';

function setUrl(path: string): void {
  window.history.replaceState(null, '', path);
}
const query = () => new URLSearchParams(window.location.search);

afterEach(() => setUrl('/'));

/** A router of the shape useSurferRoute reads (vue-router's, minus everything else). */
function fakeRouter(initial: Partial<SurferRouteLocation> = {}) {
  const currentRoute = shallowRef<SurferRouteLocation>({ query: {}, hash: '', ...initial });
  const calls: { method: 'replace' | 'push'; to: SurferRouteLocation }[] = [];
  const go = (method: 'replace' | 'push') => (to: SurferRouteLocation) => {
    calls.push({ method, to });
    currentRoute.value = to;
  };
  const router: SurferRouter = { currentRoute, replace: go('replace'), push: go('push') };
  return { router, currentRoute, calls };
}

function setup(
  options: SurferRouteOptions = {},
  params: Record<string, unknown> = {},
  { globalRouter }: { globalRouter?: SurferRouter } = {},
) {
  const host = useSurferHost({ slidesPerView: 1, spaceBetween: 0, speed: 0, ...params });
  let initialSlide = -1;
  const App = defineComponent({
    setup() {
      initialSlide = useSurferRoute(host as unknown as ModuleHost, options).initialSlide;
      return () =>
        h(
          Surfer,
          { host },
          { default: () => Array.from({ length: 6 }, (_, i) => h(Item, { data: i, key: i })) },
        );
    },
  });
  const wrapper = mount(App, {
    attachTo: document.body,
    global: globalRouter ? { config: { globalProperties: { $router: globalRouter } } } : {},
  });
  return { host, wrapper, initialSlide: () => initialSlide };
}

describe('useSurferRoute — History API', () => {
  it('opens on the slide the URL names, without a transition', async () => {
    setUrl('/?slide=3');
    const { host, wrapper, initialSlide } = setup({}, { speed: 300 });
    await flushPromises();
    expect(host.realIndex.value).toBe(2);
    expect(host.state.value.transitionDuration).toBe(0);
    // No router: the server cannot see the URL, so the first render stays on slide 0.
    expect(initialSlide()).toBe(0);
    wrapper.unmount();
  });

  it('writes the slide to the URL when it changes, replacing the entry', async () => {
    const { host, wrapper } = setup();
    await flushPromises();
    const entries = window.history.length;
    expect(query().get('slide')).toBeNull(); // a page load never rewrites the URL
    host.goTo(4);
    await flushPromises();
    expect(query().get('slide')).toBe('5');
    expect(window.history.length).toBe(entries);
    wrapper.unmount();
  });

  it("history: 'push' adds an entry per slide, and Back (popstate) moves the surfer", async () => {
    const { host, wrapper } = setup({ history: 'push' });
    await flushPromises();
    const entries = window.history.length;
    host.goTo(1);
    await flushPromises();
    host.goTo(2);
    await flushPromises();
    expect(window.history.length).toBe(entries + 2);
    setUrl('/?slide=2');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await flushPromises();
    expect(host.realIndex.value).toBe(1);
    // Back to the entry from before the first move: no slide in the URL means slide 1.
    setUrl('/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await flushPromises();
    expect(host.realIndex.value).toBe(0);
    wrapper.unmount();
  });

  it('hash mode with named slides, non-ASCII names included', async () => {
    const keys = ['uvod', 'čaj', 'ćevapi', 'žir', 'đak', 'kraj'];
    setUrl(`/#${encodeURIComponent('ćevapi')}`);
    const { host, wrapper } = setup({ mode: 'hash', keys });
    await flushPromises();
    expect(host.realIndex.value).toBe(2);
    host.goTo(3);
    await flushPromises();
    expect(decodeURIComponent(window.location.hash.slice(1))).toBe('žir');
    setUrl(`/#${encodeURIComponent('čaj')}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await flushPromises();
    expect(host.realIndex.value).toBe(1);
    wrapper.unmount();
  });

  it('ignores a value that names no slide', async () => {
    setUrl('/?slide=99');
    const { host, wrapper } = setup();
    await flushPromises();
    expect(host.realIndex.value).toBe(0);
    setUrl('/?slide=abc');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await flushPromises();
    expect(host.realIndex.value).toBe(0);
    wrapper.unmount();
  });

  it('keeps other query parameters and the hash', async () => {
    setUrl('/page?tab=2#top');
    const { host, wrapper } = setup({ param: 'photo' });
    await flushPromises();
    host.goTo(1);
    await flushPromises();
    expect(window.location.pathname).toBe('/page');
    expect(query().get('tab')).toBe('2');
    expect(query().get('photo')).toBe('2');
    expect(window.location.hash).toBe('#top');
    wrapper.unmount();
  });

  it('moves a looping surfer by real index', async () => {
    setUrl('/?slide=6');
    const { host, wrapper } = setup({}, { loop: true });
    await flushPromises();
    expect(host.realIndex.value).toBe(5);
    host.next();
    // The loop wraps on a scheduled frame; the URL follows once the real index settles.
    await vi.waitFor(() => expect(host.realIndex.value).toBe(0));
    await flushPromises();
    expect(query().get('slide')).toBe('1');
    wrapper.unmount();
  });

  it('stops listening when its scope ends', async () => {
    const host = useSurferHost({ slidesPerView: 1, spaceBetween: 0, speed: 0 });
    const scope = effectScope();
    scope.run(() => useSurferRoute(host as unknown as ModuleHost));
    const wrapper = mount(Surfer, {
      props: { host },
      slots: { default: () => Array.from({ length: 4 }, (_, i) => h(Item, { data: i, key: i })) },
    });
    await flushPromises();
    scope.stop();
    setUrl('/?slide=3');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await flushPromises();
    expect(host.realIndex.value).toBe(0);
    wrapper.unmount();
  });
});

describe('useSurferRoute — router', () => {
  it('reads initialSlide from the route, so a server render can start there', async () => {
    const { router } = fakeRouter({ query: { slide: '4' } });
    const { host, wrapper, initialSlide } = setup({ router });
    expect(initialSlide()).toBe(3);
    await flushPromises();
    expect(host.realIndex.value).toBe(3);
    wrapper.unmount();
  });

  it('writes through router.replace (or push), keeping the rest of the route', async () => {
    const { router, calls } = fakeRouter({ query: { tab: 'b' }, hash: '#x' });
    const { host, wrapper } = setup({ router });
    await flushPromises();
    expect(calls).toEqual([]);
    host.goTo(2);
    await flushPromises();
    expect(calls).toEqual([
      { method: 'replace', to: { query: { tab: 'b', slide: '3' }, hash: '#x' } },
    ]);
    wrapper.unmount();

    const pushing = fakeRouter();
    const second = setup({ router: pushing.router, history: 'push', mode: 'hash' });
    await flushPromises();
    second.host.goTo(1);
    await flushPromises();
    expect(pushing.calls).toEqual([{ method: 'push', to: { query: {}, hash: '#2' } }]);
    second.wrapper.unmount();
  });

  it('follows route changes, and a route without the slide means the first one', async () => {
    const { router, currentRoute } = fakeRouter();
    const { host, wrapper } = setup({ router });
    await flushPromises();
    currentRoute.value = { query: { slide: '5' }, hash: '' };
    await flushPromises();
    expect(host.realIndex.value).toBe(4);
    currentRoute.value = { query: {}, hash: '' };
    await flushPromises();
    expect(host.realIndex.value).toBe(0);
    wrapper.unmount();
  });

  it("finds the app's $router on its own", async () => {
    const { router, calls } = fakeRouter({ query: { slide: '2' } });
    const { host, wrapper, initialSlide } = setup({}, {}, { globalRouter: router });
    expect(initialSlide()).toBe(1);
    await flushPromises();
    host.goTo(3);
    await flushPromises();
    expect(calls.at(-1)?.to.query).toEqual({ slide: '4' });
    wrapper.unmount();
  });

  it('router: null forces the History API even with $router installed', async () => {
    const { router, calls } = fakeRouter();
    const { host, wrapper } = setup({ router: null }, {}, { globalRouter: router });
    await flushPromises();
    host.goTo(1);
    await flushPromises();
    expect(calls).toEqual([]);
    expect(query().get('slide')).toBe('2');
    wrapper.unmount();
  });
});

describe('useSurferRoute — a host that arrives later', () => {
  it('syncs once onReady hands the host over', async () => {
    setUrl('/?slide=4');
    const hostRef = shallowRef<ModuleHost | null>(null);
    const App = defineComponent({
      setup() {
        useSurferRoute(hostRef);
        return () =>
          h(
            Surfer,
            {
              slidesPerView: 1,
              spaceBetween: 0,
              onReady: (h2: ModuleHost) => (hostRef.value = h2),
            },
            { default: () => Array.from({ length: 6 }, (_, i) => h(Item, { data: i, key: i })) },
          );
      },
    });
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(hostRef.value!.realIndex.value).toBe(3);
    hostRef.value!.goTo(5, { speed: 0 });
    await flushPromises();
    expect(query().get('slide')).toBe('6');
    wrapper.unmount();
  });
});
