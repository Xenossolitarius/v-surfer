import { computed, shallowRef, onMounted, onBeforeUnmount, type Ref } from 'vue';

const QUERY = '(prefers-reduced-motion: reduce)';

// ONE MediaQueryList 'change' listener for the whole page, shared by every mounted
// consumer via refcount (a lobby page mounts dozens of Surfers; N listeners on the
// same query are pure overhead). The listener detaches when the last consumer
// unmounts, and the MQL is re-acquired from window.matchMedia on the next 0→1
// transition, so a swapped/mocked matchMedia is picked up cleanly.
let mql: MediaQueryList | undefined;
let consumers = 0;
const prefers = shallowRef(false);
const update = (): void => {
  if (mql) prefers.value = mql.matches;
};

/**
 * Reactive `prefers-reduced-motion: reduce` state, shared across all consumers.
 * SSR-safe: `false` on the server, and `false` in each consumer until that consumer
 * has mounted. The shared value alone is not enough: once the first consumer mounts
 * it may already be true, and a consumer hydrating later (a lazy/async component)
 * would render that into its hydration pass, mismatching the server HTML. So each
 * consumer gates it on its own mount and picks up the real value one tick later.
 * Must be called from a component `setup()`.
 */
export function usePrefersReducedMotion(): Readonly<Ref<boolean>> {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return prefers;
  }
  const mounted = shallowRef(false);
  onMounted(() => {
    mounted.value = true;
    consumers += 1;
    if (consumers === 1) {
      mql = window.matchMedia(QUERY);
      update();
      mql.addEventListener('change', update);
    }
  });
  onBeforeUnmount(() => {
    consumers -= 1;
    if (consumers === 0) {
      mql?.removeEventListener('change', update);
      mql = undefined;
      // Reset so the next cold mount starts from false and corrects post-mount —
      // the exact per-instance semantics this shared ref replaced. Without this a
      // stale value would leak into the first render of a later consumer cohort.
      prefers.value = false;
    }
  });
  return computed(() => mounted.value && prefers.value);
}
