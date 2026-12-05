import { describe, it, expect } from 'vitest';
import * as kit from '../../src/vue/index';

const COMPONENTS = [
  'Surfer',
  'Item',
  'Navigation',
  'Pagination',
  'Scrollbar',
  'Keyboard',
  'Mousewheel',
  'Controller',
  'Thumbs',
  'Autoplay',
  'A11y',
  'EffectFade',
  'EffectFlip',
  'EffectCoverflow',
  'EffectCreative',
  'EffectCube',
  'EffectCards',
  'EffectDrum',
  'EffectDeck',
  'EffectCylinder',
  'StepThrough',
  'Tween',
  'Spin',
];
const MODULES: [string, string][] = [
  ['NavigationModule', 'navigation'],
  ['PaginationModule', 'pagination'],
  ['ScrollbarModule', 'scrollbar'],
  ['KeyboardModule', 'keyboard'],
  ['MousewheelModule', 'mousewheel'],
  ['ControllerModule', 'controller'],
  ['ThumbsModule', 'thumbs'],
  ['AutoplayModule', 'autoplay'],
  ['A11yModule', 'a11y'],
  ['EffectFadeModule', 'fade'],
  ['EffectFlipModule', 'flip'],
  ['EffectCoverflowModule', 'coverflow'],
  ['EffectCreativeModule', 'creative'],
  ['EffectCubeModule', 'cube'],
  ['EffectCardsModule', 'cards'],
  ['EffectDrumModule', 'drum'],
  ['EffectDeckModule', 'deck'],
  ['EffectCylinderModule', 'cylinder'],
  ['StepThroughModule', 'stepThrough'],
  ['TweenModule', 'tween'],
  ['SpinModule', 'spin'],
];

describe('vue barrel surface', () => {
  it.each(COMPONENTS)('exports the %s component', (name) => {
    expect((kit as Record<string, unknown>)[name]).toBeDefined();
  });

  it.each(MODULES)('exports %s with key "%s"', (exportName, key) => {
    const mod = (kit as Record<string, { key?: string }>)[exportName];
    expect(mod).toBeDefined();
    expect(mod.key).toBe(key);
  });
});
