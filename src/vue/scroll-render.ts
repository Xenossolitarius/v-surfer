import type { ComputedSlide, EngineState } from '../headless/types';

/**
 * The snapshot fields a css-mode scroll moves that the <Surfer> render does not draw from in
 * css mode: the browser scrolls the strip itself, so the wrapper carries no transform and no
 * markup follows the position. (`translate` drives the transform outside css mode only.)
 */
const SCROLL_FIELDS: ReadonlySet<string> = new Set([
  'translate',
  'progress',
  'progressLoop',
  'isBeginning',
  'isEnd',
  'snapIndex',
]);

/**
 * Whether `next` draws as `prev` does in css mode: both are css mode and they differ only in
 * the scroll position (SCROLL_FIELDS) and, unless `withProgress`, in the slides' `progress`.
 * Every other field counts, compared one level deep (the engine rebuilds `layout`, `touches`,
 * `virtual` and the slides on every commit), so a field added to the snapshot later renders
 * by default.
 */
export function cssModeDrawsAlike<T>(
  prev: EngineState<T>,
  next: EngineState<T>,
  withProgress: boolean,
): boolean {
  if (!prev.layout.cssMode || !next.layout.cssMode) return false;
  const a = prev as unknown as Record<string, unknown>;
  const b = next as unknown as Record<string, unknown>;
  for (const key in b) {
    if (SCROLL_FIELDS.has(key) || a[key] === b[key]) continue;
    if (key === 'slides') {
      if (!sameSlides(prev.slides, next.slides, withProgress)) return false;
    } else if (!sameFields(a[key], b[key])) {
      return false;
    }
  }
  return true;
}

function sameSlides<T>(
  a: readonly ComputedSlide<T>[],
  b: readonly ComputedSlide<T>[],
  withProgress: boolean,
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < b.length; i += 1) {
    const x = a[i] as unknown as Record<string, unknown>;
    const y = b[i] as unknown as Record<string, unknown>;
    for (const key in y) {
      if (key === 'progress' && !withProgress) continue;
      if (x[key] !== y[key]) return false;
    }
  }
  return true;
}

/** Two plain objects with the same keys and the same values. Anything else is different. */
function sameFields(x: unknown, y: unknown): boolean {
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
  if (Array.isArray(x) || Array.isArray(y)) return false;
  const a = x as Record<string, unknown>;
  const b = y as Record<string, unknown>;
  let keys = 0;
  for (const key in b) {
    if (a[key] !== b[key]) return false;
    keys += 1;
  }
  for (const _ in a) keys -= 1;
  return keys === 0;
}
