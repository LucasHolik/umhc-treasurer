# Plan

Detailed plan for **Phase 12: Tags status and committee-year filtering**. The
grand plan is in [`rough_plan.md`](rough_plan.md). Decisions governing this
phase: `D-023`, `D-026`, `D-031`, `D-032`. Relevant existing edge cases to
honour: `E-001` to `E-003`, `E-035`, `E-063`, `E-102`, `E-103`.

**Phase baseline (2026-12-26):** `npm run check` passes on `main` (571 tests, 0
failures, Prettier formatting clean; run in Linux cloud container).

---

## Part 1: Committee-year parser and pure tag-filtering logic

- **Complexity:** `standard`
- **Goal:** Add pure, frontend-only committee-year detection (`N/N+1`) and pure
  tag-filtering plus Trip Type roll-up logic so both list and drill-down views
  can share one source of truth without duplicating rules or breaking existing
  callers.
- **Changes:**
  - Create `src/core/committee-year.js` (pure, no DOM/store/API):
    - `NO_COMMITTEE_YEAR`: exported sentinel constant (e.g. `"__no_year__"`)
      representing tags with no detected committee year.
    - `extractCommitteeYear(name)`: extracts a consecutive year pair (`N/N+1`)
      from a tag name, supporting `YY/YY`, `YYYY/YY`, `YYYY/YYYY`, `YY-YY`,
      `YYYY-YY`, `YYYY-YYYY` (for example `"social 25/26"`, `"Trips 2025/26"`,
      `"Socials 2025-2026"`, `"26/27"`), normalised to `"YY/YY"` (for example
      `"25/26"`). Rejects non-consecutive pairs (such as `"25/27"` or `"10/20"`),
      rejects pairs embedded inside 3-part dates or longer numbers (such as
      `"11/12/2025"` or `"125/260"`), handles century wrap (`99/00`), and picks
      the last valid match if a name contains more than one. Returns `null` for
      non-strings, blanks or names with no valid pair.
    - `compareCommitteeYears(a, b)`: deterministic comparator sorting committee
      years newest-first (for example `"26/27"` before `"25/26"` before
      `"99/00"`), with `NO_COMMITTEE_YEAR` always sorted last.
    - `getLatestCommitteeYear(years)`: returns the newest detected `YY/YY` year
      from an iterable of year values (ignoring `NO_COMMITTEE_YEAR` and invalid
      entries), or `null` if none exist.
    - `formatCommitteeYearLabel(year)`: returns `"No year"` for
      `NO_COMMITTEE_YEAR` and the year string itself otherwise.
  - Modify `src/features/tags/tags.logic.js` (keep all existing exports and
    signatures 100% backwards-compatible):
    - `createDefaultTagFilters()`: returns `{ statuses: [...TRIP_STATUSES], years: null }`
      (`years: null` means all available years are selected).
    - `normaliseTagFilters(filters, availableYears)`: normalises a filter object
      safely (invalid/unknown statuses ignored, `years: null` kept as all-years,
      explicit `years` array/Set reconciled against `availableYears` and
      collapsed back to `null` only when every available year is selected and
      `availableYears.length > 0`, while preserving an explicit empty selection
      `[]` when the user unticks every year).
    - `isTagFilterActive(filters, timeframe = "all_time", availableYears = [])`:
      returns `true` if status selection is narrower than all four
      `TRIP_STATUSES`, or `years` is narrowed (not `null` and does not cover all
      available years, or is explicitly empty), or `timeframe !== "all_time"`.
    - `resolveTripCommitteeYear(tripName, committedTripType)`: checks
      `extractCommitteeYear(committedTripType)` first; if `null`, checks
      `extractCommitteeYear(tripName)`; if still `null`, returns
      `NO_COMMITTEE_YEAR`.
    - `getAvailableTagYears(tagsData, queue = [])`: scans both Trip Types and
      Trip/Events (using committed Type resolution and own-property lookups so
      prototype names like `toString` or `constructor` stay safe per `E-035`),
      returning `{ availableYears, currentYear }` where `availableYears` is
      unique, sorted newest-first with `NO_COMMITTEE_YEAR` last (only included
      if at least one tag has no year), and `currentYear` is
      `getLatestCommitteeYear(availableYears)`.
    - `getCommittedTripFilterValues(tagsData, tag, queue = [])`: builds on
      `getCommittedTripSortValues` (honouring `D-026` and `E-102`) to return
      `{ status, tripType, year }`, using safe own-property access (`E-035`).
    - `matchesTripFilters(tagsData, tripName, queue, filters)`: returns `true`
      when the trip's committed status is in `filters.statuses` and its resolved
      committee year is allowed by `filters.years` (`null` allows all).
    - `filterVisibleTags({ tagType, tagsList, stats, tagsData, queue, filters, timeframe, isEditMode, searchTerm })`:
      returns the filtered list of tag names for the active tab:
      - `Category`: search filter only (status/year filters never apply).
      - `Trip/Event`: search filter + `matchesTripFilters` (in Edit Mode, tags
        newly queued with `op.type === "add"` stay visible so a newly created
        tag never disappears immediately).
      - `Type`: search filter + year/roll-up visibility:
        - Outside Edit Mode: when `isTagFilterActive(filters, timeframe, availableYears)`
          is `false` (default unfiltered view), keep all search-matching Trip
          Types visible including `0`-use types (`3A`). When any filter is
          active, keep only Trip Types whose rolled-up filtered `stats.Type[t].count > 0`
          (`1C` + `3A`).
        - In Edit Mode: never hide `0`-transaction Trip Types; if a year filter
          is narrowed, keep Trip Types whose own extracted year (or
          `NO_COMMITTEE_YEAR`) is selected, plus any newly added Trip Types in
          `queue`.
    - Extend `calculateTagStats(allExpenses, tagsData, timeframe, queue = [], isEditMode = false, filterOptions = null)`:
      - When `filterOptions` is `null` or omitted, preserve exact existing
        behaviour.
      - When `filterOptions` is passed (`{ statuses, years, committedTagsData }`),
        roll only Trip/Events matching `matchesTripFilters(committedTagsData || tagsData, tripName, queue, filterOptions)`
        into `stats["Type"]` (`1C`), and return `matchingTripSet` (or
        `filteredTrips`) alongside `{ stats, tripTypeMap, tripStatusMap }` so
        `TagsSubList` can display the exact same matching trips without
        re-implementing filter logic. Note: keep `stats["Trip/Event"]` intact
        for Trip/Event row display and still backfill zero stats on virtual
        Types in `stats["Type"]` so callers always see a consistent shape.
