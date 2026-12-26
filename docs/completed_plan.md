# Completed plan

Condensed record of every finished phase, oldest first. Append only: never
rewrite an earlier entry.

## Before the planning files

The work below predates `AGENTS.md` and is recorded in git history. It is
summarised here so a successor knows what already exists.

- **Core app**: dashboard, transactions (manual entry, inline editing, bulk
  tagging), tags, analysis, Excel upload and settings.
- **Security**: no `innerHTML`, HMAC-SHA256 request signing, replay protection,
  dual passkeys with viewer and full-access roles, and login lockout.
- **Reliability**: a single script lock around reads and writes, per-request
  client timeouts, and save recovery that reloads after an unknown outcome.
- **Mobile**: phone layouts for dense tables and controls.
- **Trip statuses**: four statuses including "Completed Investment", with past
  Trip/Event tags hidden behind a toggle when tagging.
- **Quality**: Prettier formatting, and the test suite that grew from the
  in-app self-test into the Node suite in `tests/`.

## Phase 1: Adopt the agent workflow

Merged in pull request #5 (merge commit `ef6814e`). What was built:

- `AGENTS.md` at the root, with section 10 filled in for this repository.
- The seven planning files, seeded from a fresh read of the code.
- `.archify/` added to `.prettierignore`, so `npm run format:check` passes.

Key decisions: D-001 (adopt the workflow), D-002 (no `[skip ci]` on `main`),
D-004 (web target platforms), D-005 (ignore generated `.archify` output) and
D-006 (`architecture.md` is the maintained map). Deferred at the time: D-003,
how the self-test suite should run outside a browser, which blocked Phase 2.
Phase 2 closed it. B-002 (a comma-formatted opening balance is read as 1) was
found during review and recorded, not fixed.

## Phase 2: Move the test suite to Node

Merged in pull request #4 (`14fa519`), alongside `CLAUDE.md`. The in-app
self-test suite and the Settings Diagnostics screen were removed. Tests now live
in `tests/`, mirror `src/`, and run on `node:test` with happy-dom providing
browser globals. `npm test` runs 159 tests with no browser or backend on Node
22.6 or later, and `npm run test:watch` re-runs on change. `package-lock.json`
is committed and `@happy-dom/global-registrator` is the only direct development
dependency (D-009).

Key decisions: D-003 (Node runner), D-007 (`info.txt` maintained again), D-008
(test platforms), D-009 (happy-dom) and D-010 (how `AGENTS.md` and `CLAUDE.md`
fit together). `info.txt`, `README.md` and the package scripts were updated in
the same pull request. Deferred: backend `.gs` tests in a Node `vm`, service
contract tests and Playwright journeys, all listed as planned coverage in
`CLAUDE.md`. This phase was merged without a `plan.md` entry; the re-check in
section 6 of `AGENTS.md` caught the planning files up afterwards.

## Documentation consolidation

After Phase 2, the user retired the two supporting documents. `CLAUDE.md` was
merged into `AGENTS.md` and deleted (D-012): section 2 gained the missing rules
for deep modules, and section 10 now holds the layering and code rules, known
debt, test layout and style, what else needs tests, and planned coverage.
`info.txt` was deleted (D-013), leaving `architecture.md` as the only
architecture map. `README.md` now points at `AGENTS.md`.

In the same pass, the approved happy-dom advisory was fixed (D-011): `npm audit
fix` moved the lockfile to happy-dom 21.0.4, `npm audit` reports no
vulnerabilities, and the suite still passes 159 tests.

## Phase 3: Backend test harness

Merged in the Phase 3 pull request. Built `tests/backend/`: a private Node
`vm` harness that loads all `.gs` files into one script with in-memory fakes
for SpreadsheetApp, LockService, CacheService, Utilities and ContentService.
Tests sign requests independently of the server and use test-only clock, lock
and write-fault hooks.

The 47 backend tests cover the router and roles, signature, timestamp and
nonce checks, UTF-8 signing, login lockout and logout, sanitisation, lock
nesting and release, tag batch rollback, split create, revert, edit, stale
PENDING and promotion failure, and the B-002 opening balance fix (206 tests in
total).

Key decisions: D-015 (harness shape). Fixed B-002. Found and recorded B-003
(reserved-word JSONP callback), B-004 (half-applied tag batch on an unexpected
write throw) and B-005 (split history total counts PENDING). Deferred: the
service contract tests and Playwright journeys listed in `AGENTS.md` section
10.5.

