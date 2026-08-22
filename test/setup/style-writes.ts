/**
 * Counts inline-style writes by property name, whatever the DOM implementation.
 *
 * Chromium (and happy-dom) resolve CSS properties through a named-property handler rather
 * than accessors on CSSStyleDeclaration.prototype, so the only place to hook is the `style`
 * getter itself. Used by the write-hygiene suites: a repaint-free style write is still a
 * style write, and counting them is deterministic where timing is not.
 */
export interface StyleCounter {
  counts: Record<string, number>;
  reset: () => void;
  restore: () => void;
}

export function installStyleCounter(): StyleCounter {
  const counts: Record<string, number> = {};
  const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'style')!;
  Object.defineProperty(HTMLElement.prototype, 'style', {
    ...desc,
    get(this: HTMLElement) {
      const style = desc.get!.call(this) as CSSStyleDeclaration;
      return new Proxy(style, {
        set(target, key, value) {
          const k = String(key);
          counts[k] = (counts[k] ?? 0) + 1;
          (target as unknown as Record<string, unknown>)[k] = value;
          return true;
        },
        get(target, key) {
          const value = (target as unknown as Record<string, unknown>)[String(key)];
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
  });
  return {
    counts,
    reset: () => {
      for (const k of Object.keys(counts)) delete counts[k];
    },
    restore: () => Object.defineProperty(HTMLElement.prototype, 'style', desc),
  };
}
