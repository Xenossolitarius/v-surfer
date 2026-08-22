import { defineComponent, onMounted, onBeforeUnmount, watch } from 'vue';
import {
  defineSurferModule,
  injectHost,
  type EffectOverflow,
  type ModuleDef,
} from '../module-host';
import type { ComputedSlide, EngineParamsInput } from '../../headless/types';
import { ensureShadow, removeShadows } from './shadow';
import { applyEffectOverrides, clearEffectOverrides } from './effect-overrides';

export interface EffectCtx {
  axis: 'horizontal' | 'vertical';
  rtl: boolean;
  cssMode: boolean;
  state: import('../../headless/types').EngineState<unknown>;
  containerSize: number;
  crossSize: number;
  /**
   * The engine's resolved `spaceBetween` in px. An effect that has to cover the ground
   * between two slides needs it — the drum's barrel is only see-through because the faces
   * stop touching.
   */
  gap: number;
  /**
   * The container's CSS `perspective` in px, or Infinity when it has none. 3D effects that
   * have to fit their geometry inside the window need it: perspective magnifies whatever
   * leans toward the camera, so the projected extent is not the geometric one.
   */
  perspective: number;
}

export interface SlideStyle {
  transform?: string;
  opacity?: number | string;
  zIndex?: number;
  transformOrigin?: string;
  /**
   * Where this slide sits, in degrees, on a CLOSED path the effect lays its slides around
   * — the drum's cylinder. Effects that place slides on an open path leave it unset.
   *
   * A closed path has a seam: the slide furthest from the front leaves one end of the path
   * and re-appears at the other. That is a jump, not motion, and animating it sweeps the
   * slide the long way round — straight across the front of the drum. Reporting the angle
   * here lets the runner spot that crossing and skip the transition for it.
   */
  seamAngle?: number;
}

export interface ShadowSpec {
  className: string;
  opacity: number;
  /**
   * Inline style for the shadow element, for a spec whose box is not the slide's own —
   * the drum's barrel panels overhang into the gaps either side. Applied verbatim; the
   * same keys must be passed on every apply, since nothing clears a stale one.
   */
  style?: Record<string, string>;
}

// oxlint-disable-next-line typescript/no-explicit-any -- descriptor params are generic; narrowed at usage site
export interface EffectDescriptor<P extends object = Record<string, any>> {
  name: string;
  defaults: P;
  classes: (ctx: EffectCtx, params: P) => string[];
  virtualTranslate: (ctx: EffectCtx, params: P) => boolean;
  paramOverrides: (ctx: EffectCtx, params: P) => Partial<EngineParamsInput>;
  slideStyle: (slide: ComputedSlide<unknown>, ctx: EffectCtx, params: P) => SlideStyle;
  /**
   * Container `overflow` this effect needs, or undefined to leave the default clip alone.
   * The container's overflow is inline, so this seam is the only way an effect can open its
   * box — a stylesheet rule loses to the inline style.
   */
  overflow?: (ctx: EffectCtx, params: P) => EffectOverflow | undefined;
  shadows?: (slide: ComputedSlide<unknown>, ctx: EffectCtx, params: P) => ShadowSpec[];
}

export interface EffectModuleResult {
  module: ModuleDef;
  component: ReturnType<typeof defineComponent>;
}

/**
 * The container's perspective in px. Falls back to the kit's own `.v-surfer-3d` value when
 * the computed style is unavailable (SSR, or a test env with no stylesheet), since assuming
 * no perspective would under-reserve space for anything leaning toward the camera.
 */
const KIT_PERSPECTIVE = 1200;

/**
 * A quarter turn: both the jump a seam crossing makes and the point past which a face is
 * edge-on to the viewer. See `crossedSeam`.
 */
const QUARTER_TURN_DEG = 90;

/**
 * Whether a slide left one end of its closed path and came back at the other, rather than
 * moving along it. Both ends of the crossing have to be past the quarter turn — beyond
 * there a face is edge-on or turned away, so skipping its transition can never freeze a
 * movement the viewer could see, only a jump they should not.
 */
function crossedSeam(from: number, to: number): boolean {
  return (
    Math.abs(to - from) > QUARTER_TURN_DEG &&
    Math.abs(from) >= QUARTER_TURN_DEG &&
    Math.abs(to) >= QUARTER_TURN_DEG
  );
}

