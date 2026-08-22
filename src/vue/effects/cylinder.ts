import { defineEffectModule } from './base';
import {
  cylinderSlideStyle,
  cylinderShadows,
  cylinderRadius,
} from '../../headless/effects/cylinder';
import type { CylinderParams } from '../../headless/effects/cylinder';

const { module, component } = defineEffectModule<CylinderParams>({
  name: 'cylinder',
  defaults: {
    radius: 'auto',
    light: 0,
    shade: 0.75,
    specular: 0.35,
    gloss: 30,
    // Off the light, not on it: a hotspot centred on the light lands square on the front
    // face and washes it. 30° is the reference's own offset.
    highlight: 30,
    tilt: 0,
    hideBackFace: true,
  },
  // The browser's own backface cull follows `hideBackFace`, exactly as the drum's does: a
  // face turned away is never painted whatever opacity it is given, so the stylesheet
  // cannot cull unconditionally or `hideBackFace: false` would do nothing at all.
  classes: (_ctx, p) => [
    'v-surfer-cylinder',
    'v-surfer-3d',
    ...(p.hideBackFace ? ['v-surfer-cylinder-hide-back'] : []),
  ],
  // A canted barrel leans out of its box; the container clips it, so open the window when
  // it needs the room. (The drum derives a fit-scale instead — see its `overflow`.)
  overflow: (_ctx, p) => (p.tilt ? 'visible' : undefined),
  virtualTranslate: (ctx) => !ctx.cssMode,
  paramOverrides: (ctx, p) => {
    // The visible quarter turn either side of the front face is a quarter of the strip
    // each way, so that is what the loop buffer has to keep populated.
    const radius = p.radius === 'auto' ? cylinderRadius(ctx.state.virtualSize) : p.radius;
    const arc = radius > 0 ? Math.ceil(ctx.state.slides.length / 4) : 2;
    return {
      // The front of the barrel is the active slide, so the strip is always centred.
      centeredSlides: true,
      loopAdditionalSlides: Math.max(2, arc),
    };
  },
  slideStyle: (slide, ctx, params) => cylinderSlideStyle(slide, ctx, params),
  shadows: (slide, ctx, params) => cylinderShadows(slide, ctx, params),
});

export const EffectCylinderModule = module;
export default component; // <KitEffectCylinder>
