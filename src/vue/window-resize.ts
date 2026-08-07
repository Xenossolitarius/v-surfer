// ONE window 'resize' listener for the whole page, shared by every subscriber via
// refcount (breakpointsBase 'window' is the default, so every mounted Surfer
// subscribes — N per-instance window listeners would be pure overhead on a page
// with many carousels). The real listener attaches with the first subscriber and
// detaches with the last, mirroring use-prefers-reduced-motion's shared pattern.
const subscribers = new Set<() => void>();
let bound = false;
const dispatch = (): void => {
  // Copy before iterating: a callback may (un)subscribe mid-dispatch (a resize
  // handler unmounting a surfer), and Set iteration must not observe the mutation.
  // oxlint-disable-next-line unicorn/no-useless-spread -- the copy is the point
  for (const cb of [...subscribers]) cb();
};

/** Subscribe `cb` to window resize via the shared page-level listener. Returns an
 * idempotent unsubscribe fn. SSR-safe: a no-op without a `window`. */
export function subscribeWindowResize(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  subscribers.add(cb);
  if (!bound) {
    window.addEventListener('resize', dispatch);
    bound = true;
  }
  return () => {
    if (!subscribers.delete(cb)) return;
    if (subscribers.size === 0 && bound) {
      window.removeEventListener('resize', dispatch);
      bound = false;
    }
  };
}
