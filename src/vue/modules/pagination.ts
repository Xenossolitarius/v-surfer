import {
  h,
  cloneVNode,
  defineComponent,
  computed,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
  watch,
  type PropType,
  type SlotsType,
  type VNode,
} from 'vue';
import { defineSurferModule, injectHost, type ScopedEmit } from '../module-host';
import {
  paginationModel,
  paginationContainerClasses,
  paginationBulletClasses,
  type PaginationType,
  type PaginationModel,
} from '../../headless/pagination';

export interface PaginationConfig {
  type?: PaginationType;
  clickable?: boolean;
  slidesPerGroup?: number;
  hideOnClick?: boolean; // default false (frozen default)
  hiddenClass?: string; // default 'v-surfer-pagination-hidden' (frozen default)
}

/** Frozen-ported pagination events (src/modules/pagination/pagination.ts). render/update carry
 * the pagination root element; show/hide carry no payload. */
export interface PaginationEvents {
  paginationRender: HTMLElement;
  paginationUpdate: HTMLElement;
  paginationShow: void;
  paginationHide: void;
}

export const PAGINATION_EVENT_NAMES = [
  'paginationRender',
  'paginationUpdate',
  'paginationShow',
  'paginationHide',
] as const;

/** The pagination module's Api: its scoped emitter, used by the render component. */
export interface PaginationApi {
  emit: ScopedEmit<PaginationEvents>;
}

/**
 * Scoped-slot props for the `#bullet` slot of `<SurferPagination>` (bullets type only).
 * Invoked once per bullet; the component keeps owning the `.v-surfer-pagination` container
 * (so paginationRender/Update + hideOnClick still work) and the loop-safe `goTo`, while the
 * consumer supplies the bullet element — a `<button>` with its own classes / aria / i18n.
 */
export interface PaginationBulletSlotProps {
  /** Zero-based bullet index, `0 … count - 1`. */
  index: number;
  /** True when this bullet maps to the active page. */
  isActive: boolean;
  /** Total bullet count (pages). */
  count: number;
  /**
   * The active REAL slide index (`state.realIndex`). Lets a consumer who duplicated
   * slides to satisfy the loop minimum render logical dots instead: with N distinct
   * slides rendered k times, show only `index < N` bullets and mark active via
   * `realIndex % N === index` (see the "Looping with few slides" guide).
   */
  realIndex: number;
  /** Navigate to this bullet's page. Loop-aware (mirrors the default bullet's click). */
  goTo: (index: number) => void;
  /**
   * The default bullet class list for this index (`v-surfer-pagination-bullet`, plus
   * `-active` when current). Spread it onto a custom bullet to keep the library's styling
   * hooks.
   */
  bulletClass: string[];
}

export const PaginationModule = defineSurferModule<PaginationConfig, PaginationEvents>()(
  'pagination',
  ({ emit }): PaginationApi => ({ emit }),
);

