# Pagination `#bullet` Scoped Slot Implementation Plan

> **Status:** implemented and verified. Tasks below reflect the as-built work
> (commit `b2da165`). Checkboxes are marked complete; this plan is the record of
> what was built and how it was validated, per the spec
> `docs/superpowers/specs/2026-07-25-pagination-bullet-slot-design.md`.

**Goal:** Add a typed `#bullet` scoped slot to `<SurferPagination>` (bullets type) so consumers control bullet markup while the component keeps container ownership, loop-safe navigation, keying, and the render/hide lifecycle.

**Architecture:** The bullets branch of `SurferPagination`'s render function invokes `ctx.slots.bullet` per bullet when present, re-keying the returned vnodes via `cloneVNode`; absent → the default `<span>` bullet. Slot props derive from the headless `paginationModel`. The container-level `hideOnClick` guard is broadened to ignore clicks anywhere inside `.v-surfer-pagination`.

**Tech Stack:** Vue 3 (`defineComponent`, `SlotsType`, `cloneVNode`), TypeScript, Vitest 4 (happy-dom), `@vue/test-utils`.

## Global Constraints

- **Spec:** `docs/superpowers/specs/2026-07-25-pagination-bullet-slot-design.md`.
- **Frozen-parity default:** with no slot, output is byte-identical to the prior default `<span>` bullets.
- **Bullets type only:** the slot does not affect `fraction` / `progressbar`.
- **Run unit tests:** `pnpm exec vitest run --project unit <path>`.
- **Gate:** `pnpm exec oxlint` + `pnpm exec oxfmt --check` + `pnpm exec tsc --noEmit -p tsconfig.json` must pass.

---

### Task 1: `#bullet` scoped slot on `<SurferPagination>`

**Files:**
- Modify: `src/vue/modules/pagination.ts` (imports; `PaginationBulletSlotProps`; `slots` typing; render bullets branch)
- Modify: `src/vue/index.ts` (export `PaginationBulletSlotProps`)
- Test: `test/vue/pagination.test.ts`

**Interfaces:**
- Produces: `PaginationBulletSlotProps { index: number; isActive: boolean; count: number; goTo: (index: number) => void; bulletClass: string[] }`; a `bullet?: (props: PaginationBulletSlotProps) => VNode | VNode[]` slot.

- [x] **Step 1: Failing test** — `test/vue/pagination.test.ts` `'#bullet slot renders custom bullets, drives the host, and reflects active'`: mounts with a `bullet` slot returning `button.dot`, asserts 3 custom bullets render, default `.v-surfer-pagination-bullet` count is 0, container still present, `goTo` from slot props drives `activeIndex`, and `isActive` reflects back.

- [x] **Step 2: Run — FAIL** (`ctx.slots.bullet` not yet consumed; default `<span>` bullets rendered).

- [x] **Step 3: Implement** — add `cloneVNode` + `SlotsType` imports; export `PaginationBulletSlotProps`; declare the `slots` option; in the bullets branch, `flatMap` each model bullet index through `ctx.slots.bullet` (re-keying via `cloneVNode`) when present, else the default `<span>`. Export the type from `src/vue/index.ts`.

- [x] **Step 4: Run — PASS** (`pnpm exec vitest run --project unit test/vue/pagination.test.ts`, 5 tests).

- [x] **Step 5: Commit** (folded into `b2da165`).

---

### Task 2: `hideOnClick` fix for custom bullets

**Files:**
- Modify: `src/vue/modules/pagination.ts` (`onContainerClick` guard)
- Test: `test/vue/pagination-events.test.ts`

**Interfaces:**
- Consumes: the `#bullet` slot (Task 1) and `hideOnClick` config.
- Produces: no new surface — a behavior correction.

- [x] **Step 1: Failing test** — `test/vue/pagination-events.test.ts` `'does not toggle when a custom #bullet slot element is clicked (no bulletClass spread)'`: `hideOnClick: true`, custom `button.dot` bullet without `bulletClass`; clicking it fires no hide/show, leaves the pagination unhidden, and keeps `activeIndex` at 0.

- [x] **Step 2: Run — FAIL** against the old `.v-surfer-pagination-bullet`-only guard (the custom bullet toggles hide).

- [x] **Step 3: Implement** — replace the bullet-specific guard with `if (t.closest('.v-surfer-pagination')) return;` so any click inside the pagination container is ignored. Nav-button guard unchanged.

- [x] **Step 4: Run — PASS** (`pnpm exec vitest run --project unit test/vue/pagination.test.ts test/vue/pagination-events.test.ts`, 13 tests; existing hideOnClick cases — wrapper click toggles, default-bullet click doesn't, off-by-default — all still green).

- [x] **Step 5: Commit** (folded into `b2da165`).

---

### Task 3: Verification

- [x] `pnpm exec vitest run --project unit test/vue/pagination.test.ts test/vue/pagination-events.test.ts` → 13 passed.
- [x] `pnpm exec tsc --noEmit -p tsconfig.json` → clean (no pagination errors).
- [x] `pnpm exec oxlint` + `pnpm exec oxfmt --check` on touched files → clean.

## Follow-ups (optional, not implemented)

- Consider guarding against a slot returning `null` for an index (currently reaches `cloneVNode(null)`).
- Consider documenting the `#bullet` slot + `bulletClass` on the pagination docs page (`docs/api/` / `docs/guide/modules.md`).
