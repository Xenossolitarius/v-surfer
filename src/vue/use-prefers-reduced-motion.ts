import { shallowRef, onMounted, onBeforeUnmount, type ShallowRef } from 'vue';

const QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Reactive `prefers-reduced-motion: reduce` state. SSR-safe: `false` on the
 * server and on the initial client render (so hydration matches the server
 * output), then updated to the real value after mount and kept in sync via the
 * media query's `change` event. Must be called from a component `setup()`.
 */
export function usePrefersReducedMotion(): ShallowRef<boolean> {
  const prefers = shallowRef(false);
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return prefers;
  }
  const mql = window.matchMedia(QUERY);
  const update = (): void => {
    prefers.value = mql.matches;
  };
  onMounted(() => {
    update();
    mql.addEventListener('change', update);
  });
  onBeforeUnmount(() => mql.removeEventListener('change', update));
  return prefers;
}