- **Tests:**
  - Create `tests/core/committee-year.test.js` covering:
    - `YY/YY`, `YYYY/YY`, `YYYY/YYYY`, `YY-YY`, `YYYY-YY`, `YYYY-YYYY`, leading/trailing text, multiple matches (last wins), century wrap `99/00`.
    - Rejections: non-consecutive pairs (`25/27`, `25/25`, `26/25`), 3-part dates (`11/12/2025`, `2025-11-12`), long digit runs (`125/260`), non-strings, empty strings.
    - Sorting newest-first with `NO_COMMITTEE_YEAR` last, `getLatestCommitteeYear`, `formatCommitteeYearLabel`.
  - Extend `tests/features/tags/tags.logic.test.js` covering:
    - Year resolution precedence: Trip Type `N/N+1` wins over Trip/Event name, fallback to Trip/Event name when Type is missing or undated, `NO_COMMITTEE_YEAR` when neither has a year.
    - Prototype-safe names (`toString`, `constructor`, `valueOf`) per `E-035`.
    - `calculateTagStats` with `filterOptions`: Trip Type totals include only matching statuses and years, and match the rolled-up subset; omitted `filterOptions` remains identical to before.
    - `filterVisibleTags` for `Category`, `Trip/Event`, and `Type` under: default unfiltered (`3A` keeps `0`-use Types), narrowed status/year/timeframe (`3A` hides `0`-use Types), empty selection (hides all rows safely), Edit Mode (keeps `0`-use Types and newly queued `add` tags visible), and `D-026` pending status/Type/rename edits (stays matched under committed values until save).
- **Acceptance criteria:**
  - Pure modules only (`src/core/committee-year.js` and `src/features/tags/tags.logic.js`); no DOM, store or API imports.
  - All new and existing tests pass via `npm run check` with formatting clean.
- **Existing tests affected:** None.
- **Status:** `done`

---

## Part 2: Tags filter panel component (`tags.filters.js`) and styles

- **Complexity:** `standard`
- **Goal:** Build a reusable, responsive `TagsFilters` UI component (mirroring
  `transactions.filters.js` and `analysis.filters.js`) with status checkboxes,
  multi-select committee-year checkboxes, the **Current year** toggle button,
  **Reset filters**, an in-app **How filtering works** explanation modal, and
  Shift+click range selection (`D-023`).
