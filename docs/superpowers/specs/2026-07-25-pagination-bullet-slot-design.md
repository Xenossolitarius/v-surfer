# Pagination `#bullet` scoped slot — design

> Status: **implemented** (commit `b2da165`). This spec documents the as-built
> design; the companion plan records the tasks and their verification.

## Summary

Let consumers of `<SurferPagination>` fully control the markup of each bullet via
a typed `#bullet` scoped slot, while the component keeps owning the pagination
container, the loop-safe `goTo`, vnode keying, and the
`paginationRender`/`paginationUpdate`/`hideOnClick` lifecycle. Applies to the
`bullets` pagination type only.

## Goals

- Consumers render custom bullet elements (e.g. `<button>` with their own
  classes / ARIA / i18n) instead of the default `<span>`.
- The component retains ownership of: the `.v-surfer-pagination` container,
  navigation (`goTo`, loop-aware), keys, and the render/update/hide lifecycle.
- Fully typed slot props (exported `PaginationBulletSlotProps`).
- No behavior change when the slot is absent (frozen-parity default `<span>`
  bullets).

## Non-goals

- No slot for `fraction` or `progressbar` types (bullets only).
- No slot-level control over the container element or its classes.
- `clickable` does not gate custom bullets — a custom bullet owns its own
  interaction (the consumer wires `onClick`, typically to the provided `goTo`).

## Public API

| Surface | Type | Meaning |
|---|---|---|
| `<SurferPagination>` `#bullet` slot | `(props: PaginationBulletSlotProps) => VNode \| VNode[]` | Renders one bullet. Invoked once per bullet (`bullets` type only). Absent → default `<span>` bullet. |
| `PaginationBulletSlotProps.index` | `number` | Zero-based bullet index, `0 … count - 1`. |
| `PaginationBulletSlotProps.isActive` | `boolean` | True when this bullet maps to the active page. |
| `PaginationBulletSlotProps.count` | `number` | Total bullet count (pages). |
| `PaginationBulletSlotProps.goTo` | `(index: number) => void` | Navigate to this bullet's page. Loop-aware (mirrors the default bullet's click). |
| `PaginationBulletSlotProps.bulletClass` | `string[]` | The default bullet class list for this index (`v-surfer-pagination-bullet`, plus `-active` when current). Spread it to keep the library's styling hooks. |

`PaginationBulletSlotProps` is exported from the package entry (`src/vue/index.ts`).

## Mechanism

In the `SurferPagination` render function (bullets branch), when `ctx.slots.bullet`
is present, each index in the model's `bullets` array is passed to the slot; the
returned node(s) are re-keyed via `cloneVNode` (single-root → `key: i`;
multi-root → `key: \`${i}-${j}\``) so the consumer needn't supply keys. Absent
slot → the existing `<span>` bullet with `paginationBulletClasses` and the
`clickable`-gated `onClick`.

The slot props derive from the headless `paginationModel`: `index` = the bullet
index, `isActive` = `index === model.current`, `count` = `model.total`,
`bulletClass` = `paginationBulletClasses(index, model.current)`, and `goTo` = the
component's loop-aware navigator.

### `hideOnClick` interaction (fixed)

`hideOnClick` binds a click listener on the surfer container that toggles the
pagination's hidden class unless the click landed on a bullet or a nav button.
The original guard tested `.v-surfer-pagination-bullet` specifically — a class a
custom bullet only carries if the consumer spreads `bulletClass`. That let a
custom bullet both navigate **and** toggle hide.

**Fix:** the guard now ignores clicks anywhere inside `.v-surfer-pagination`
(the container), so custom-slot bullets never accidentally toggle hide,
regardless of whether they spread `bulletClass`. Default-bullet and nav-button
behavior is unchanged.

## Testing

- **`test/vue/pagination.test.ts`** — `#bullet` slot renders custom bullets,
  suppresses the default `<span>` bullets, keeps the container, drives the host
  via `goTo`, and reflects `isActive` reactively.
- **`test/vue/pagination-events.test.ts`** — a custom `#bullet` element that does
  NOT spread `bulletClass` does not toggle hide when clicked under
  `hideOnClick: true` (the fix); existing bullet / wrapper / off cases unchanged.
- Verification: unit suite green (13 pagination tests), `tsc --noEmit` clean,
  `oxlint` + `oxfmt` clean.

## Known limitations (documented)

- A `#bullet` slot that returns `null`/`undefined` for an index would reach
  `cloneVNode(null)`; not a supported usage.
- `clickable: false` has no effect on custom bullets (the consumer owns the
  bullet's interaction).
