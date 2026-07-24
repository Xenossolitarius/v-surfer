import type { EngineParamsInput } from '../../headless/types';

type Overrides = Partial<EngineParamsInput>;
type OverrideKey = keyof EngineParamsInput;

/** Shallow key+value equality for override maps. */
function shallowEqual(a: Overrides, b: Overrides): boolean {
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  return ak.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

/**
 * Next `paramOverrides` for an effect that owns `ownedKeys`: keep every FOREIGN key
 * already present (e.g. reduced-motion `speed`, changeDirection `direction`), drop the
 * effect's previously-owned keys, then apply `next`. Returns the SAME `prev` reference
 * when the result is shallow-equal, so callers can skip the reactive write.
 */
export function applyEffectOverrides(
  prev: Overrides,
  ownedKeys: readonly OverrideKey[],
  next: Overrides,
): Overrides {
  const merged: Record<string, unknown> = {};
  for (const k of Object.keys(prev)) {
    if (!ownedKeys.includes(k as OverrideKey)) merged[k] = (prev as Record<string, unknown>)[k];
  }
  Object.assign(merged, next);
  const result = merged as Overrides;
  return shallowEqual(prev, result) ? prev : result;
}

/** Remove the effect's own keys (used on unmount), preserving foreign overrides. */
export function clearEffectOverrides(
  prev: Overrides,
  ownedKeys: readonly OverrideKey[],
): Overrides {
  const stripped: Record<string, unknown> = {};
  for (const k of Object.keys(prev)) {
    if (!ownedKeys.includes(k as OverrideKey)) stripped[k] = (prev as Record<string, unknown>)[k];
  }
  return stripped as Overrides;
}