- **Changes:**
  - Create `src/features/tags/tags.filters.js`:
    - Class `TagsFilters(element, callbacks)` with
      `callbacks: { onStatusChange(statuses), onYearsChange(years), onCurrentYearToggle(), onReset() }`,
      `render({ statuses, years, availableYears, currentYear, isFilterActive, isMobile })`,
      and `destroy()`.
    - Renders two checkbox groups:
      - **Status:** the four `TRIP_STATUSES` (`Active`, `Investment`,
        `Completed`, `Completed Investment`) with their existing icons/styles
        from `src/core/trip-status.js`, each carrying `data-select-id` and wired
        to `bindCheckboxRange` (`D-023`).
      - **Committee Year:** each entry in `availableYears` (newest-first, with
        `"No year"` formatted via `formatCommitteeYearLabel`), each carrying
        `data-select-id` and wired to `bindCheckboxRange` (`D-023`). If
        `availableYears` is empty (no tags yet), shows a muted empty hint.
    - Quick actions:
      - **Current year** toggle button: labelled `Current year (${currentYear})`
        when `currentYear` is detected, `aria-pressed="true"` when `years`
        matches `[currentYear]` only, and disabled with an explanatory `title`
        when no `N/N+1` year is detected across tags.
      - **Reset filters** button: shown/enabled when `isFilterActive` is `true`
        (for status or year filters) to restore all statuses and all years in
        one click.
      - **Help (`?`) button** (`aria-label="How tag filtering and committee years work"`):
        opens a `ModalComponent.alert(...)` explaining in clear British English:
        1. Committee years (`N/N+1`, such as `25/26` or `26/27`) are detected
           automatically from each Trip Type's name (falling back to a
           Trip/Event's own name if its Trip Type has no year, or `No year` if
           neither does).
        2. **Current year** selects the latest detected `N/N+1` year.
        3. Trip Types sum only Trip/Events matching the active filters, and
           empty Trip Types are hidden outside Edit Mode while any filter is
           active.
        4. Unsaved status or Type edits stay in their saved filter group until
           **Save Changes** is clicked.
    - Responsive layout (`D-004`):
      - On desktop (`!isMobile`), renders a compact inline filter bar.
      - On mobile (`isMobile`), wraps the filter controls in
        `MobileDisclosureComponent` (`collapseMode: "mobile"`) with
        `createCompactSummaryRow` showing active filter pills (for example
        `Current year: 26/27`, active statuses, or `All statuses & years`) while
        keeping the **Current year** quick button easy to reach.
    - Clean teardown in `destroy()` and on re-render: destroys both
      `bindCheckboxRange` handles, `MobileDisclosureComponent`, and
      `ModalComponent` so no listeners leak.
  - Modify `src/features/tags/tags.css`:
    - Add desktop and `@media (max-width: 768px)` styles for the Tags filter
      bar, status/year checkbox pill groups, active **Current year** toggle
      state, help button, reset button, and active-filter summary strip for the
      drill-down view.
- **Tests:**
  - Create `tests/features/tags/tags.filters.test.js` covering:
    - Rendering all four status checkboxes and detected committee-year
      checkboxes (newest-first, `No year` last) with correct checked state.
    - Plain click and Shift+click range selection (`D-023`) on both the Status
      group and the Committee Year group.
    - **Current year** toggle button label, `aria-pressed` state, click
      callback, and disabled state when `currentYear` is `null`.
    - **Reset filters** visibility/triggering when filters are active vs
      default.
    - Clicking the `?` help button opens the explanation modal with the key
      rules (Trip Type `N/N+1` detection, fallback, `Current year`, Trip Type
      totals, unsaved edits).
    - Mobile layout renders `MobileDisclosureComponent` with compact summary
      chips and expands/collapses cleanly.
    - `destroy()` cleans up range binders, disclosure and modal without errors.
- **Acceptance criteria:**
  - `TagsFilters` owns its own DOM, range binders, disclosure and help modal
    with a small callback interface.
  - Desktop and mobile rendering match existing app styles and accessibility
    patterns.
  - All new and existing tests pass via `npm run check`.
- **Existing tests affected:** None.
- **Status:** `done`

---

## Part 3: Wire shared filters into `TagsComponent`, `TagsList`, and `TagsSubList`

- **Complexity:** `high`
- **Goal:** Connect the pure logic (Part 1) and filter panel (Part 2) across
  `TagsComponent`, `TagsList`, and `TagsSubList` so filtering is shared between
  **Trip Types**, **Trip/Event Tags**, and the **Trip Type drill-down**, hidden
  on **Category Tags**, and rock-solid with Edit Mode, pending saves (`D-026`),
  and mobile viewports.