export function readPerspective(el: HTMLElement | null): number {
  if (!el || typeof getComputedStyle !== 'function') return KIT_PERSPECTIVE;
  const raw = getComputedStyle(el).perspective;
  if (raw === 'none') return Number.POSITIVE_INFINITY;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : KIT_PERSPECTIVE;
}

export function defineEffectModule<P extends object>(
  descriptor: EffectDescriptor<P>,
): EffectModuleResult {
  // Config-only module — carries typed host.config[name]
  // oxlint-disable-next-line typescript/no-explicit-any -- partial P config stored in generic module config
  const module = defineSurferModule<Partial<P>>()(descriptor.name);

  const component = defineComponent({
    name: `SurferEffect_${descriptor.name}`,

    setup() {
      const host = injectHost();

      const buildCtx = (): EffectCtx => {
        const s = host.state.value;
        const layout = s.layout;
        const containerEl = host.containerEl.value;
        const isVertical = layout.direction === 'vertical';
        return {
          axis: layout.direction,
          rtl: layout.rtl,
          cssMode: layout.cssMode,
          state: s,
          containerSize: containerEl
            ? isVertical
              ? containerEl.clientHeight
              : containerEl.clientWidth
            : 0,
          crossSize: containerEl
            ? isVertical
              ? containerEl.clientWidth
              : containerEl.clientHeight
            : 0,
          gap: host.engine.params.spaceBetween,
          perspective: readPerspective(containerEl),
        };
      };

      const resolveParams = (): P => {
        // oxlint-disable-next-line typescript/no-explicit-any -- config is untyped at runtime
        const configEntry = (host.config as Record<string, any>)[descriptor.name] as
          | Partial<P>
          | undefined;
        return { ...descriptor.defaults, ...configEntry };
      };

      // Keys this effect currently owns in host.paramOverrides — so re-publish/unmount
      // touch only these and preserve foreign overrides (reduced-motion speed, direction).
      let effectOwnedKeys: (keyof EngineParamsInput)[] = [];

      // Each slide's last position on the effect's closed path, to catch a seam crossing.
      // Keyed by element, so it follows the slide through a loop rotation. The engine
      // snapshot it came from is kept too: apply() runs more than once per commit (the
      // state and slideEls watchers both drive it), and without it the second run would
      // compare an angle against itself, find no crossing, and undo the first run's work.
      const lastSeam = new WeakMap<
        HTMLElement,
        { angle: number; snapshot: unknown; crossed: boolean }
      >();

      // Publish effectClasses, virtualTranslate, paramOverrides — guarded to avoid
      // unnecessary shallowRef writes that would re-trigger watchers in a loop.
      const publishEffect = (): void => {
        const ctx = buildCtx();
        const params = resolveParams();

        const nextClasses = descriptor.classes(ctx, params);
        // Shallow array comparison to avoid spurious writes
        const prevClasses = host.effectClasses.value;
        if (
          prevClasses.length !== nextClasses.length ||
          prevClasses.some((c, i) => c !== nextClasses[i])
        ) {
          host.effectClasses.value = nextClasses;
        }

        const nextVt = descriptor.virtualTranslate(ctx, params);
        if (host.virtualTranslate.value !== nextVt) {
          host.virtualTranslate.value = nextVt;
        }

        const nextOverflow = descriptor.overflow?.(ctx, params) ?? null;
        if (host.effectOverflow.value !== nextOverflow) {
          host.effectOverflow.value = nextOverflow;
        }

        const nextOverrides = descriptor.paramOverrides(ctx, params);
        // Merge our own keys over any FOREIGN overrides already present (reduced-motion
        // `speed`, changeDirection `direction`, …) so they survive while this effect is
        // active. applyEffectOverrides returns the same ref when nothing changed.
        const mergedOverrides = applyEffectOverrides(
          host.paramOverrides.value,
          effectOwnedKeys,
          nextOverrides,
        );
        if (mergedOverrides !== host.paramOverrides.value) {
          host.paramOverrides.value = mergedOverrides;
        }
        effectOwnedKeys = Object.keys(nextOverrides) as (keyof EngineParamsInput)[];
      };

      const apply = (): void => {
        const ctx = buildCtx();
        const params = resolveParams();
        const slideEls = host.slideEls.value;
        const slides = host.state.value.slides;

        for (let i = 0; i < slideEls.length; i++) {
          const el = slideEls[i];
          const slide = slides[i];
          if (!el || !slide) continue;

          const style = descriptor.slideStyle(slide, ctx, params);

          // Imperative DOM writes — do NOT mutate any reactive state (no shallowRef writes)
          if (style.transform !== undefined) el.style.transform = style.transform;
          if (style.opacity !== undefined) el.style.opacity = String(style.opacity);
          if (style.zIndex !== undefined) el.style.zIndex = String(style.zIndex);
          if (style.transformOrigin !== undefined) el.style.transformOrigin = style.transformOrigin;

          // Propagate the engine's transition duration to the per-slide transform/opacity so a
          // programmatic move animates (frozen does this via setTransition). The engine reports 0
          // during drag (instant follow) and `speed` on snap/next, so this is correct as-is.
          let duration = ctx.state.transitionDuration;
          if (style.seamAngle !== undefined) {
            const previous = lastSeam.get(el);
            // A slide crossing the path's seam has to arrive instantly, the way it already
            // does mid-drag (where the engine reports 0). Animating the crossing sweeps it
            // the long way round the drum, in full view.
            let crossed: boolean;
            if (previous !== undefined && previous.snapshot === ctx.state) {
              crossed = previous.crossed; // same commit, re-applied — keep the verdict
            } else {
              crossed = previous !== undefined && crossedSeam(previous.angle, style.seamAngle);
              lastSeam.set(el, { angle: style.seamAngle, snapshot: ctx.state, crossed });
            }
            if (crossed) duration = 0;
          }
          // Frame-driven (the tween module): each frame's position IS the animation, so a
          // CSS duration here would interpolate between frames and lag a step behind.
          if (host.transitionOwner.value) duration = 0;
          const durationMs = `${duration}ms`;
          // The engine's curve travels with its duration. '' hands it back to the
          // stylesheet, so an unset `easing` leaves each effect's own CSS in charge.
          const timing = ctx.state.transitionTimingFunction;
          el.style.transitionDuration = durationMs;
          el.style.transitionTimingFunction = timing;

          if (descriptor.shadows) {
            const specs = descriptor.shadows(slide, ctx, params);

            // Remove shadow children not in the current spec list
            el.querySelectorAll('[class*="v-surfer-slide-shadow"]').forEach((child) => {
              const matchesASpec = specs.some((spec) => {
                const classes = spec.className.split(' ').filter(Boolean);
                return classes.every((c) => child.classList.contains(c));
              });
              if (!matchesASpec) child.remove();
            });

            // Ensure each spec shadow exists with correct opacity
            for (const spec of specs) {
              const shadowEl = ensureShadow(el, spec.className);
              shadowEl.style.opacity = String(spec.opacity);
              if (spec.style) {
                for (const [prop, value] of Object.entries(spec.style)) {
                  shadowEl.style.setProperty(
                    prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`),
                    value,
                  );
                }
              }
              shadowEl.style.transitionDuration = durationMs;
              shadowEl.style.transitionTimingFunction = timing;
            }
          } else {
            // No shadows descriptor — remove any leftover effect shadows
            removeShadows(el, '[class*="v-surfer-slide-shadow"]');
          }
        }
      };

      onMounted(() => {
        publishEffect();
        apply();
      });

      onBeforeUnmount(() => {
        host.effectClasses.value = [];
        host.virtualTranslate.value = false;
        host.effectOverflow.value = null;
        host.paramOverrides.value = clearEffectOverrides(
          host.paramOverrides.value,
          effectOwnedKeys,
        );
        effectOwnedKeys = [];

        // Clear per-slide imperative styles and shadow children injected by apply().
        // Vue does not manage these (they are written directly to the DOM), so nothing
        // else clears them when the effect component unmounts.
        for (const el of host.slideEls.value) {
          if (!el) continue;
          el.style.transform = '';
          el.style.opacity = '';
          el.style.zIndex = '';
          el.style.transformOrigin = '';
          el.style.transitionDuration = '';
          el.style.transitionTimingFunction = '';
          removeShadows(el, '[class*="v-surfer-slide-shadow"]');
        }
      });

      // Re-publish and re-apply when engine state changes (slide positions, active index, etc.)
      // Using { flush: 'post' } to run after Vue has finished updating the DOM.
      watch(
        host.state,
        () => {
          publishEffect();
          apply();
        },
        { flush: 'post' },
      );

      // Re-apply when slide DOM elements change (e.g. after virtual scroll update)
      watch(
        host.slideEls,
        () => {
          apply();
        },
        { flush: 'post' },
      );

      return () => null;
    },
  });

  return { module, component };
}
