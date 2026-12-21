import { Fragment, type VNode } from 'vue';
import { SURFER_ITEM_NAME } from './item';

export interface ItemFlags {
  index: number;
  realIndex: number;
  isActive: boolean;
  isPrev: boolean;
  isNext: boolean;
  isVisible: boolean;
  isFullyVisible: boolean;
  /**
   * Within `nearRange` slides of the visible ones (counting the visible ones). Before the
   * container is measured (SSR, first paint) the slides `slidesPerView` would show stand in
   * for the visible ones, so server markup can already render what is about to be seen.
   */
  isNear: boolean;
  /**
   * Where the slide sits relative to the active position, in slides: 0 in the active
   * position, 1 one slide before it (already passed), -1 one slide after it. Continuous:
   * it follows the strip frame by frame through a drag or a transition.
   */
  progress: number;
  /** The <Item :data> value, passed through to the slot (headless { slide } parity). */
  data: unknown;
}

export interface HarvestedItem {
  data: unknown;
  render?: (flags: ItemFlags) => unknown;
  /** Custom slide element tag (<Item tag="li">); undefined → 'div'. */
  tag?: string;
  /** Leftover <Item> attrs (class, style, id, listeners, …), merged onto the
   * slide element by <Surfer>. undefined when the Item carries none. */
  attrs?: Record<string, unknown>;
}

/** <Item> props consumed by the kit itself, never forwarded to the slide element.
 * key/ref (+ compiler ref_for/ref_key) stay in vnode.props in Vue 3, so they must
 * be filtered here — a forwarded `key` would override the realIndex slide key. */
const RESERVED_ITEM_PROPS = new Set(['data', 'tag', 'key', 'ref', 'ref_for', 'ref_key']);

export interface HarvestResult {
  items: HarvestedItem[];
  chrome: VNode[];
}

/** Harvest <Item> vnodes (name 'SurferItem') and chrome vnodes from a slot's
 * vnode list, recursing into fragments (v-for renders a Fragment). Returns both
 * items and non-Item vnodes (chrome) from a single walk. Port of the
 * slide-harvest in src/vue/get-children.ts, specialized to <Item>. */
export function getItems(vnodes: VNode[]): HarvestResult {
  const items: HarvestedItem[] = [];
  const chrome: VNode[] = [];
  walkVNodes(vnodes, items, chrome);
  return { items, chrome };
}

function walkVNodes(nodes: VNode[], items: HarvestedItem[], chrome: VNode[]): void {
  for (const vnode of nodes) {
    if (vnode.type === Fragment && Array.isArray(vnode.children)) {
      walkVNodes(vnode.children as VNode[], items, chrome);
      continue;
    }
    const t = vnode.type as { name?: string } | undefined;
    if (t && t.name === SURFER_ITEM_NAME) {
      const props = vnode.props as
        | ({ data?: unknown; tag?: string } & Record<string, unknown>)
        | null;
      const slots = vnode.children as { default?: (flags: ItemFlags) => unknown } | null;
      let attrs: Record<string, unknown> | undefined;
      if (props) {
        for (const k in props) {
          if (RESERVED_ITEM_PROPS.has(k)) continue;
          (attrs ??= {})[k] = props[k];
        }
      }
      items.push({ data: props?.data, render: slots?.default, tag: props?.tag, attrs });
    } else {
      chrome.push(vnode);
    }
  }
}
