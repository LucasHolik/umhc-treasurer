# Plan

Detailed plan for **Phase 12b: Align Tags filtering UI with the site design
system**. The grand plan is in [`rough_plan.md`](rough_plan.md). Decisions
governing this phase: `D-004`, `D-023`, `D-026`, `D-031`, `D-032`. Relevant
existing edge cases to honour: `E-092`, `E-122`, `E-123`, `E-124`.

**Phase baseline (2026-12-26):** `npm run check` passes on
`phase-12-tags-filtering` (`6cc4088`, 615 tests, 0 failures, Prettier
formatting clean; run in Linux cloud container).

**Design reference in the existing codebase:**

- Toolbar container: `.transaction-controls` (`src/features/transactions/transactions.css`)
  and `.tag-controls-bar` (`src/features/tags/tags.css`) (`background: rgba(0, 0, 0, 0.2)`,
  no outer border, `border-radius: 8px`, `padding: 15px`).
- Filter columns and inset checkbox lists: `.control-group` / `.control-label`
  (`0.85em`, `#f0ad4e`, bold uppercase) and `.tag-filter-column` / `.tag-selector`
  (`background: #1a6b10`, `1px solid rgba(255, 255, 255, 0.2)`, `border-radius: 4px`,
  `padding: 5px`) with `.tag-checkbox-item` rows (`4px 8px` padding, hover
  `rgba(255, 255, 255, 0.1)`, checkbox `accent-color: #f0ad4e`) in
  `src/features/transactions/transactions.filters.js`,
  `src/features/analysis/analysis.filters.js`, and
  `src/features/tags/tags.add-trip.js`.
- Desktop page order: `Filters -> Search -> Table` (`src/features/transactions/transactions.component.js`
  and `src/features/tags/tags.add-trip.js`).
- Buttons: `.secondary-btn` / `.view-toggle-btn` (`src/styles/shared.css`,
  `4px` radius, `transparent` background, `1px solid #f0ad4e`, `#f0ad4e` text;
  active `#f0ad4e` fill with `#2a4d25` or `#fff` text), and circular icon button
  `.refresh-btn` (`src/App.css`, `36px x 36px`, `50%` radius, `1px solid #f0ad4e`,
  `#f0ad4e` text).
- Mobile controls and disclosure: `.tags-mobile-toolbar` (`src/features/tags/tags.css`,
  `border-radius: 12px`, `rgba(0, 0, 0, 0.16)`, `1px solid rgba(240, 173, 78, 0.16)`),
  `.tags-mobile-field__label`, `--mobile-control-height: 40px` (`src/styles/shared.css`),
  and `.stats-summary` (`src/features/tags/tags.details.js`) for read-only summary
  strips.

---

## Part 1: Align desktop filter bar, inset checkbox lists, shared buttons and page order

- **Complexity:** `standard`
- **Goal:** Rework the desktop `TagsFilters` visual structure and its placement
  in `TagsList` so the Tags filtering controls match Transactions, Analysis and
  Tags -> Add Trip, removing bespoke `999px` capsule pills and custom dark
  buttons while keeping every existing DOM/test hook intact.
