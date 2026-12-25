# Rough plan

The grand plan for the repository. It stays high level: the end goal and the
phases on the way there. `plan.md` holds the detail for the current phase only.

## End goal

A zero-cost, browser-based financial manager for the UMHC treasurer: a static
frontend on GitHub Pages, a Google Apps Script API and a Google Sheet as the
database. It should be quick enough to use after every training session, safe
enough to give helpers view-only access, and documented well enough that the
next treasurer, or a fresh agent, can take it over.

Success looks like: the treasurer can import a bank statement, tag, split and
analyse transactions, and trust the balance; a viewer can look without changing
anything; and nobody pays for hosting or a database.

## Phases

### Phase 1: Adopt the agent workflow (done)

Add `AGENTS.md` and the seven planning files, fill in the project-specific
section, and make the checks it documents pass. Definition of done: the change
is merged, `npm run format:check` is green on `main`, and a fresh agent can
start from `plan.md` without asking what happened last time.

### Phase 2: Move the test suite to Node (done)

Merged in pull request #4. The browser-only self-test suite and the Settings
Diagnostics screen were replaced by a Node suite in `tests/`, which mirrors
`src/` and runs on `node:test` with happy-dom. `npm test` runs every test
without a browser or backend. Definition of done met: one command runs all 159
tests. The planning files were aligned with the merged work afterwards.

### Phase 3: Backend test harness (done)

Approved on 2026-11-08 and completed in the Phase 3 pull request.
`tests/backend/` loads the `.gs` files into a Node `vm` with in-memory fakes
and has 47 tests covering the router, roles, auth, sanitisation, locking, tag
batches, splits and the B-002 fix.

### Phase 4: Backend hardening (done)

Completed in the Phase 4 pull request. Fixed B-004 (an unexpected write throw
now rolls the tag batch back inside the lock, including a sort throw), B-003
(reserved-word JSONP callbacks fall back to `callback`) and B-005
(`getSplitHistory` no longer returns `total`, which counted hidden PENDING
rows; D-017). B-006 records a residual tag-helper window.

### Phase 5: Fix B-006, tag delete and rename rollback (done)

Completed in the Phase 5 pull request. `_deleteTag` restores external rows
when the Tags write throws; `_renameTag` reverts partial external writes and
reports inconsistency when a revert fails; `_runTagBatch` retries a failed
delete or rename compensation. B-007 remains open.

### Phase 6: AI tag suggestions (done)

Completed across pull requests #16, #17, #18 and #19, and retired to
[`completed_plan.md`](completed_plan.md). An editor can filter to incomplete
transactions, select rows, request LLM suggestions from the Apps Script backend
using Script Properties (D-019, D-020), review, edit, clear or manually fill
`"No tag"` fields in the review dialog while keeping existing tags read-only
(D-021, D-022), and save ticked rows through the normal `updateExpenses` path.
All backend and frontend logic, `TagSelector` and review dialog tests pass (423
tests total).

### Phase 7: Standard multi-select checkbox interactions (done)

Completed in pull request #24. Plain click toggles one box, Ctrl/Cmd+click
toggles one box without clearing the others, and Shift+click applies the
clicked box's state to every enabled box between the anchor and the click. It
works in the transactions table and mobile cards, the ledger filters, the
analysis filters and trip-type expansion, the Tags, Add Trip type filter, and
the AI review ticks. Standalone toggles stay as they are. The full suite has
506 tests and passes locally, and formatting is clean.

### Phase 8: CI testing and gated deployment (done)

Completed in pull request #25. Added a test workflow so that pull requests are
checked before they merge and the mirror to `UMHC/umhc-treasury` can only run
after the test suite and the formatting check pass on the pushed commit. Pinned
the toolchain so CI and local run the same Prettier and Node versions, and
enabled branch protection on `main` requiring the `Verify` check (D-024,
D-025).

### Phase 9: Clear the `ws` advisory (done)

Raised the development-only transitive `ws` dependency from 8.22.0 to 8.23.2
so that `npm audit` is clean (B-015). The change was lockfile only, `npm audit`
reports no vulnerabilities, and the suite passes.

### Phase 10: Trip/Event tag sort stability (done)

Sorting the Trip/Event tag list by Status or Type must not move a row while
that tag's status or type is being changed and has not been saved. Definition
of done: the row keeps its position until the change is saved and the data
reloads, with a regression test.

### Phase 11: Backup and restore from Google Sheets

Give the owner a **Backup and restore** tool in the spreadsheet-bound Apps
Script project. The owner can download a versioned JSON backup of all app
data and restore it from that file without exposing a restore route on the
public web app. A restore preserves passkeys, refuses invalid files, is
blocked from showing partial data if it fails and can be retried safely. This
reopens backup and restore (D-016 was superseded by D-027); the public JSONP
API and the static frontend keep their current routes.

Definition of done: the spreadsheet menu opens a sidebar that downloads a
complete backup, validates a chosen file and restores it after explicit
confirmation; backend tests cover export, validation, replacement, the
in-progress guard and recovery after a failed write; the owner has a manual
checklist and deployment instructions; and the real Google Sheets check is
reported honestly, including whether it was run outside the agent.

### Phase 12 and beyond

To be agreed with the user. Features go here before any code is written, and
this file is updated whenever direction or scope changes.
