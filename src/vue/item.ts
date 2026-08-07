import { defineComponent } from 'vue';

export const SURFER_ITEM_NAME = 'SurferItem';

/** Authoring marker. Its vnode is harvested by <Surfer> (data + tag + leftover
 * attrs + default slot); <Item> itself renders nothing — the Surfer renders the
 * slot with engine flags. `tag` names the slide element (default 'div'); every
 * other attribute (class, style, id, data-*, listeners, …) is merged onto that
 * element, with the engine's own classes and layout styles winning on conflict. */
const Item = defineComponent({
  name: SURFER_ITEM_NAME,
  props: {
    data: { type: null, default: undefined },
    tag: { type: String, default: undefined },
  },
  setup() {
    return () => null;
  },
});

export default Item;
