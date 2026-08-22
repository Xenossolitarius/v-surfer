import { describe, it, expect } from 'vitest';
import {
  deckLimit,
  deckSlideStyle,
  deckStep,
  deckShadows,
} from '../../../src/headless/effects/deck';

/**
 * The FEG hero deck: a 1080-wide window, six cards 864 wide (80%), all stacked on the
 * centre. A card is centred at (1080 - 864) / 2 = 108, so lead = 108 - slide.offset.
 */
const SLIDE_COUNT = 6;

const ctx = (over: Record<string, unknown> = {}) => ({
  axis: 'horizontal' as const,
  rtl: false,
  cssMode: false,
  state: {
    translate: 0,
    animating: false,
    activeIndex: 0,
    slidesGrid: Array.from({ length: SLIDE_COUNT }, (_, i) => i * 864),
    slidesSizesGrid: Array.from({ length: SLIDE_COUNT }, () => 864),
    slides: Array.from({ length: SLIDE_COUNT }, (_, i) => i),
  } as any,
  containerSize: 1080,
  crossSize: 300,
  gap: 0,
  perspective: 1200,
  ...over,
});

const slide = (index: number, progress: number) =>
  ({ index, offset: index * 864, size: 864, progress }) as any;

const params = {
  spread: '12%' as number | string,
  depth: 150,
  limit: 'auto' as number | 'auto',
  scale: 1,
  opacity: 1,
  shuffle: true,
  slideShadows: true,
};

describe('deckLimit', () => {
  it('stacks half the list either side of the front card when auto', () => {
    // six cards → two deep each side, the sixth wrapping round to the far edge
    expect(deckLimit('auto', 6)).toBe(2);
    expect(deckLimit('auto', 5)).toBe(2);
    expect(deckLimit('auto', 4)).toBe(1);
    expect(deckLimit('auto', 3)).toBe(1);
  });

  it('never collapses to zero, however short the list', () => {
    expect(deckLimit('auto', 2)).toBe(1);
    expect(deckLimit('auto', 1)).toBe(1);
    expect(deckLimit('auto', 0)).toBe(1);
  });

  it('passes an explicit depth straight through', () => {
    expect(deckLimit(3, 20)).toBe(3);
  });
});

describe('deckStep', () => {
  it('is zero for the front card', () => {
    expect(deckStep(0, 6, 2)).toBe(0);
  });

  it('reads a card ahead of the front one as a positive step', () => {
    // progress is negative for slides still to come; the deck fans those to the right
    expect(deckStep(-1, 6, 2)).toBe(1);
    expect(deckStep(1, 6, 2)).toBe(-1);
  });

  it('wraps over the list, so the far card fans out on the nearer side', () => {
    // four cards ahead of six is two cards behind — it belongs on the left, not stacked
    // five deep on the right
    expect(deckStep(-4, 6, 2)).toBe(-2);
    expect(deckStep(4, 6, 2)).toBe(2);
  });

  it('clamps to the stack depth, so deep cards pile up rather than fly off', () => {
    expect(deckStep(-3, 8, 2)).toBe(2);
    expect(deckStep(3, 8, 2)).toBe(-2);
  });
});

