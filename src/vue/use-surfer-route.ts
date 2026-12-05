import {
  getCurrentInstance,
  getCurrentScope,
  onScopeDispose,
  toRaw,
  toValue,
  watch,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue';
import type { ModuleHost } from './module-host';

/** A query value as vue-router reads (string, null, or a repeated key's list) and writes it. */
export type SurferQueryValue = string | null | undefined | (string | null)[];

/** A route location as useSurferRoute reads and writes it: vue-router's, cut down to two fields. */
export interface SurferRouteLocation {
  query: Record<string, SurferQueryValue>;
  hash: string;
}

/** The slice of a vue-router instance that useSurferRoute uses. Any router of this shape works. */
export interface SurferRouter {
  currentRoute: Readonly<Ref<SurferRouteLocation>>;
  replace(to: SurferRouteLocation): unknown;
  push(to: SurferRouteLocation): unknown;
}

export interface SurferRouteOptions {
  /** The query parameter holding the slide, in `'query'` mode. Default `'slide'`. */
  param?: string;
  /** `'query'` keeps the slide in `?slide=3`; `'hash'` makes the whole fragment the slide, `#3`. */
  mode?: 'query' | 'hash';
  /**
   * `'replace'` (default) rewrites the current history entry; `'push'` adds one per slide,
   * so the browser's Back button steps back through the slides.
   */
  history?: 'replace' | 'push';
  /**
   * What each real slide is called in the URL, in slide order (`['intro', 'pricing', …]`).
   * May be a ref or a getter. Default: 1-based numbers.
   */
  keys?: MaybeRefOrGetter<readonly string[] | undefined>;
  /**
   * The router to go through. Default: the app's vue-router (`$router`) when one is installed,
   * otherwise the History API. `null` forces the History API.
   */
  router?: SurferRouter | null;
}

export interface SurferRoute {
  /**
   * The slide the URL named when the composable ran, 0 when it named none. Through a router
   * (Nuxt included) it is read on the server as well, so passing it to `<Surfer
   * :initial-slide>` makes the server render start on that slide. With no router it is always
   * 0, and the slide is applied right after mount: the server cannot see the URL, so starting
   * anywhere else would not match the server's markup.
   */
  initialSlide: number;
}

/**
 * Keeps a surfer's active slide in the URL: moving the surfer updates the URL, and a URL
 * change (Back/Forward, a link, an edited hash) moves the surfer. Covers what frozen's
 * HashNavigation and History modules did, through vue-router when the app has one.
 *
 * `host` may arrive later (a ref filled by `onReady`); syncing starts once it has slides.
 * The URL is written only when the slide changes, so loading a page never rewrites it.
 */
export function useSurferRoute(
  host: MaybeRefOrGetter<ModuleHost | null | undefined>,
  options: SurferRouteOptions = {},
): SurferRoute {
  const param = options.param ?? 'slide';
  const mode = options.mode ?? 'query';
  const push = options.history === 'push';
  const router =
    options.router === undefined
      ? ((getCurrentInstance()?.appContext.config.globalProperties.$router as
          | SurferRouter
          | undefined) ?? null)
      : options.router;
  const hasWindow = typeof window !== 'undefined';

  const keyOf = (realIndex: number): string =>
    toValue(options.keys)?.[realIndex] ?? String(realIndex + 1);

  /** The real index a URL value names; undefined when it names no slide. */
  const indexOf = (key: string): number | undefined => {
    const keys = toValue(options.keys);
    if (keys) {
      const i = keys.indexOf(key);
      return i < 0 ? undefined : i;
    }
    return /^[1-9]\d*$/.test(key) ? Number(key) - 1 : undefined;
  };

  /** The slide's value in the current URL; null when the URL holds none. */
  const readKey = (): string | null => {
    if (router) {
      const route = router.currentRoute.value;
      if (mode === 'hash') return route.hash.length > 1 ? route.hash.slice(1) : null;
      const value = route.query[param];
      const first = Array.isArray(value) ? value[0] : value;
      return typeof first === 'string' && first !== '' ? first : null;
    }
    if (!hasWindow) return null;
    if (mode === 'query') return new URLSearchParams(window.location.search).get(param) || null;
    const raw = window.location.hash.slice(1);
    if (!raw) return null;
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw; // a malformed escape: take it as written
    }
  };

  const writeKey = (key: string): void => {
    if (router) {
      const route = router.currentRoute.value;
      const to: SurferRouteLocation =
        mode === 'hash'
          ? { query: route.query, hash: `#${key}` }
          : { query: { ...route.query, [param]: key }, hash: route.hash };
      if (push) void router.push(to);
      else void router.replace(to);
      return;
    }
    if (!hasWindow) return;
    const url = new URL(window.location.href);
    if (mode === 'hash') url.hash = encodeURIComponent(key);
    else url.searchParams.set(param, key);
    // Keep history.state: another history owner on the page may have stored its own there.
    if (push) window.history.pushState(window.history.state, '', url.href);
    else window.history.replaceState(window.history.state, '', url.href);
  };

  // The host once it is usable: present (unwrapped from any reactive proxy, which would
  // auto-unwrap its refs) and holding slides, so an index can be resolved against it.
  const ready = (): ModuleHost | null => {
    const h = toRaw(toValue(host) ?? null);
    return h && h.count.value > 0 ? h : null;
  };

  const moveTo = (realIndex: number, opts?: { speed: number }): void => {
    const h = ready();
    if (!h || realIndex >= h.count.value || h.realIndex.value === realIndex) return;
    if (h.state.value.layout.loop) h.slideToLoop(realIndex, opts);
    else h.goTo(realIndex, opts);
  };

  /** Follow the URL. A URL without the slide means the first one, except on first load. */
  const followUrl = (initial: boolean): void => {
    const key = readKey();
    if (key === null) {
      if (!initial) moveTo(0);
      return;
    }
    const index = indexOf(key);
    if (index !== undefined) moveTo(index, initial ? { speed: 0 } : undefined);
  };

  const initialKey = router ? readKey() : null;
  const initialSlide = (initialKey !== null ? indexOf(initialKey) : undefined) ?? 0;

  // First contact: jump (no transition) to the slide the URL names.
  watch(
    () => ready(),
    (h, previous) => {
      if (h && h !== previous) followUrl(true);
    },
    { immediate: true },
  );

  // The surfer moved: write it to the URL (not on the first reading, so a page load never
  // rewrites the URL, and not when the URL already says so, which is how a URL-driven move
  // ends).
  watch(
    () => ready()?.realIndex.value,
    (ri, previous) => {
      if (ri === undefined || previous === undefined) return;
      const key = keyOf(ri);
      if (readKey() !== key) writeKey(key);
    },
  );

  // The URL moved: follow it.
  if (router) {
    watch(readKey, () => followUrl(false));
  } else if (hasWindow) {
    const onUrlChange = (): void => followUrl(false);
    window.addEventListener('popstate', onUrlChange);
    window.addEventListener('hashchange', onUrlChange);
    if (getCurrentScope()) {
      onScopeDispose(() => {
        window.removeEventListener('popstate', onUrlChange);
        window.removeEventListener('hashchange', onUrlChange);
      });
    }
  }

  return { initialSlide };
}
