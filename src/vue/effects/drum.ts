import { defineEffectModule } from './base';
import { drumSlideStyle, drumShadows, drumRotate } from '../../headless/effects/drum';
import type { DrumParams } from '../../headless/effects/drum';

const { module, component } = defineEffectModule<DrumParams>({
  name: 'drum',
  defaults: {
    rotate: 'auto',
    tilt: 0,
    overflow: 'fit',
    radius: 'auto',
    opacity: 0.5,
    hideBackFace: true,
    slideShadows: true,
    body: 'auto',
  },
  // The browser's own backface cull has to follow `hideBackFace`: a face turned away is
  // never painted, however much opacity it is given, so the stylesheet cannot cull
  // unconditionally or `hideBackFace: false` would do nothing at all.
  classes: (_ctx, p) => [
    'v-surfer-drum',
    'v-surfer-3d',
    ...(p.hideBackFace ? ['v-surfer-drum-hide-back'] : []),
  ],
  // A leaning drum only needs the box opened when it is not shrinking to fit inside it.
  overflow: (_ctx, p) => (p.overflow === 'spill' && p.tilt ? 'visible' : undefined),
  virtualTranslate: (ctx) => !ctx.cssMode,
  paramOverrides: (ctx, p) => {
    const rotate = drumRotate(p.rotate, ctx.state.slides.length);
    return {
      // The front face is the active slide, so the drum is always centred.
      centeredSlides: true,
      // Under loop, keep the visible quarter turn either side of the front face populated.
      loopAdditionalSlides: rotate > 0 ? Math.max(2, Math.ceil(90 / rotate)) : 2,
    };
  },
  slideStyle: (slide, ctx, params) => drumSlideStyle(slide, ctx, params),
  // Not gated on slideShadows: the same call also paints the barrel, which is not a
  // shadow and has to survive `slideShadows: false`. drumShadows applies the gate itself.
  shadows: (slide, ctx, params) => drumShadows(slide, ctx, params),
});

export const EffectDrumModule = module;
export default component; // <KitEffectDrum>
