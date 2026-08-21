import { rtlTranslate, type Direction } from '../headless/direction';

/**
 * The raw axis component of the wrapper's computed transform, in DOM space — the port
 * of frozen `utils/getTranslate` (getComputedStyle → DOMMatrixReadOnly → m41/m42).
 *
 * Real browsers resolve a computed transform to `matrix()`/`matrix3d()`; anything else
 * (non-layout DOMs echoing the raw `translate3d(...)` string) is not a live measurement
 * and returns `undefined` so callers can fall back to committed state. The string parse
 * covers DOMs that resolve matrices but lack `DOMMatrixReadOnly`.
 */
export function readWrapperTranslate(
  el: HTMLElement | null,
  direction: Direction,
): number | undefined {
  if (!el || typeof getComputedStyle !== 'function') return undefined;
  const t = getComputedStyle(el).transform;
  if (!t || t === 'none') return undefined;
  const is3d = t.startsWith('matrix3d(');
  if (!is3d && !t.startsWith('matrix(')) return undefined;
  const vertical = direction === 'vertical';
  if (typeof DOMMatrixReadOnly === 'function') {
    const m = new DOMMatrixReadOnly(t);
    return vertical ? m.m42 : m.m41;
  }
  // matrix(a, b, c, d, tx, ty) → tx = [4], ty = [5]; matrix3d → m41 = [12], m42 = [13]
  const vals = t.slice(is3d ? 9 : 7, -1).split(',');
  const raw = parseFloat(vals[is3d ? (vertical ? 13 : 12) : vertical ? 5 : 4] ?? '');
  return Number.isNaN(raw) ? undefined : raw;
}

/**
 * The wrapper's LIVE rendered translate in the engine's canonical sign — the rtl
 * un-mirroring of frozen `getSwiperTranslate` (`if (rtl) currentTranslate = -currentTranslate`;
 * vertical rtl is cosmetic and stays canonical).
 *
 * Callers must skip this under `virtualTranslate`: the wrapper is parked there and the
 * slides carry the movement, so it reads a parseable identity matrix (0) that measures
 * nothing. Both callers guard — see host.getTranslate() and the grab-to-stop pointerdown.
 *
 * This is intentionally NOT `state.translate`: the engine commits the DESTINATION
 * translate the moment a transition starts, and the CSS transition interpolates purely
 * inside the browser. Mid-flight, the strip's visual position exists nowhere in JS
 * state — only in the computed style. At rest the two agree, so callers use this
 * exactly when a transition may be running (grab-to-stop, live getTranslate()).
 */
export function readLiveTranslate(
  el: HTMLElement | null,
  direction: Direction,
  rtl: boolean,
): number | undefined {
  const raw = readWrapperTranslate(el, direction);
  if (raw === undefined) return undefined;
  return rtlTranslate(rtl, direction) ? -raw : raw;
}
