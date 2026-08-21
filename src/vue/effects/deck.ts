import { defineEffectModule } from './base';
import { deckSlideStyle, deckShadows, deckLimit } from '../../headless/effects/deck';
import type { DeckParams } from '../../headless/effects/deck';

const { module, component } = defineEffectModule<DeckParams>({
  name: 'deck',
  defaults: {
    spread: '12%',
    depth: 150,
    limit: 'auto',
    scale: 1,
    opacity: 1,
    shuffle: true,
    slideShadows: true,
  },
  classes: () => ['v-surfer-deck', 'v-surfer-3d'],
  virtualTranslate: (ctx) => !ctx.cssMode,
  paramOverrides: (ctx, p) => {
    const limit = deckLimit(p.limit, ctx.state.slides.length);
    return {
      // The front card is the active slide, so the deck is always centred.
      centeredSlides: true,
      // Under loop, keep the whole visible stack populated either side of the front card.
      loopAdditionalSlides: Math.max(2, limit),
    };
  },
  slideStyle: (slide, ctx, params) => deckSlideStyle(slide, ctx, params),
  shadows: (slide, ctx, params) => (params.slideShadows ? deckShadows(slide, ctx, params) : []),
});

export const EffectDeckModule = module;
export default component; // <KitEffectDeck>