const SurferPagination = defineComponent({
  name: 'SurferPagination',
  emits: [...PAGINATION_EVENT_NAMES],
  props: {
    type: { type: String as PropType<PaginationType>, default: undefined },
    clickable: { type: Boolean, default: undefined },
    slidesPerGroup: { type: Number, default: undefined },
    // Root element tag (e.g. 'nav'). Extra class/attrs on <Pagination> reach the
    // root via Vue's attr fallthrough; only the tag needs a prop.
    tag: { type: String, default: 'div' },
  },
  slots: Object as SlotsType<{
    /** Render one bullet (bullets type only). No slot → the default `<span>` bullet. */
    bullet?: (props: PaginationBulletSlotProps) => VNode | VNode[];
  }>,
  setup(props, ctx) {
    const host = injectHost();
    const cfg = host.config.pagination as PaginationConfig | undefined;
    const type = (): PaginationType => cfg?.type ?? props.type ?? 'bullets';
    const clickable = (): boolean => cfg?.clickable ?? props.clickable ?? true;
    const spg = (): number => cfg?.slidesPerGroup ?? props.slidesPerGroup ?? 1;

    // The module's scoped emitter (bus-routed). No-op fallback if the module is not registered.
    const pagApi = host.modules.pagination as PaginationApi | undefined;
    const emit = (pagApi?.emit ?? (() => {})) as ScopedEmit<PaginationEvents>;

    // Surface pagination events on THIS component (component separation: never on <Surfer>).
    // render/update carry the root element payload; show/hide carry nothing.
    const offs = PAGINATION_EVENT_NAMES.map((name) =>
      host.on(name, (p) => (p === undefined ? ctx.emit(name) : ctx.emit(name, p))),
    );
    onBeforeUnmount(() => offs.forEach((off) => off()));

    // The pagination root element (kit analog of frozen's pagination `el[0]`), carried as the
    // paginationRender/paginationUpdate payload.
    const rootEl = ref<HTMLElement | null>(null);

    // paginationRender on initial mount (frozen render() at init).
    onMounted(() => {
      if (rootEl.value) emit('paginationRender', rootEl.value);
    });

    const goTo = (i: number): void => {
      const loop = host.state.value.layout.loop;
      if (loop) host.engine.slideToLoop(i);
      else host.goTo(i * spg());
    };
    const model = computed(() => {
      const s = host.state.value;
      const loop = s.layout.loop;
      return paginationModel(s, {
        type: type(),
        loop,
        slidesPerGroup: spg(),
        slidesLength: s.slides.length,
      });
    });

    // paginationRender re-fires when the bullet DOM rebuilds — frozen render() on a structural
    // change (type or bullet count). flush 'post' so rootEl reflects the rebuilt DOM; not
    // immediate (onMounted already covers the initial render). Two sources, compared one by
    // one: a getter returning a fresh array would differ on every snapshot and fire per commit.
    watch(
      [type, () => model.value.bullets.length],
      () => {
        if (rootEl.value) emit('paginationRender', rootEl.value);
      },
      { flush: 'post' },
    );

    // paginationUpdate on every content re-render after mount (frozen update()).
    onUpdated(() => {
      if (rootEl.value) emit('paginationUpdate', rootEl.value);
    });

    // hideOnClick: a click on the surfer container (not on a bullet, not on a nav button) toggles
    // the pagination's hidden class and emits show/hide on the flip (frozen pagination.ts:488-513).
    const hidden = ref(false);
    const hiddenClass = (): string => cfg?.hiddenClass ?? 'v-surfer-pagination-hidden';
    const containerClass = (m: PaginationModel): string[] => {
      const c = paginationContainerClasses(m);
      if (hidden.value) c.push(hiddenClass());
      return c;
    };
    watch(
      () => host.containerEl.value,
      (el, _prev, onCleanup) => {
        if (!el) return;
        const onContainerClick = (e: MouseEvent): void => {
          if (!cfg?.hideOnClick) return;
          const t = e.target;
          if (!(t instanceof Element)) return;
          // Ignore clicks anywhere inside the pagination — default bullets AND custom
          // `#bullet` slot markup (which need not carry `v-surfer-pagination-bullet`), so a
          // bullet click navigates without also toggling hide.
          if (t.closest('.v-surfer-pagination')) return;
          // a nav button — the whole navigation container, so custom `#prev`/`#next` slot
          // buttons (which need not carry the button classes) are covered too.
          if (t.closest('.v-surfer-navigation')) return;
          if (hidden.value) emit('paginationShow');
          else emit('paginationHide');
          hidden.value = !hidden.value;
        };
        el.addEventListener('click', onContainerClick);
        onCleanup(() => el.removeEventListener('click', onContainerClick));
      },
      { immediate: true },
    );

    return (): VNode => {
      const m = model.value;
      if (m.type === 'fraction') {
        return h(props.tag, { ref: rootEl, class: containerClass(m) }, [
          h('span', { class: 'v-surfer-pagination-current' }, String(m.fraction.current)),
          ' / ',
          h('span', { class: 'v-surfer-pagination-total' }, String(m.fraction.total)),
        ]);
      }

      if (m.type === 'progressbar') {
        return h(props.tag, { ref: rootEl, class: containerClass(m) }, [
          h('span', {
            class: 'v-surfer-pagination-progressbar-fill',
            style: {
              transform: `translate3d(0px, 0px, 0px) scaleX(${m.progress})`,
              transformOrigin: 'left top',
            },
          }),
        ]);
      }

      // A `#bullet` slot hands the markup to the consumer (custom element, classes, aria,
      // i18n) while this component keeps the container + loop-safe `goTo`. Keys are stamped
      // here (the index list is stable) so the consumer needn't; a multi-root slot return is
      // keyed per node. No slot → the frozen-parity default `<span>`.
      const bulletSlot = ctx.slots.bullet;
      const bullets: VNode[] = m.bullets.flatMap((i) => {
        if (bulletSlot) {
          const rendered = bulletSlot({
            index: i,
            isActive: i === m.current,
            count: m.total,
            realIndex: host.state.value.realIndex,
            goTo,
            bulletClass: paginationBulletClasses(i, m.current),
          });
          const nodes = (Array.isArray(rendered) ? rendered : [rendered]).filter(
            Boolean,
          ) as VNode[];
          return nodes.map((node, j) =>
            cloneVNode(node, { key: nodes.length > 1 ? `${i}-${j}` : i }),
          );
        }
        return [
          h('span', {
            key: i,
            class: paginationBulletClasses(i, m.current),
            onClick: clickable() ? () => goTo(i) : undefined,
          }),
        ];
      });
      return h(props.tag, { ref: rootEl, class: containerClass(m) }, bullets);
    };
  },
});

export default SurferPagination;