## Phase 4: Backend hardening

Merged in the Phase 4 pull request. Fixed three backend bugs with regression
tests:

- B-004: an unexpected throw in `_runTagBatch` now rolls the batch back inside
  the lock; the post-loop sort is covered too.
- B-003: reserved-word JSONP callbacks fall back to `callback`, so the reply
  stays callable.
- B-005: `getSplitHistory` no longer returns `total`, which counted hidden
  PENDING rows (D-017).

The backend suite is now 51 tests and the full suite 210. Found and recorded
B-006 (a helper that throws after changing external rows can still leave them
changed). Residual non-callable callback identifiers are recorded as E-032.

## Phase 5: Fix B-006, tag delete and rename rollback

Merged in the Phase 5 pull request. Fixed B-006:

- `_deleteTag` restores external rows when the Tags write throws, reports
  inconsistency when a restore fails, and includes unresolved rows for the
  batch compensation.
- `_renameTag` marks expenses and splits as attempted before the calls,
  reverts independently, and reports `Data is INCONSISTENT` when a revert
  fails.
- `_runTagBatch` retries a failed delete or rename compensation.
- The backend harness gained a fail-after-write mode.

The backend suite is 59 tests and the full suite 218. Found B-007 (a missing
split restore helper is treated as a successful rollback) and recorded E-033
(a direct delete has no Tags snapshot); both are open or recorded.

## Interim fix: B-007 and B-008

Merged in pull request #15. A tag delete now refuses to run when
`Service_Split.restoreTagInSplits` is missing (B-008), so a batch cannot reach a
state it cannot undo. The B-007 rollback branch stays as defence in depth and
reports `rollback.success: false` with the `Data is INCONSISTENT` detail instead
of claiming the changes were reverted. The backend suite is 60 tests and the
full suite 219. The extra snapshot rewrite on a refused batch delete is recorded
as E-034.

## Phase 6: AI tag suggestions

Merged across pull requests #16, #17, #18 and #19. What was built:

