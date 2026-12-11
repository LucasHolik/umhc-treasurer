# Plan

Detailed plan for the current phase only. The grand plan is in
[`rough_plan.md`](rough_plan.md).

## Phase 7: Standard multi-select checkbox interactions

All three parts are done and approved. Pull request #24 is open and awaits the
user's merge permission; the phase is retired to `completed_plan.md` after it
merges.

Goal: every group of checkboxes in the app behaves like a normal desktop list.
A plain click toggles one box, Ctrl/Cmd+click toggles one box without clearing
the others, and Shift+click applies the clicked box's new checked state to every
enabled box between the anchor click and the Shift click. Standalone toggles
(such as accessibility mode or "Show new transactions only") are unchanged
because a range has no meaning there.

Decisions: D-023. Edge cases are recorded in
[`edge_cases.md`](edge_cases.md) once the tests exist.

### Part 1: Shared range binder, sortable table and transactions rows

**Complexity:** high

**Goal.** Add one reusable Shift+click range handler and use it for the shared
sortable table, which covers the transactions desktop table and the
Tags, Add Trip table, and for the transactions mobile cards. This is the
headline behaviour the user asked for.

**Changes.**

- Create `src/shared/checkbox-range.js` exporting:

  ```js
  /**
   * Enables Shift+click range selection for one group of checkboxes.
   *
   * Checkboxes opt in with `data-select-id`. The group's order is the current
   * DOM order of those checkboxes. A click without Shift only records the
   * anchor and leaves the normal click/change handling alone. A Shift+click
   * reads the checked state the browser's native toggle produced and calls
   * onRange with every enabled id from the anchor to the clicked box,
   * inclusive. The native toggle and the box's own click/change handlers are
   * left alone. Selection outside the range and the anchor are unchanged. A
   * checkbox without `data-select-id` (a Select All box) resets the anchor.
   * Disabled checkboxes are skipped and cannot be an anchor or a Shift-click
   * target.
   *
   * @param {HTMLElement} container
   * @param {{ onRange: (ids: string[], checked: boolean) => void }} options
   * @returns {{ resetAnchor: () => void, destroy: () => void }}
   */
  export function bindCheckboxRange(container, options)
  ```

  Implementation notes: delegate `click`, not `change`, because a `change`
  event carries no modifier keys. Store the anchor as the string
  `data-select-id`. Read `input.checked` in the click handler as the state the
  native toggle produced, and do not cancel the click. Do not add a global
  `document` listener.

- `src/shared/sortable-table.component.js`:
  - Put `data-select-id: String(item[this.rowIdField])` on every row checkbox.
    Leave the header Select All checkbox without it.
  - Normalise `this.selectedRows` to strings in `update`, the header state,
    `handleSelectAll`, `handleRowSelect`, `clearSelection` and
    `getSelectedRows`, so IDs from the DOM and the selection set agree.
  - Bind `bindCheckboxRange(this.container, { onRange })` once, when selection
    is available. In `onRange`, add or remove every id, call
    `onSelectionChange` once with the whole set, then update the row checkboxes
    and the header checkbox in place. Do not call `render()`.
  - Destroy the binder in `destroy()`.

- `src/features/transactions/transactions.component.js`:
  - `syncTableSelection` builds a Set of string row ids.
  - Give the mobile card checkbox `data-select-id: rowId`.
  - Add `bindMobileCheckboxRange()` for
    `#transactions-mobile-list-container`, rebinding when the display is
    rebuilt, and `handleMobileRangeSelection(ids, checked)` which updates
    `selectedRows`, `updateSelectionUI()` and calls
    `renderMobileTransactionsList()` once.
  - Destroy the mobile binder in `destroy()`. The desktop binder belongs to
    `SortableTable`.

**Tests.**

- New `tests/shared/checkbox-range.test.js`, using happy-dom. Cover:
  - plain, Ctrl and Cmd clicks only move the anchor and never call `onRange`;
  - Shift+click calls `onRange` with the inclusive range in DOM order;
  - Shift+click applies the clicked box's new state, so shift-clicking a
    checked box unchecks the range;
  - the anchor stays at the first click across repeated Shift clicks;
  - Shift+click with no anchor, or an anchor no longer in the DOM, behaves like
    a plain click and sets the anchor;
  - disabled boxes in the range are omitted and a disabled box is not a target;
  - a checkbox without `data-select-id` resets the anchor and is ignored;
  - `destroy()` removes the listener and `resetAnchor()` clears the anchor;
  - a Shift+click does not cancel the native click, and the clicked box keeps
    its checked state immediately and after a macrotask;
  - the reported regression: click the first box, Shift+click the third, and
    all three are selected with the third checked.