describe('deckSlideStyle — geometry', () => {
  it('lands the front card centred, flat and unscaled', () => {
    const s = deckSlideStyle(slide(0, 0), ctx(), params);
    expect(s.transform).toBe('translate3d(calc(108px + (12% * 0)), 0px, 0px)');
    expect(s.opacity).toBe(1);
  });

  it('fans the next card out and back by one step', () => {
    // lead = 108 - 864 = -756, one step ahead → +12% across, 150px back
    const s = deckSlideStyle(slide(1, -1), ctx(), params);
    expect(s.transform).toBe('translate3d(calc(-756px + (12% * 1)), 0px, -150px)');
  });

  it('fans the previous card the other way, at the same depth', () => {
    const s = deckSlideStyle(slide(1, 1), ctx(), params);
    expect(s.transform).toBe('translate3d(calc(-756px + (12% * -1)), 0px, -150px)');
  });

  it('takes a plain number as pixels', () => {
    const s = deckSlideStyle(slide(0, -1), ctx(), { ...params, spread: 40 });
    expect(s.transform).toBe('translate3d(calc(108px + (40px * 1)), 0px, -150px)');
  });

  it('spreads along the cross axis when the slider is vertical', () => {
    const s = deckSlideStyle(slide(0, -1), ctx({ axis: 'vertical' }), params);
    expect(s.transform).toBe('translate3d(0px, calc(108px + (12% * 1)), -150px)');
  });

  it('mirrors the fan under rtl', () => {
    const s = deckSlideStyle(slide(0, -1), ctx({ rtl: true }), params);
    expect(s.transform).toBe('translate3d(calc(108px + (12% * -1)), 0px, -150px)');
  });

  it('adds the live wrapper translate back in under cssMode', () => {
    const c = ctx({ cssMode: true, state: { ...ctx().state, translate: -200 } });
    const s = deckSlideStyle(slide(1, -1), c, params);
    // lead = 108 - 864 - (-200) = -556
    expect(s.transform).toContain('calc(-556px');
  });

  it('shrinks each step when a scale is asked for', () => {
    const s = deckSlideStyle(slide(0, -2), ctx(), { ...params, scale: 0.9 });
    // two steps deep → 1 - (1 - 0.9) * 2
    expect(s.transform).toContain('scale(0.8)');
  });

  it('emits no scale at all when the cards keep their size', () => {
    expect(deckSlideStyle(slide(0, -2), ctx(), params).transform).not.toContain('scale');
  });

  it('fades toward the opacity floor at the back of the stack', () => {
    const dim = { ...params, opacity: 0.4 };
    expect(deckSlideStyle(slide(0, 0), ctx(), dim).opacity).toBe(1);
    expect(deckSlideStyle(slide(0, -2), ctx(), dim).opacity).toBe(0.4);
    expect(deckSlideStyle(slide(0, -1), ctx(), dim).opacity).toBe(0.7);
  });

  it('reports its place on the ring, so the wrap is not animated across the fan', () => {
    // a sixth of the ring per card
    expect(deckSlideStyle(slide(0, -1), ctx(), params).seamAngle).toBe(60);
    expect(deckSlideStyle(slide(0, 3), ctx(), params).seamAngle).toBe(180);
  });
});

describe('deckSlideStyle — paint order', () => {
  it('stacks the front card above its neighbours, and those above the ones behind them', () => {
    const z = (progress: number) => deckSlideStyle(slide(0, progress), ctx(), params).zIndex!;
    expect(z(0)).toBeGreaterThan(z(-1));
    expect(z(-1)).toBeGreaterThan(z(-2));
    expect(z(-1)).toBe(z(1)); // symmetric: same depth either side
  });

  it('sends the arriving card behind the stack while the move is in flight', () => {
    // The point of the effect: the card being promoted travels BEHIND the others and only
    // takes the front once it lands. Painting it in front at the start of the move makes it
    // cut straight through the cards it is passing.
    const moving = ctx({ state: { ...ctx().state, animating: true, activeIndex: 0 } });
    const arriving = deckSlideStyle(slide(0, 0), moving, params);
    const passing = deckSlideStyle(slide(1, -1), moving, params);
    expect(arriving.zIndex).toBeLessThan(passing.zIndex!);
  });

  it('gives the front card the top of the stack once the move settles', () => {
    const settled = ctx({ state: { ...ctx().state, animating: false } });
    const front = deckSlideStyle(slide(0, 0), settled, params);
    const neighbour = deckSlideStyle(slide(1, -1), settled, params);
    expect(front.zIndex).toBeGreaterThan(neighbour.zIndex!);
  });

  it('keeps the front card on top mid-flight when the shuffle is off', () => {
    const moving = ctx({ state: { ...ctx().state, animating: true } });
    const flat = { ...params, shuffle: false };
    expect(deckSlideStyle(slide(0, 0), moving, flat).zIndex).toBeGreaterThan(
      deckSlideStyle(slide(1, -1), moving, flat).zIndex!,
    );
  });
});

describe('deckShadows', () => {
  it('darkens a card further back in the stack', () => {
    const [shadow] = deckShadows(slide(0, -2), ctx(), params);
    expect(shadow!.className).toContain('v-surfer-slide-shadow-deck');
    expect(shadow!.opacity).toBeGreaterThan(0);
  });

  it('leaves the front card clean', () => {
    const [shadow] = deckShadows(slide(0, 0), ctx(), params);
    expect(shadow!.opacity).toBe(0);
  });
});