- **Changes:**
  - Modify `src/features/tags/tags.list.js`:
    - On desktop, render `this.filtersSlot` above `desktopControls.searchRow`
      so the layout order is `Tabs -> Filters -> Search -> Table` (matching
      `transactions.component.js` and `tags.add-trip.js`).
  - Modify `src/features/tags/tags.filters.js`:
    - Add the shared `secondary-btn` class to the **Current year** toggle
      button and **Reset filters** button alongside their existing
      `tags-filter-btn`, `tags-filter-btn--current-year`, `is-active`,
      `tags-filter-btn--reset` classes and `data-action` attributes.
    - Preserve all existing DOM/test hooks (`.tags-filters`,
      `[data-filter-group="status"]`, `[data-filter-group="year"]`,
      `.tags-filter-pill`, `.tags-filter-status-icon`,
      `.tags-filter-pill__label`, `.tags-filter-empty`, `data-select-id`,
      `button[data-action="current-year"]`,
      `button[data-action="reset-filters"]`, `button[data-action="help"]`).
  - Modify `src/features/tags/tags.css`:
    - **Container (`.tags-filters--desktop`, `.tags-filters-slot`):** style
      `.tags-filters--desktop` to match `.transaction-controls` /
      `.tag-controls-bar` (`background: rgba(0, 0, 0, 0.2)`, no outer border,
      `border-radius: 8px`, `padding: 15px`, `gap: 15px 20px`,
      `align-items: flex-start`), with `.tags-filters-slot` using
      `margin-bottom: 15px`.
    - **Groups (`.tags-filter-group`, `.tags-filter-group__label`, `.tags-filter-options`):**
      - Stack each group vertically (`display: flex; flex-direction: column; gap: 6px;`)
        with `.tags-filter-group__label` matching `.control-label`
        (`font-size: 0.85em`, `color: #f0ad4e`, `font-weight: bold`,
        `text-transform: uppercase`, `letter-spacing: 0.5px`).
      - Style `.tags-filter-options` as the site's native dark-green inset box
        (`background-color: #1a6b10`, `border: 1px solid rgba(255, 255, 255, 0.2)`,
        `border-radius: 4px`, `padding: 5px`, `max-height: 150px`,
        `overflow-y: auto`) without reusing bare `.tag-selector` (whose global
        `height: 150px` in `transactions.css` would over-stretch short lists).
        Arrange options cleanly inside the box (`flex-wrap: wrap; gap: 2px 6px;`
        with `min-height: 38px` so single-row or multi-year lists look balanced
        beside each other).
    - **Checkbox items (`.tags-filter-pill`):**
      - Replace the `999px` capsule pill styling with `.tag-checkbox-item`-style
        flat items (`border-radius: 4px`, `border: 1px solid transparent`,
        `background: transparent`, `padding: 4px 8px`, `gap: 8px`), hover
        `background: rgba(255, 255, 255, 0.1)`, and crisp checkbox selection
        (`accent-color: #f0ad4e` with at most a subtle neutral checked tint
        `rgba(255, 255, 255, 0.08)` so checkboxes never look like read-only
        gold summary badges).
      - Remove the mouse-sticky `.tags-filter-pill:focus-within` outline and
        use `outline: 2px solid #f0ad4e; outline-offset: 2px;` on
        `.tags-filter-checkbox:focus-visible` (no CSS `:has()`, keeping Safari
        14.1+ support per `D-004`).
    - **Buttons (`.tags-filter-actions`, `.tags-filter-btn`, `.tags-filter-help-btn`):**
      - Align `.tags-filter-actions` with the top of the inset filter boxes on
        desktop (`margin-top: 22px`, matching `.transaction-actions` in
        `transactions.css` and `tags.add-trip.js`).
      - Use `border-radius: 4px` on `.tags-filter-btn` (inheriting
        `.secondary-btn`'s transparent background and `1px solid #f0ad4e` gold
        outline); style `.tags-filter-btn--current-year.is-active` with solid
        `#f0ad4e` background and `#2a4d25` bold text (matching `.action-btn`
        and `.modal-btn-confirm`, replacing the one-off `#1b3817`); style
        `.tags-filter-btn--reset` cleanly with `.secondary-btn` gold outline
        (or danger red `#d9534f` outline/hover matching Cancel buttons in
        `tags.list.js` and `transactions.component.js`).
      - Style `.tags-filter-help-btn` to match `.refresh-btn` (`36px x 36px`,
        `border-radius: 50%`, `background: transparent`,
        `border: 1px solid #f0ad4e`, `color: #f0ad4e`, hover fill `#f0ad4e`
        with `#fff` text).
- **Tests:**
  - Append new tests (without editing any existing tests) to
    `tests/features/tags/tags.filters.test.js` and
    `tests/features/tags/tags.filtering.test.js` covering:
    - Desktop `TagsList` renders `.tags-filters-slot` before `.tags-search-row`.
    - **Current year** and **Reset filters** buttons include the shared
      `secondary-btn` class alongside their `tags-filter-btn` classes.
    - Existing Shift+click range selection, filtering, search typing and
      `D-026` tests continue to pass untouched.