- **Changes:**
  - Modify `src/features/tags/tags.component.js`:
    - Hold shared `this.filters = createDefaultTagFilters()` alongside
      `this.timeframe`.
    - Add filter handlers (`handleStatusFilterChange`, `handleYearsFilterChange`,
      `handleCurrentYearToggle`, `handleResetFilters`) and pass them into
      `TagsList` callbacks.
    - When rendering `list` and `sublist`, compute `{ availableYears, currentYear }`
      via `getAvailableTagYears`, reconcile `this.filters` with
      `normaliseTagFilters`, and pass `filterOptions` into `calculateTagStats`
      (using committed `tagsData` for `D-026` stability).
    - Pass optional filter context as a new trailing options/argument on
      `this.tagsList.render(...)` and `this.tagsSubList.render(...)` so existing
      direct positional calls in tests stay 100% compatible.
  - Modify `src/features/tags/tags.list.js`:
    - Mount a `TagsFilters` instance inside a dedicated filter slot rendered on
      the **Trip Types** (`Type`) and **Trip/Event Tags** (`Trip/Event`) tabs
      only (omitted on **Category Tags**). Destroy it cleanly in `destroy()`.
    - Preserve `TagsFilters` expanded/anchor state cleanly across search typing
      (typing in search still calls `renderActiveTable()` without rebuilding the
      filter controls).
    - Filter visible rows in `renderActiveTable()` using `filterVisibleTags`
      (applying `3A` empty-type hiding outside Edit Mode, keeping all/newly
      added tags manageable in Edit Mode, and preserving `D-026` committed-value
      stability for pending status/Type edits).
    - Keep default unfiltered rendering and all existing DOM hooks/selectors
      (`thead th`, `#tags-table-container tbody tr`, `.status-toggle-btn`,
      `.tag-pill`, `.add-tag-placeholder`) unchanged so existing tests pass
      untouched.
  - Modify `src/features/tags/tags.sublist.js`:
    - Accept an optional 5th parameter `filterContext = null` (`{ matchingTripSet, activeSummaryItems }`).
    - When `matchingTripSet` is provided, restrict `relevantTrips` to trips in
      `matchingTripSet` so the drill-down rows add up to the exact totals shown
      on the **Trip Types** tab.
    - When `activeSummaryItems` is non-empty, display a compact read-only active
      filter summary banner (using `createCompactSummaryRow`) under the header
      so the user always knows which status/year filters are narrowing the
      sub-list.
- **Tests:**
  - Create `tests/features/tags/tags.filtering.test.js` mounting the real
    `TagsComponent` end-to-end and covering:
    - Default unfiltered view on `Trip Types` and `Trip/Event Tags` shows all
      statuses, all years, and `0`-transaction Trip Types (`3A`).
    - Filtering by status checkboxes updates both `Trip/Event Tags` and
      `Trip Types` totals, hides `0`-transaction Trip Types (`1C` + `3A`), and
      persists when switching between tabs.
    - Filtering by committee-year checkboxes (including multi-select and
      `No year`) and clicking **Current year** narrows both `Trip/Event Tags`
      and `Trip Types` (including Trip/Event fallback when its Trip Type has no
      year), and clicking **Current year** a second time resets back to all
      years.
    - Clicking a Trip Type opens `TagsSubList` showing only the matching trips
      whose totals match the Trip Type row, with the active filter summary
      banner visible, and clicking Back preserves the active filters.
    - Switching to **Category Tags** hides the filter panel and leaves Category
      rows unaffected by status/year filters.
    - Edit Mode keeps `0`-transaction Trip Types visible and keeps a newly added
      tag visible even while a year/status filter is active.
    - `D-026` stability: cycling a Trip/Event's status from `Active` to
      `Completed` while `Completed` is unticked leaves the row visible (showing
      the pending `Completed` icon) until Save reloads committed tags, after
      which the row is filtered out; same for reassigning a Trip/Event to a
      different year's Trip Type before saving.
    - Mobile viewport (`window.matchMedia` matching `max-width: 768px`) renders
      the filter disclosure and filtered cards cleanly.
- **Acceptance criteria:**
  - All user requirements from `D-031` and `D-032` work seamlessly across
    desktop and mobile.
  - All existing tests in `tests/features/tags/tags.list.test.js` and
    `tests/features/tags/tags.logic.test.js` pass without modification.
  - Full `npm run check` passes locally with formatting clean.
- **Existing tests affected:** None.
- **Status:** `todo`
