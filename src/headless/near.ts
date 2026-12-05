/** The layout positions that count as "near" — see {@link nearWindow}. */
export interface NearWindow {
  from: number;
  to: number;
  count: number;
  loop: boolean;
}

export interface NearInput {
  /** Every slide in layout order (all of them, not a virtual window's subset). */
  slides: readonly { isVisible: boolean }[];
  activeIndex: number;
  slidesPerView: number | 'auto';
  centeredSlides: boolean;
  loop: boolean;
  /** How many slides past the visible ones still count, on each side. */
  range: number;
}

/**
 * The span of layout positions within `range` slides of the visible ones. Before the
 * container is measured nothing is visible yet (SSR, first paint), so the slides that
 * `slidesPerView` would show around `activeIndex` stand in for them: a server render can
 * already emit what is about to be on screen. Under `loop` the span wraps around, so
 * {@link isNearIndex} measures distance around the ring.
 */
export function nearWindow(input: NearInput): NearWindow {
  const { slides, activeIndex, slidesPerView, centeredSlides, loop } = input;
  const range = Math.max(0, Math.floor(input.range));
  let first = -1;
  let last = -1;
  for (let i = 0; i < slides.length; i += 1) {
    if (!slides[i]!.isVisible) continue;
    if (first < 0) first = i;
    last = i;
  }
  if (first < 0) {
    const perView = typeof slidesPerView === 'number' ? Math.max(1, slidesPerView) : 1;
    if (centeredSlides) {
      const side = Math.ceil((perView - 1) / 2);
      first = activeIndex - side;
      last = activeIndex + side;
    } else {
      first = activeIndex;
      last = activeIndex + Math.ceil(perView) - 1;
    }
  }
  return { from: first - range, to: last + range, count: slides.length, loop };
}

/** Whether layout position `index` falls inside the window (around the ring under loop). */
export function isNearIndex(window: NearWindow, index: number): boolean {
  const { from, to, count, loop } = window;
  if (index >= from && index <= to) return true;
  if (!loop || count === 0) return false;
  const before = index - count;
  const after = index + count;
  return (before >= from && before <= to) || (after >= from && after <= to);
}