- New `tests/shared/sortable-table.component.test.js`. Cover:
  - Shift-click across sorted rows selects the visible range and fires
    `onSelectionChange` once;
  - Ctrl/Cmd click toggles one row and keeps the others;
  - Select All still selects every row and resets the anchor;
  - `update()` pruning keeps the selection set consistent;
  - `getSelectedRows()` returns strings.
- Extend `tests/features/transactions/transactions.component.test.js`. Cover,
  with the component in selection mode:
  - desktop: Shift-click selects the range and updates the count; Ctrl+click
    toggles one row;
  - mobile: Shift-click selects the range; the anchor survives the full mobile
    list rebuild and a second Shift-click extends the same range.

**Acceptance criteria.**

- Ctrl/Cmd+click toggles exactly one box without clearing or changing the
  others, and moves the anchor.
- Shift+click applies the clicked box's new state to every enabled box between
  the anchor and the click, in the current visible order, and leaves selection
  outside the range unchanged.
- The anchor is not moved by a Shift+click and survives a re-render or sorting.
- Select All resets the anchor and still selects or clears every row.
- A range action calls `onSelectionChange` once, not once per row.
- No existing test is changed.
- `npm test`, `npm run format:check` and the full suite pass locally.

**Existing tests affected.** Two Part 1 tests written for the first attempt
("Shift+click calls preventDefault()" and "the clicked box keeps the state the
range applied after the cancelled click") were replaced by the no-cancellation
tests above. They were added in this phase and never merged; no pre-phase test
changed. See B-014.

**Status.** done.

**Follow-up (2026-12-11).** The first attempt cancelled the native click and
re-applied the clicked box's state in a microtask. The user reported that the
clicked box stayed unchecked in the transactions section. The binder now leaves
the native toggle alone; `SortableTable.handleRowSelect` skips the duplicate
change report when the range already applied the state. Regression test:
"clicking the first box then Shift+clicking the third selects all three and
checks the third". B-014 records the cause.

### Part 2: Ledger and analysis filter lists

**Complexity:** standard

**Goal.** Apply the same range behaviour to the checkbox lists that filter the
transactions ledger and the analysis charts, including the analysis trip-type
expansion list.

**Changes.**

- `src/features/transactions/transactions.filters.js`:
  - Put `data-select-id` on the "(No Tag)" checkbox and on each tag checkbox.
    Leave "Select All" without it.
  - Bind one `bindCheckboxRange` per selector container
    (`#category-selector-container`, `#trip-selector-container`), lazily and
    once each; keep them in a map and destroy them in `destroy()`.
  - Add an `onFilterRange(type, ids, checked)` callback to the callbacks
    contract.
- `src/features/transactions/transactions.component.js`:
  - Add `handleFilterRange(type, ids, checked)`: mutate the matching selection
    Set for every id, then call `handleTagsChange()` and `applyFilters()` once.
  - Pass the callback when constructing `TransactionsFilters`.
- `src/features/analysis/analysis.filters.js`:
  - Put `data-select-id` on each tag checkbox. Leave "Select All" without it.
  - Bind one `bindCheckboxRange` per selector container, lazily and once each;
    keep them in a map and destroy them in `destroy()`.
  - Add an `onFilterRange(type, ids, checked)` callback.
- `src/features/analysis/analysis.logic.js`:
  - Add a pure `getTripsForTypes(visibleTrips, tripTypeMap, types)` that returns
    the visible trips whose type is one of `types`. Export it for callers and
    tests.
- `src/features/analysis/analysis.component.js`:
  - Add `handleTagFilterRange(type, ids, checked)`: for Category and Trip/Event
    mutate `selectedCategories` or `selectedTrips`; for Type use
    `getTripsForTypes` once for the whole range, then add or remove every trip.
    Call `generateChart()` and `updateTagSelectors()` once, not once per box.
  - Refactor `handleTypeChange` to use `getTripsForTypes` for one type, so the
    single and range paths cannot drift.
- `src/features/analysis/analysis.controls.js`:
  - Put `data-select-id` on each input in `#trip-type-expansion-list`.
  - Bind one `bindCheckboxRange` to that list, lazily and once, and destroy it.
  - Add an `onTripTypeExpansionRange(types, checked)` callback.
- `src/features/analysis/analysis.component.js`:
  - Add `handleTripTypeExpansionRange(types, checked)`: update
    `expandedTripTypes` for the whole range, re-render the expansion list, and
    call `generateChart()` once.

**Tests.**

- New `tests/features/transactions/transactions.filters.test.js` (or extend the
  component test): Shift-click selects the visible range in a Category list and
  in a Trip/Event list; "(No Tag)" can be part of a range; "Select All" is
  excluded and resets the anchor; a search-filtered list ranges over only the
  visible tags; selection outside the range is kept; the range updates the
  ledger filter once.
- New `tests/features/analysis/analysis.filters.test.js` (or extend the
  component test): the same range behaviour for Category and Trip/Event, and
  for the derived Type list, where a range checks or unchecks every trip in
  every type in the range. The "indeterminate" state is recomputed after the
  range. Test `getTripsForTypes` directly in
  `tests/features/analysis/analysis.logic.test.js` for a single type, several
  types, a type with no trips and unknown types.
- New `tests/features/analysis/analysis.controls.test.js` (or extend the
  component test): Shift-click in the trip-type expansion list expands or
  collapses the range and calls `generateChart()` once.

**Acceptance criteria.**

- Range selection works in every filter list on desktop and mobile.
- Select All still works and is never part of a range.
- Search filtering changes the range order to the visible order.
- A range action triggers one refresh, not one per checkbox.
- Existing plain-click filter behaviour and existing tests are unchanged.
- `npm test` and `npm run format:check` pass locally.

**Existing tests affected.** None.

**Status.** done.

### Part 3: Tags, Add Trip filter and AI review ticks

**Complexity:** standard

**Goal.** Finish the remaining checkbox groups: the Tags, Add Trip type filter
and the AI tag-suggestion review dialog.

**Changes.**

- `src/features/tags/tags.add-trip.js`:
  - Put `data-select-id` on the "(No Type)" checkbox and each type checkbox in
    `#type-filter-list`. Leave "Select All Visible" without it.
  - Bind one `bindCheckboxRange` to `#type-filter-list`, lazily and once, and
    destroy it in a new `destroy()` method; also destroy the table component
    there, because the Tags parent already calls `destroy()` when it exists.
  - Add `handleTypeFilterRange(ids, checked)`: update `typeFilterSet` for the
    whole range, call `renderFilters()` once, then
    `tableComponent.update(getFilteredData())` once.
- `src/features/transactions/transactions.suggestions-modal.js`:
  - Put `data-select-id: String(index)` on each `.suggest-row__tick`.
  - Bind one `bindCheckboxRange` to `this.listContainer` at the end of
    `render()`, and destroy it in `close()`.
  - Add `handleReviewRange(ids, checked)`: for each index that has a tag, add
    or remove it from `this.selected`; skip rows without a tag; then
    `syncTicks()` and `updateFooter()` once. Reset the anchor when the
    Select All/Clear all button is used. Do not change that button's label or
    the Apply button contract.

**Tests.**

- New `tests/features/tags/tags.add-trip.test.js` (or extend an existing tags
  test): Shift-click selects the type range, including "(No Type)"; Select All
  Visible is excluded; the table filter updates once.
- Extend `tests/features/transactions/transactions.suggestions-modal.test.js`:
  Shift-click selects the range of ticked rows, skips disabled rows, leaves the
  selection outside the range alone, and keeps the anchor after a row is
  re-rendered in place. Ctrl/Cmd click toggles one tick.

**Acceptance criteria.**

- Range selection works in both remaining groups.
- Disabled review ticks are never selected and do not receive a range.
- The AI review count, Apply label and Select All/Clear all behaviour are
  unchanged for single clicks.
- Existing tests are unchanged.
- `npm test` and `npm run format:check` pass locally.

**Existing tests affected.** None.

**Status.** done.