- **Backend action and provider seam (`google-apps-script/Service_AI.gs`, `Config.gs`, `Code.gs`)**: added the admin-only `suggestTags` JSONP action, a provider registry supporting OpenAI-compatible endpoints (including DeepSeek with thinking mode disabled) and Anthropic, Script Properties configuration (`AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, optional `AI_BASE_URL` with strict URL validation), `authorizeAi()` for the external-request consent grant, `getAppData.ai` status reporting, redacted failure logging, and backend tests using `PropertiesService` and `UrlFetchApp` fakes.
- **Client service and suggestion logic (`src/services/api.service.js`, `src/features/transactions/transactions.suggestions.js`, `src/core/state.js`, `src/App.js`)**: added `ApiService.suggestTags` (45 s timeout, `AI_*` error codes), `store.ai` state, row selection and missing-tag filtering (`filterRowsMissingTags`), sequential batch collection, `(Description, amount)` fingerprint and live-list reconciliation, `buildReviewRows` to retain all still-eligible requested rows, `filterStillMissing`, and merge into `pendingChanges`.
- **Selection mode and review dialog (`src/features/transactions/transactions.component.js`, `transactions.suggestions-modal.js`, `transactions.bulk.js`, `transactions.css`, `src/shared/tag-selector.component.js`)**: added the editor-only AI button and `"suggest"` selection toolbar showing only incomplete rows, plus the review dialog where accepted rows save through the existing `updateExpenses` path. Editors can change or clear any suggested tag via `TagSelector` (including past trips behind the toggle), see `"No tag"` and pick tags manually for unsuggested missing fields, and see rows with zero AI suggestions start unticked until a tag is chosen, while kept tags stay read-only.
- **Follow-up fixes**: fixed B-009 (DeepSeek thinking mode), B-010 (diagnosable provider fetch errors and `authorizeAi` setup guide), and B-011 (distinguishing rejected passkeys from network errors in `AuthService` and `ApiService`), raised the output token caps (10000 for OpenAI-compatible, 8192 for Anthropic), passed local transaction dates and trip statuses to the prompt without amounts, and filtered AI selection mode to incomplete rows.

Key decisions: D-019 (key in Script Properties), D-020 (provider registry), D-021 (review before apply, never overwrite existing tags) and D-022 (editable suggestions, `"No tag"` manual selection, and unticked zero-suggestion rows). Bugs fixed: B-009, B-010 and B-011. The full suite reached 423 tests and `npm run format:check` passed locally on macOS. Deferred: live browser checks for phone layout, viewer passkey refusal, wrong-passkey login message, and editing/`"No tag"` review flows, plus the low-impact edge cases recorded in `docs/edge_cases.md` (E-035 to E-075 where not handled).

## Phase 7: Standard multi-select checkbox interactions

Completed in pull request #24. What was built:

- **Shared range binder (`src/shared/checkbox-range.js`)**: `bindCheckboxRange(container, { onRange })` adds Ctrl/Cmd and Shift+click selection to one group of checkboxes. Checkboxes opt in with `data-select-id`; the current DOM order is the range order; the anchor is a string id, so it survives a re-render or sort; disabled boxes and Select All are excluded; a click without Shift only records the anchor. The binder delegates in the capture phase so checkboxes that stop propagation still reach it, and it leaves the native toggle alone so the clicked box stays in the range.
- **Sortable table and transactions**: row selection ids are normalised to strings, a range updates the selection and checkboxes without a full render, and `onSelectionChange` fires once per range. The transactions desktop table and mobile cards both support the gesture, and the mobile binder rebinds when the display is rebuilt.
- **Filter lists**: the transaction Category and Trip/Event filters, the analysis Category, Trip/Event and derived Type filters, and the analysis trip-type expansion list all support ranges. `getTripsForTypes` in `analysis.logic.js` maps a range of types to visible trips in one pass, matching the single-toggle scope. Select All is excluded and resets the anchor, and search filtering ranges over the visible tags only.
- **Tags, Add Trip and AI review**: the Add Trip type filter ranges over types including `(No Type)`, and the AI review ticks range over enabled rows while skipping rows without a tag. Select all/Clear all resets the anchor.
- **Documentation and tests**: `README.md` describes the gesture, `ARCHITECTURE.md` maps the binder and the new tests, and `docs/edge_cases.md` records the handled and residual cases.

Key decision: D-023 chose the desktop file-manager model. A plain click stays additive, Shift+click applies the clicked box's state to the range, selection outside the range is kept, and the anchor does not move on a range click. Standalone toggles stay out of scope.

Bugs fixed: B-014. The first attempt cancelled the native click and re-applied the clicked box's state in a microtask; a real browser restored the previous state, so the clicked transaction box stayed unchecked. The binder now leaves the native toggle alone, and `SortableTable.handleRowSelect` ignores the duplicate change report so a range still notifies once. The two Phase 7 tests written for the cancelled-click approach were replaced; no pre-phase test changed.

The suite grew from 446 to 506 tests. All parts were approved by fresh reviewers, and `npm test` and `prettier --check .` pass locally on macOS (Node v26.12.1). Residual low-risk cases are recorded as E-087 (a row or card click does not move the anchor), E-088 (the mobile Select All Visible/Clear buttons and leaving selection mode can leave a stale anchor), E-093 (a second `AnalysisFilters.render()` drops search listeners), E-097 (a blank Type is not range-selectable) and E-098 (a Type named `__NO_TYPE__` collides with the sentinel).

## Phase 8: CI testing and gated deployment

Merged in pull request #25. What was built:

- **Toolchain pinning (`package.json`, `package-lock.json`, `.nvmrc`)**: Prettier `^3.10.2` is a development dependency and the format scripts use the local binary instead of `npx -y prettier@3`; `npm run check` runs the tests and the format check together; `.nvmrc` holds `22` and `engines.node` is `>=22.6`, matching D-008.
- **CI workflow (`.github/workflows/ci.yml`)**: replaces `sync.yml`. The `Verify` job runs on `ubuntu-latest` for every pull request and every push to `main`, with the Node version from `.nvmrc`, `npm ci`, `npm test` and `npm run format:check`, read-only permissions, a ten-minute timeout and concurrency that cancels superseded pull-request runs. The `sync` job needs `Verify` and force-pushes `main` to `UMHC/umhc-treasury` with `DESTINATION_TOKEN`, only on a push to `main` from `LucasHolik/umhc-treasurer`.
- **Branch protection**: `main` now requires the `Verify` check, with `strict` false, administrators able to bypass, and force pushes and deletions disabled.
- **Documentation**: `AGENTS.md` section 3 and section 10, `ARCHITECTURE.md` (tests and deployment) and `README.md` describe the new flow. D-024 supersedes the test-CI part of D-002; D-025 records the toolchain pinning.
- **B-015**: `npm audit` reports a high severity advisory in `ws`, a development-only transitive dependency of happy-dom; recorded open.

Key decisions: D-024 (one workflow, pull-request checks plus a deployment gate, Ubuntu and Node 22 only) and D-025 (pin Prettier, add `.nvmrc` and `engines`).

Checks: 506 tests pass locally on macOS (Node 26.12.1). The pull request's `Verify` run passed in 16 seconds with no deprecation annotation, and `sync` was skipped on the pull request. Deferred: B-015, and Windows or macOS runners, which local runs continue to cover.

## Phase 9: Clear the `ws` advisory (B-015)

Completed in pull request #26. `npm update ws` moved the development-only
transitive `ws` from 8.22.0 to 8.23.2 within happy-dom's existing `^8.21.0`
range, changing `package-lock.json` only. `package.json`, happy-dom and the
shape of the dependency graph are unchanged, and no `overrides` entry was
needed. `npm audit` and `npm audit --omit=dev` report zero vulnerabilities,
`npm ls ws` resolves to a single 8.23.2, and the suite still passes 506 tests.
B-015 is fixed. Key decision: none beyond B-015; the fix stays lockfile-only.

## Phase 10: Trip/Event tag sort stability

Completed in pull request #27. The Trip/Event table's Status and Type columns
now sort by the committed values in the store, while their cells still show a
pending change. Cycling a status or assigning a Type no longer moves the row
until the save reloads the data. Renames are resolved back to the committed
name for sorting. `getCommittedTripSortValues` in `tags.logic.js` provides the
sort keys, and `tags.list.js` uses them for those two columns.

Fix: B-016. Decision: D-026. Tests cover pending status and Type changes,
pending renames, and the new sort after saving and reloading. The suite passes
511 tests locally on macOS with Node v26.12.1, and formatting is clean.

## Phase 11: Backup and restore from Google Sheets

Completed in pull request #28. What was built:

- **Backup format and validation (`google-apps-script/Config.gs`, `Service_Backup.gs`, `Backup.gs`)**: defined canonical headers and split types shared with `Service_Tags.gs` and `Service_Split.gs`, added `BACKUP_CONFIG`, implemented the versioned v1 JSON envelope (`umhc-treasurer-backup`) with tagged ISO UTC `Date` encoding, key-order-independent canonical SHA-256 checksum and a 25 MiB UTF-8 byte limit, and added read-only `previewRestore` (blocking malformed input while surfacing imperfect-database anomalies and missing destination passkeys as warnings) and `getStatus`.
- **Backup download (`google-apps-script/Service_Sheet.gs`, `Service_Backup.gs`, `Backup.gs`)**: added a raw read-only snapshot of `Finances`, `Tags`, `Split Transactions` (excluding `PENDING` rows) and `Config` opening balance in stored order, omitting passkeys, sessions, AI keys and unrelated tabs. `exportBackup` runs under one `Service_Lock.withScriptLock` call, refuses while a restore is marked in progress, and returns a downloadable JSON payload without writing to Google Drive.
- **Fail-closed restore and API guard (`google-apps-script/Service_Sheet.gs`, `Service_Backup.gs`, `Code.gs`, `Service_AI.gs`, `Backup.gs`)**: added raw tab replacement writers preserving passkeys and unrelated tabs, migrating legacy `Config` layout without losing passkeys, sanitising formula-leading strings and preserving leading apostrophes and `Date` cells. `restoreBackup` requires the exact confirmation phrase `RESTORE`, sets the persistent Script Properties marker (`BACKUP_RESTORE_IN_PROGRESS`) before writing and clears it only after canonical read-back verification. Protected `Code.gs` routes and `Service_AI.gs` check the marker under the script lock (blocking reads, writes, tag suggestions and login while leaving `ping` and `logout` available, and releasing the lock before external AI calls); retrying the same backup is the recovery path.
- **Google Sheets menu and sidebar (`google-apps-script/Service_Sheet.gs`, `Backup.gs`, `BackupUI.html`)**: mounted the custom **Backup and restore** menu (`onOpen` / `openBackupSidebar`) opening a self-contained sidebar over `google.script.run` (no external scripts, styles or network requests; `textContent` and DOM APIs only; local Blob download; preview and `RESTORE` confirmation; verified marker-state reporting on failure). No public JSONP actions were added and `src/` is unchanged. Updated `ARCHITECTURE.md`, `README.md`, `google-apps-script/README.md` (exact files to paste, redeploy requirement, owner-only boundary, off-Drive storage note, fresh-spreadsheet recovery steps and manual verification checklist) and `docs/edge_cases.md` (E-104 to E-117).

Key decisions: D-027 (spreadsheet-bound Apps Script, superseding D-016), D-028 (versioned, checksummed raw JSON snapshot excluding secrets), D-029 (fail-closed, confirmed, rerunnable restore) and D-030 (serialise `login` and `suggestTags`'s tag read with the script lock, releasing before `UrlFetchApp.fetch`; replaced `"suggestTags takes no script lock"` in `tests/backend/ai.test.js` with user approval).

Tests and checks: added `tests/backend/backup-format.test.js`, `backup-export.test.js`, `backup-restore.test.js` and `backup-ui.test.js`. The full suite grew to 571 passing tests and `npm run format:check` passed in the Linux cloud container. The user manually verified the deployed Google Sheets menu, sidebar, backup and restore flow in Google Sheets. Deferred / residual: E-114 (numeric- or date-looking string in a non-Date column under `"General"` format in real Google Sheets, which fails closed if coerced on read-back); automated UI tests simulate `BackupUI.html` in Node with fakes and happy-dom rather than driving a live Google Sheets UI.

## Phase 12: Tags status and committee-year filtering

Completed in pull request #29. What was built:

- **Committee-year parser and pure tag-filtering logic (`src/core/committee-year.js`, `src/features/tags/tags.logic.js`)**: added pure frontend-only `N/N+1` committee-year extraction (`extractCommitteeYear`, normalising `YY/YY`, `YYYY/YY`, `YYYY/YYYY` and hyphenated variants to `YY/YY`, rejecting non-consecutive pairs, 3-part dates and long digit runs without regex lookbehind for Safari 14.1+ compatibility), newest-first sorting with a 70/69 century pivot and `NO_COMMITTEE_YEAR` sorted last (`compareCommitteeYears`, `getLatestCommitteeYear`, `formatCommitteeYearLabel`), and shared pure filtering and filtered Trip Type roll-up helpers (`createDefaultTagFilters`, `normaliseTagFilters`, `isTagFilterActive`, `resolveTripCommitteeYear`, `getAvailableTagYears`, `getCommittedTripFilterValues`, `matchesTripFilters`, `filterVisibleTags`, plus optional `filterOptions` on `calculateTagStats` returning `matchingTripSet`). All lookups guard against prototype-property names (`E-035`, `E-119`), and filter/year evaluation stays anchored to committed tag data so pending status, Trip Type or rename edits never make rows disappear mid-edit (`D-026`, `E-120`).
- **Tags filter panel component and styles (`src/features/tags/tags.filters.js`, `src/features/tags/tags.css`)**: built the responsive `TagsFilters` component (plus shared `buildTagFilterSummaryItems`) with multi-select Status and Committee Year checkbox groups wired to `bindCheckboxRange` (`D-023`), the **Current year** quick toggle targeting the latest detected `N/N+1` year, **Reset filters**, an in-app `?` help modal (`ModalComponent.alert`) explaining how filtering and year detection work, and `MobileDisclosureComponent` summary chips on narrow viewports (`D-004`). Avoided CSS `:has()` for Safari 14.1+ compatibility and suppressed trailing native `change` events after Shift+click ranges (`E-122`).
- **Shared wiring across Tags views (`src/features/tags/tags.component.js`, `tags.list.js`, `tags.sublist.js`)**: connected one shared filter state across **Trip Types**, **Trip/Event Tags** and the Trip Type drill-down (`TagsSubList`), hiding the filter bar on **Category Tags**. Trip Types recalculate totals from matching trips, hide `0`-use Types outside Edit Mode whenever any filter is active (`3A`), keep empty Types and newly queued `add` tags manageable in Edit Mode (`E-121`), preserve range anchors and mobile disclosure state across filter updates, search typing and tab switches while tearing down cleanly on non-filter views (`E-124`), and show a read-only active-filter summary strip in `TagsSubList` whose rows reconcile with the Trip Type totals. Updated `ARCHITECTURE.md`, `README.md`, `docs/edge_cases.md` (`E-118` to `E-124`) and `docs/bugs.md` (recorded pre-existing low-severity `B-017`, `TagsList` viewport resize listener firing on non-list views).

Key decisions: D-031 (frontend-only `N/N+1` committee-year detection from Trip Type names with fallback to Trip/Event names then `No year`, and **Current year** selecting the latest detected year) and D-032 (shared status/committee-year filters across Trip Types, Trip/Event Tags and drill-down, hidden on Category Tags, option 3A empty-type hiding outside Edit Mode, and `D-026` committed-value stability).

Tests and checks: added `tests/core/committee-year.test.js`, `tests/features/tags/tags.filters.test.js` and `tests/features/tags/tags.filtering.test.js`, and extended `tests/features/tags/tags.logic.test.js` without modifying any existing tests. The suite grew from 571 to 615 passing tests and `npm run check` (`npm test` + `npm run format:check`) passed in the Linux cloud container (`Node.js v22.23.5`). Deferred / residual: E-123 (`TagsFilters.destroy()` during a multi-turn initial network fetch of `modal.css`, low risk), B-017 (pre-existing `TagsList` viewport resize listener on non-list views, low severity), and live browser visual checks (manual per D-008).

## Phase 12b: Align Tags filtering UI with the site design system

Completed in pull request #29 alongside Phase 12. What was built:

- **Desktop filter bar, inset checkbox lists, shared buttons and page order (`src/features/tags/tags.list.js`, `tags.filters.js`, `tags.css`)**: moved `.tags-filters-slot` above `.tags-search-row` on desktop so the page order matches `Tabs -> Filters -> Search -> Table` used on Transactions and Tags -> Add Trip. Styled `.tags-filters--desktop` to match `.transaction-controls`, stacked groups vertically under `.control-label`-style headings, replaced `999px` capsule pills with `#1a6b10` inset checkbox boxes and flat `.tag-checkbox-item`-style rows (using dedicated `.tags-filter-*` classes so dynamically injected `analysis.css` never overrides Tags filter heights), added shared `.secondary-btn` classes to **Current year** and **Reset filters** (with a `.tags-filter-btn:disabled:hover` guard, `E-125`), and matched `.tags-filter-help-btn` to `.refresh-btn`. Kept all existing DOM/test hooks intact and avoided CSS `:has()` and `:focus` suppression so Safari 14.1+ stays supported (`D-004`).
- **Mobile disclosure and Trip Type drill-down summary banner (`src/features/tags/tags.css`)**: aligned `.tags-filters-disclosure` with `.tags-mobile-toolbar`, enabled clean wrapping in `.mobile-disclosure__header`, aligned mobile group labels with `.tags-mobile-field__label`, used 1-column Status and 2-column Committee Year inset checkbox grids on `<= 768px` viewports, met the `40px` (`--mobile-control-height`) touch-target standard across checkbox rows and action/help buttons, and moved `.tags-sublist-filter-summary` onto the dark neutral `.stats-summary` surface with uppercase label styling for high chip contrast on desktop and mobile. Updated `ARCHITECTURE.md` and `docs/edge_cases.md` (`E-125`, `E-126`).

Key decisions: followed existing `D-004`, `D-023`, `D-026`, `D-031` and `D-032`; styled **Reset filters** with the non-destructive `.secondary-btn` gold outline rather than danger red, and left `src/features/tags/tags.sublist.js` untouched because `createCompactSummaryRow` already exposed the needed styling hooks.

Tests and checks: appended tests to `tests/features/tags/tags.filters.test.js` and `tests/features/tags/tags.filtering.test.js` without modifying any existing tests. The suite grew from 615 to 619 passing tests and `npm run check` (`npm test` + `npm run format:check`) passed in the Linux cloud container (`Node.js v22.23.5`). The user manually verified the UI, including mobile mode. Deferred / residual: E-126 (long two-status summary chips inside the collapsed `.tags-filters-disclosure` header inherit `white-space: nowrap` from `src/shared/mobile-disclosure.css` and can clip on very narrow ~320px phones, low severity) and B-017 (pre-existing `TagsList` resize listener, low severity).
