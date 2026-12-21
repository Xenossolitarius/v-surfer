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

const CAPITALS = /[A-Z]/g;
const kebabChar = (c: string): string => `-${c.toLowerCase()}`;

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

      // Last inline value this effect wrote to each element, per property. A commit
      // recomputes every slide's transform — that is the work — but the transition
      // properties beside it hold the same string for a whole drag, and a repaint-free
      // style write is still a style write: for a 60-slide coverflow one drag cost ~29k
      // redundant ones. Keyed by element so it survives a loop rotation, and every write
      // (the teardown clears included) goes through `put`, so the cache cannot go stale.
      // Safe because these six properties have exactly one writer: this module.
      const written = new WeakMap<HTMLElement, Record<string, string>>();

      // Each slide's shadow elements as the last full lookup left them: the spec class names
      // they answer to, and the element found or made for each spec. While the slide's spec
      // list is unchanged and nothing has changed inside the slide since (see `observer`), the
      // lookup would remove nothing and find these same elements, so its two subtree queries
      // are skipped. Keyed by element, like `written`.
      const shadowsOf = new WeakMap<HTMLElement, { key: string; els: HTMLElement[] }>();

      // Changes made inside the slides by anyone else since apply() last looked: nodes added or
      // removed, and class changes, anywhere in a slide's subtree. Those are all apply() reads
      // there (it finds the shadows by class). A slide with any is looked up afresh, and the run
      // it lands in is never skipped (see `applied`). The effect's own writes are styles, which
      // are not observed, and the nodes it adds or removes itself are dropped at the end of
      // apply(). Made on mount, where apply() first runs; without it nothing is reused.
      let observer: MutationObserver | undefined;
      const observed = new WeakSet<Node>();
      let slidesTouched = false;
      const takeChanges = (records: MutationRecord[]): void => {
        for (const record of records) {
          slidesTouched = true;
          for (let node: Node | null = record.target; node !== null; node = node.parentNode) {
            if (observed.has(node)) {
              shadowsOf.delete(node as HTMLElement);
              break;
            }
          }
        }
      };
      const observe = (el: HTMLElement): void => {
        if (observer === undefined || observed.has(el)) return;
        observed.add(el);
        observer.observe(el, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['class'],
        });
      };
      type OwnedProp =
        | 'transform'
        | 'opacity'
        | 'zIndex'
        | 'transformOrigin'
        | 'transitionDuration'
        | 'transitionTimingFunction';
      const put = (el: HTMLElement, prop: OwnedProp, value: string): void => {
        let last = written.get(el);
        if (last === undefined) {
          last = {};
          written.set(el, last);
        }
        if (last[prop] === value) return;
        last[prop] = value;
        el.style[prop] = value;
      };
      // Same idea for the custom properties a descriptor asks for by name (the drum's
      // barrel box), which go through setProperty rather than a typed field.
      const putCustom = (el: HTMLElement, prop: string, value: string): void => {
        let last = written.get(el);
        if (last === undefined) {
          last = {};
          written.set(el, last);
        }
        if (last[prop] === value) return;
        last[prop] = value;
        el.style.setProperty(prop, value);
      };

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

      // The inputs of the last apply(). <Surfer> hands slideEls a new array after every
      // render, so both watchers below run for every commit, almost always with the same
      // elements: the slideEls one right after the state one, or, when the next commit lands
      // first, in the same flush as it. From the same inputs apply() computes the same styles,
      // `put` writes none of them, and the shadows it looks up are the ones it made: the second
      // run is skipped (it was half of an effect's work per frame), unless something changed
      // inside the slides since the last run (see `observer`). The config is reactive and
      // can change in place, so a deep watcher, made on mount (apply() runs on the client only;
      // the server would still run a sync watcher), stamps each change.
      let configVersion = 0;
      let applied:
        | {
            ctx: EffectCtx;
            config: number;
            els: readonly (HTMLElement | null)[];
            owner: unknown;
          }
        | undefined;
      const sameAsApplied = (
        ctx: EffectCtx,
        els: readonly (HTMLElement | null)[],
        owner: unknown,
      ): boolean => {
        if (applied === undefined || observer === undefined || slidesTouched) return false;
        const last = applied.ctx;
        if (
          applied.config !== configVersion ||
          applied.owner !== owner ||
          last.state !== ctx.state ||
          last.containerSize !== ctx.containerSize ||
          last.crossSize !== ctx.crossSize ||
          last.perspective !== ctx.perspective ||
          last.gap !== ctx.gap ||
          last.axis !== ctx.axis ||
          last.rtl !== ctx.rtl ||
          last.cssMode !== ctx.cssMode ||
          applied.els.length !== els.length
        ) {
          return false;
        }
        for (let i = 0; i < els.length; i++) if (applied.els[i] !== els[i]) return false;
        return true;
      };

      const apply = (): void => {
        if (observer !== undefined) takeChanges(observer.takeRecords());
        const ctx = buildCtx();
        const slideEls = host.slideEls.value;
        const owner = host.transitionOwner.value;
        if (sameAsApplied(ctx, slideEls, owner)) return;
        applied = { ctx, config: configVersion, els: slideEls, owner };
        const params = resolveParams();
        const slides = host.state.value.slides;

        for (let i = 0; i < slideEls.length; i++) {
          const el = slideEls[i];
          const slide = slides[i];
          if (!el || !slide) continue;
          observe(el);

          const style = descriptor.slideStyle(slide, ctx, params);

          // Imperative DOM writes — do NOT mutate any reactive state (no shallowRef writes)
          if (style.transform !== undefined) put(el, 'transform', style.transform);
          if (style.opacity !== undefined) put(el, 'opacity', String(style.opacity));
          if (style.zIndex !== undefined) put(el, 'zIndex', String(style.zIndex));
          if (style.transformOrigin !== undefined)
            put(el, 'transformOrigin', style.transformOrigin);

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
          if (owner) duration = 0;
          const durationMs = `${duration}ms`;
          // The engine's curve travels with its duration. '' hands it back to the
          // stylesheet, so an unset `easing` leaves each effect's own CSS in charge.
          const timing = ctx.state.transitionTimingFunction;
          put(el, 'transitionDuration', durationMs);
          put(el, 'transitionTimingFunction', timing);

          if (descriptor.shadows) {
            const specs = descriptor.shadows(slide, ctx, params);
            let key = '';
            for (const spec of specs) key += `${spec.className}\n`;
            const known = shadowsOf.get(el);
            let shadowEls: HTMLElement[];
            if (observer !== undefined && known !== undefined && known.key === key) {
              shadowEls = known.els;
            } else {
              // Remove shadow children not in the current spec list. The spec class lists
              // are split once per slide, not once per child per spec.
              const children = el.querySelectorAll('[class*="v-surfer-slide-shadow"]');
              if (children.length > 0) {
                const specClasses = specs.map((spec) => spec.className.split(' ').filter(Boolean));
                children.forEach((child) => {
                  const matchesASpec = specClasses.some((classes) =>
                    classes.every((c) => child.classList.contains(c)),
                  );
                  if (!matchesASpec) child.remove();
                });
              }
              shadowEls = specs.map((spec) => ensureShadow(el, spec.className));
              shadowsOf.set(el, { key, els: shadowEls });
            }

            // Each spec's shadow with its opacity
            for (let k = 0; k < specs.length; k++) {
              const spec = specs[k]!;
              const shadowEl = shadowEls[k]!;
              put(shadowEl, 'opacity', String(spec.opacity));
              if (spec.style) {
                for (const [prop, value] of Object.entries(spec.style)) {
                  putCustom(shadowEl, prop.replace(CAPITALS, kebabChar), value);
                }
              }
              put(shadowEl, 'transitionDuration', durationMs);
              put(shadowEl, 'transitionTimingFunction', timing);
            }
          } else {
            // No shadows descriptor — remove any leftover effect shadows
            removeShadows(el, '[class*="v-surfer-slide-shadow"]');
          }
        }
        // This run's own node changes (shadows made or removed) are not someone else's.
        observer?.takeRecords();
        slidesTouched = false;
      };

      onMounted(() => {
        if (typeof MutationObserver !== 'undefined') observer = new MutationObserver(takeChanges);
        watch(
          () => (host.config as Record<string, unknown>)[descriptor.name],
          () => {
            configVersion += 1;
          },
          { deep: true, flush: 'sync' },
        );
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
          put(el, 'transform', '');
          put(el, 'opacity', '');
          put(el, 'zIndex', '');
          put(el, 'transformOrigin', '');
          put(el, 'transitionDuration', '');
          put(el, 'transitionTimingFunction', '');
          removeShadows(el, '[class*="v-surfer-slide-shadow"]');
        }
        observer?.disconnect();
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

      // Re-apply when slide DOM elements change (e.g. after virtual scroll update).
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
