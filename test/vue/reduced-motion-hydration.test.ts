import { describe, it, expect, afterEach } from 'vitest';
import { createSSRApp, h, type App } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { flushPromises } from '@vue/test-utils';
import Surfer from '../../src/vue/surfer';
import Item from '../../src/vue/item';

// Regression: the OS reduced-motion state is shared by every <Surfer> on the page. The
// first one to mount resolved it to true, so a <Surfer> hydrating LATER (a lazy/async
// section, Nuxt `hydrate-on-visible`) read true in its hydration render and emitted the
// v-surfer-reduced-motion class the server HTML lacks: a class mismatch, which Vue does
// not rectify, leaving that rail without the class for good.

const root = () => ({
  render: () =>
    h(
      Surfer,
      { slidesPerView: 1 },
      { default: () => Array.from({ length: 3 }, (_, i) => h(Item, { data: i, key: i })) },
    ),
});

const original = window.matchMedia;
const apps: App[] = [];
afterEach(() => {
  apps.splice(0).forEach((app) => app.unmount());
  document.body.innerHTML = '';
  window.matchMedia = original;
});

function reduceMotion() {
  window.matchMedia = ((media: string) => ({
    matches: true,
    media,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function hydrate(html: string, warnings: string[]) {
  const el = document.createElement('div');
  el.innerHTML = html;
  document.body.append(el);
  const app = createSSRApp(root());
  app.config.warnHandler = (msg) => warnings.push(msg);
  app.mount(el);
  apps.push(app);
  return el;
}

describe('reducedMotion hydration', () => {
  it('a <Surfer> hydrating after another has mounted matches the server HTML', async () => {
    // Server HTML: rendered before any client mount, as a real server emits it.
    const html = await renderToString(createSSRApp(root()));
    expect(html).not.toContain('v-surfer-reduced-motion');

    reduceMotion();
    const warnings: string[] = [];
    const first = hydrate(html, warnings);
    await flushPromises();
    // The first <Surfer> has resolved the shared state to true by now.
    expect(first.querySelector('.v-surfer')?.classList).toContain('v-surfer-reduced-motion');

    const later = hydrate(html, warnings);
    expect(warnings.filter((w) => w.startsWith('Hydration'))).toEqual([]);

    // ...and it picks the class up right after its own mount.
    await flushPromises();
    expect(later.querySelector('.v-surfer')?.classList).toContain('v-surfer-reduced-motion');
  });
});