- **Acceptance criteria:**
  - Desktop Tags filter bar visually matches `.transaction-controls`,
    `.control-label`, `#1a6b10` inset checkbox boxes, `.tag-checkbox-item` rows,
    `.secondary-btn` / `.refresh-btn` buttons and `Tabs -> Filters -> Search -> Table`
    ordering used on Transactions, Analysis and Tags -> Add Trip.
  - No CSS `:has()` is introduced (Safari 14.1+ safe per `D-004`).
  - Full `npm run check` passes with zero modified existing tests.
- **Existing tests affected:** None.
- **Status:** `done`

---

## Part 2: Align mobile filter disclosure and Trip Type drill-down summary banner

- **Complexity:** `standard`
- **Goal:** Polish the mobile Tags filter disclosure (`<= 768px`) and the
  `TagsSubList` active-filter summary strip so both integrate cleanly with
  `.tags-mobile-toolbar`, `.mobile-disclosure`, `.stats-summary` and the
  site's `40px` (`--mobile-control-height`) mobile touch-target standard.
- **Changes:**
  - Modify `src/features/tags/tags.css` (and `src/features/tags/tags.sublist.js`
    only if a minimal label/class hook is helpful while keeping all existing
    selectors intact):
    - **Mobile disclosure container (`.tags-filters-disclosure`):** align
      `border-radius: 12px`, `background: rgba(0, 0, 0, 0.16)`, and
      `border: 1px solid rgba(240, 173, 78, 0.16)` with `.tags-mobile-toolbar`
      directly above it so the two stacked mobile panels feel part of one
      cohesive surface family.
    - **Mobile disclosure header:** allow
      `.tags-filters-disclosure .mobile-disclosure__header` to wrap cleanly on
      narrow screens (`flex-wrap: wrap; align-items: center; gap: 8px;`) so
      `.mobile-disclosure__actions` (**Current year** quick button) never
      crowds the `"Filters"` toggle title or `.mobile-summary-row` chips.
    - **Mobile filter groups and touch targets:**
      - Align `.tags-filter-group__label` inside `@media (max-width: 768px)`
        with `.tags-mobile-field__label` (`0.74rem`,
        `color: rgba(255, 255, 255, 0.58)`, `letter-spacing: 0.08em`).
      - Keep `.tags-filter-options` in the native `#1a6b10` inset box style on
        mobile with clean stacked or 2-column rows meeting
        `min-height: var(--mobile-control-height, 40px)`.
      - Ensure **Current year**, **Reset filters** and `.tags-filter-help-btn`
        all meet `min-height: var(--mobile-control-height, 40px)` (`40px`,
        matching `src/styles/shared.css` and `src/App.css`, replacing the
        earlier `34px`/`36px` heights).
    - **Sublist active-filter summary banner (`.tags-sublist-filter-summary`):**
      - Replace the low-contrast gold-on-gold container fill
        (`rgba(240, 173, 78, 0.08)`) with the dark neutral surface used by
        `.stats-summary` and `.transaction-controls`
        (`background: rgba(0, 0, 0, 0.2)`,
        `border: 1px solid rgba(240, 173, 78, 0.22)`, `border-radius: 8px`,
        `padding: 12px 15px`, `margin-bottom: 20px`) so the gold
        `.mobile-summary-row__item` chips have strong contrast on both desktop
        and mobile.
      - Style the optional `"Active filters"` label in the same uppercase
        `.control-label` / `.tag-filter-header` tone as the rest of the app.
- **Tests:**
  - Append new tests (without editing any existing tests) to
    `tests/features/tags/tags.filters.test.js` and
    `tests/features/tags/tags.filtering.test.js` verifying mobile disclosure
    controls carry the shared button classes and `TagsSubList` renders its
    summary banner cleanly with active summary chips.
  - Note manual browser verification (desktop and `<= 768px` phone viewport)
    against Transactions, Analysis and Tags -> Add Trip per `D-008`.
- **Acceptance criteria:**
  - Mobile filter disclosure matches `.tags-mobile-toolbar`, wraps cleanly on
    narrow phones, meets the `40px` touch-target standard, and keeps
    interactive checkboxes visually distinct from read-only summary chips.
  - `TagsSubList` active-filter banner provides high-contrast chips on a dark
    neutral surface matching `.stats-summary`.
  - Full `npm run check` passes with zero modified existing tests.
- **Existing tests affected:** None.
- **Status:** `done`
