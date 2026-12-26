# Plan

Detailed plan for the current phase only. The grand plan is in
[`rough_plan.md`](rough_plan.md).

## Phase 11: Backup and restore from Google Sheets

**Goal.** Add a **Backup and restore** tool to the bound Apps Script project so
the owner can download a complete JSON backup from the spreadsheet and restore
the database from that file. The tool is reached from a custom menu inside
Google Sheets, uses Apps Script's own client/server channel and adds no routes
to the public JSONP API.

**Design decisions.** D-027 puts both tools in the spreadsheet-bound script
and supersedes D-016. D-028 defines the versioned backup format. D-029 defines
restore's fail-closed, rerunnable behaviour.

**Scope.** Changes are in `google-apps-script/` and its Node tests. The static
frontend, `src/`, the public action allow-lists and the JSONP wire format do
not change. No dependency is added. All Spreadsheet cell access stays inside
`Service_Sheet.gs`; `Service_Backup.gs` orchestrates format, lock, marker and
replacement through that service. The existing rule that `LockService` is only
touched by `Service_Lock.gs` also stays in force.

**Service interface.** `Service_Backup` is the deep module at the centre of the
phase:

- `getStatus() -> { restoreInProgress: boolean }`
- `previewRestore(jsonText) -> { success, preview?, errors?, warnings?, message? }`
- `exportBackup() -> { success, filename?, json?, message? }`
- `restoreBackup(jsonText, confirmation) -> { success, message?, restored? }`

`previewRestore` returns `preview` with `exportedAt`, a count for each of
Finances, Tags and Split Transactions, and `hasPasskeys` for the destination.
`errors` blocks a restore; `warnings` describes suspicious but restorable
data. The thin top-level functions in `Backup.gs` are the entry points the
sidebar calls through `google.script.run`:
`getBackupStatus()`, `downloadBackup()`, `previewBackupRestore(jsonText)` and
`applyBackupRestore(jsonText, confirmation)`.

### Part 1: Define and validate the backup format

**Complexity:** standard

**Goal.** Establish one canonical schema for the app's stored data and let the
script inspect a backup file safely before anything is written.

**Changes.**

- In `google-apps-script/Config.gs`, make the Finances, Tags and Split
  Transactions schema explicit: sheet names, ordered headers and split type
  values. Update the current header definitions in `Service_Tags.gs` and
  `Service_Split.gs` to use those same arrays, with no behaviour or wire-shape
  change. Add backup constants for the format name
  `"umhc-treasurer-backup"`, version `1`, the 25 MiB limit, the
  `"RESTORE"` confirmation phrase and the Script Properties marker key.
- Add `google-apps-script/Service_Backup.gs` with the JSON cell codec,
  canonical serialisation and SHA-256 checksum helpers kept private, and the
  `previewRestore` and `getStatus` methods. The envelope is
  `{ format, version, exportedAt, data, checksum }`, where `data` holds
  `finances`, `tags`, `splitTransactions` and `openingBalance`. Each sheet has
  ordered `headers` and `rows`. Strings, finite numbers, booleans and `null`
  stay JSON scalars; a Date uses the tagged object
  `{ "type": "date", "value": "<ISO UTC>" }`. The checksum covers all envelope
  fields except `checksum`, in a serialisation independent of object key
  insertion order. PENDING split rows are never part of `data`.
- `previewRestore` rejects invalid JSON, a file over the limit, wrong format
  or version, checksum mismatch, missing or unknown data sections, headers in
  the wrong order, rows with the wrong width and unsupported cell types or
  dates. It never writes cells, properties or the marker. Missing or blank
  tag references, unknown trip statuses, split rows without their matching
  SOURCE or CHILD rows, child amounts that do not reconcile, and an
  unparseable opening balance become warnings, not errors: a backup of an
  already imperfect database must still be restorable. It also warns when
  the destination has no passkeys, because passkeys are not in the file.
- In `google-apps-script/Backup.gs`, add the thin callbacks
  `previewBackupRestore(jsonText)` and `getBackupStatus()`. They do not expose
  any action to `Code.gs`.
- Extend `tests/backend/harness.js` with a small way to invoke a named global
  function in the loaded Apps Script context so tests exercise the same
  top-level entry points that `google.script.run` will call.

**Tests.** Add `tests/backend/backup-format.test.js` covering a valid empty
backup and a populated backup with every supported cell type, including a
Date; key-order-independent checksum verification; invalid JSON; oversized
input; malformed envelope; unknown version; checksum mismatch; missing,
unknown or reordered headers; wrong row widths; unsupported cell types and
invalid dates; and warning-only cases for broken tag and split relationships
and an unparseable opening balance. Assert that preview and status change
neither sheets, Script Properties nor the marker. The "a backup of an
imperfect database still validates with warnings" test is required so strict
validation cannot make real backups unrestorable.

**Acceptance criteria.** A valid v1 backup produces a preview with counts and
warnings; every listed malformed case produces a clear validation error
before any write; no existing behaviour or test changes; and `Backup.gs`
contains no `SpreadsheetApp` access and no public API action is added.

**Existing tests affected.** None.

**Status.** done

### Part 2: Download a complete backup

**Complexity:** standard

**Goal.** Read the stored database once, consistently, and return a
downloadable JSON file without touching the public API.

**Changes.**

- In `google-apps-script/Service_Sheet.gs`, add the raw snapshot read used by
  backup. It reads the actual values of Finances, Tags and Split Transactions
  in stored order, the opening balance cell and whether the two passkey cells
  are present. It does not use the merged, sorted or paginated frontend
  views. It excludes PENDING split rows by the Split Type column. A missing
  app tab is an empty dataset with canonical headers; if a present tab has
  mismatched headers, export fails with a message naming the tab rather than
  mislabelling its columns. It never includes passkey values, Script
  Properties, sessions or cache data and does not write any cell.
- In `Service_Backup.gs`, implement `exportBackup`. It runs inside one
  `Service_Lock.withScriptLock` call, checks the restore marker inside that
  lock and refuses while a restore is marked, reads the snapshot, encodes the
  cells and builds the envelope and checksum. Use one timestamp for
  `exportedAt` and the filename, for example
  `umhc-treasurer-backup-2026-12-25T191149Z.json`. If the JSON exceeds the
  25 MiB limit, return a clear error and no partial file. It returns the JSON
  text; it does not write to Drive.
- In `Backup.gs`, add `downloadBackup()` delegating to `exportBackup`.
- Extend the backend fakes only as needed for whole-sheet raw reads and
  Script Properties marker assertions. Existing tests and fakes must keep
  their current contracts.

**Tests.** Add `tests/backend/backup-export.test.js` covering raw row order
and values; a split group with SOURCE and CHILD rows while PENDING rows are
omitted; opening balance and a Date cell round-tripping through encoding;
missing tabs treated as empty; mismatched headers refusing export; tampered
or non-finite cells failing rather than serialising silently; passkey values,
AI keys, sessions and unrelated tabs absent from the JSON; export not sorting
or changing the sheet; an empty database; the size limit; refusal while a
restore is marked; and one lock covering the whole read. The passkey-absence
test must assert both that the values are not present and that export did not
clear or rewrite the cells.

**Acceptance criteria.** Download contains every app-owned cell within the
defined schema, in stored order, with no PENDING rows or secrets. It performs
no writes and is refused when a restore is in progress. Existing tests pass
unchanged.

**Existing tests affected.** None.

**Status.** done

### Part 3: Restore safely and fail closed

**Complexity:** high

**Goal.** Replace all app data from a validated backup while a marker keeps
the public app from serving a partial restore, and make retrying the same
restore the recovery path.

**Changes.**

- In `Service_Sheet.gs`, add the raw replacement operations for the three app
  tabs. They create a missing app tab, clear the complete contents of each
  existing app-owned tab, write the canonical header row and every row in
  order, and apply the date column text format used by the current sheet
  writers. Formula-leading strings go through the existing sheet
  sanitisation so a backup cannot inject a formula; stored Dates are restored
  as Dates and blanks as blanks. They also prepare the Config layout without
  overwriting either passkey, write only the opening balance, and expose a
  raw read-back for verification. All `SpreadsheetApp` calls stay in this
  file. These are low-level restore writers, not calls to `saveData`,
  `processTagOperations`, split creation or other normal business operations.
- In `Service_Backup.gs`, implement `restoreBackup(jsonText, confirmation)`:
  1. Validate the whole file and require the exact confirmation phrase
     before setting a marker or writing anything. A wrong phrase or invalid
     file leaves the sheet and marker untouched.
  2. Acquire the shared script lock. Within it, set the persistent restore
     marker in Script Properties before the first write. An existing marker
     does not block a new restore; it means a previous attempt needs to be
     completed.
  3. Replace all data through `Service_Sheet`, read the sheet back and
     compare the canonical data with the backup. Only after they match, clear
     the marker and return the restored counts. Clear the marker last.
  4. On any write, read-back or verification error, leave the marker set and
     return a failure that tells the owner the restore is incomplete and that
     the same file can be run again. Do not present an in-memory rollback as
     success and do not clear the marker in a `finally` block. Log no row
     values or secrets.
- In `Service_Backup.gs`, use `getStatus` to report the marker. The marker
  belongs only in Script Properties, so it is not exported, overwritten by a
  restored Config tab or lost by clearing a sheet.
- In `Code.gs`, refuse protected action requests while the marker is set.
  All data reads and writes, tag suggestions, and login are blocked; login
  also writes Config layout, so it is not safe during a restore. Ping and
  logout stay available. Response shape stays the current JSONP error with a
  clear message such as "Database restore in progress. Please try again
  after the spreadsheet owner finishes." The marker check must be serialised
  with the same script lock as the protected operation: a request that
  waited behind a restore that failed must still be refused, not proceed
  against partial data. For `suggestTags`, check the marker under the lock
  guarding its data read and release that lock before calling the provider.
  Do not hold the script lock over an external AI request. No new action is
  added to any allow-list.
- In `Backup.gs`, add `applyBackupRestore(jsonText, confirmation)` delegating
  to `restoreBackup`.

**Tests.** Add `tests/backend/backup-restore.test.js` covering a round trip
that restores into a modified sheet and re-exports equal canonical data;
restoring into missing tabs and an empty Config; clearing surplus rows and
columns in app tabs; leaving unrelated tabs and passkey cells unchanged even
when they were excluded from the backup; restoring a legacy Config layout
without losing passkeys; PENDING rows removed; row and Date order preserved;
formula-leading strings staying literal text; invalid file or wrong
confirmation making no change and setting no marker; a backup of a dirty
database restoring with warnings; and removal of stale data. Use the
harness's write-fault injection to fail midway through replacement and after
the last write but before verification. Assert in every failure case that the
marker stays set, the public app refuses reads, writes, suggestions and login,
ping and logout still work, backup is refused, and a second restore of the
same file succeeds, clears the marker and returns the database to normal.
Also test a pre-existing marker with partial data is accepted by restore,
successful restores leave no marker, and a request cannot pass an earlier
marker check and then run after a failed restore leaves the marker set.

**Acceptance criteria.** A valid backup replaces all app data and preserves
secrets and unrelated tabs; verification passes before the marker clears;
every injected failure leaves the database protected and the same restore
recovers it; the public API has no race that exposes partial data; no restore
path uses the normal save helpers; and existing tests pass unchanged.

**Existing tests affected.** `tests/backend/ai.test.js` (`"suggestTags takes no script lock"`, lines 672 to 688): replaced, with user approval (D-030), by tests asserting that `suggestTags` returns `"System is busy"` while another execution holds the script lock and releases the script lock before calling `UrlFetchApp.fetch`. This reflects Part 3's intentional behaviour change to serialise the restore-marker check under the script lock for `login` and for `suggestTags`'s tag-sheet read while still never holding the lock across the external AI call.

**Status.** done

### Part 4: Add the Google Sheets menu and sidebar

**Complexity:** standard

**Goal.** Make the owner-facing workflow available inside the spreadsheet:
open **Backup and restore**, download a backup, choose a restore file, review
what will happen, confirm, and see errors or success clearly.

**Changes.**

- Add the bound-script menu and sidebar host. Keep `SpreadsheetApp` access in
  `Service_Sheet.gs`: a small host function mounts a custom spreadsheet menu
  named **Backup and restore** with one item, **Open backup and restore**,
  that opens the sidebar named **Backup and restore**. `Backup.gs` holds
  `onOpen()` and the menu callback, which only call that host. The sidebar is
  `BackupUI.html`; no external scripts, styles or network requests are used.
- Build `BackupUI.html` as one self-contained sidebar with two sections:
  - **Download backup** calls `google.script.run.downloadBackup()`, then
    creates a local Blob from the returned JSON and triggers a browser
    download using the returned filename. It must never write the backup to
    Drive. A warning states that the JSON is plaintext financial data.
  - **Restore from backup** accepts a `.json` file through a file input and
    calls `previewBackupRestore` with its text. It shows the exported time,
    the three row counts, warnings and a statement that restore replaces the
    app data while preserving passkeys and unrelated tabs. The confirm button
    stays disabled until the owner types `RESTORE`; it then calls
    `applyBackupRestore`. While a request is running, both sections'
    destructive and download buttons are disabled to prevent overlap.
- On sidebar load, call `getBackupStatus`. If a restore is already in
  progress, show a prominent warning that the database is locked and the
  same backup should be restored again; still allow the file picker and
  restore, but not download.
- Use `textContent` and DOM APIs, never `innerHTML`, for values originating
  from a file or server response. Distinguish structured `{ success: false }`
  results from `google.script.run` transport failures. On restore success,
  tell the owner to reload the main app; on failure, say whether the marker is
  still set and what to do next rather than claiming the data is unchanged.
- Add tests in `tests/backend/backup-ui.test.js` for the menu registration,
  sidebar HTML service call, callback delegation and status handling, using
  small fakes for `SpreadsheetApp.getUi()` and `HtmlService` rather than
  changing production testing seams. The sidebar script itself is manually
  checked in Google Sheets; no test claims to drive a real Google UI.
- After the part is approved, the overseer updates `ARCHITECTURE.md`, the
  root `README.md` and `google-apps-script/README.md`. The deployment guide
  must state the exact files to paste, that the web app must be redeployed so
  the restore guard is live, that the spreadsheet and script remain
  owner-editable only, how to save a backup somewhere other than the same
  Drive account, and the recovery steps for a fresh spreadsheet: create the
  sheet, paste the script files, set the passkeys, open **Backup and
  restore**, restore the JSON, and redeploy/update the connection if the URL
  changes.

**Tests.** Menu registration and callback wiring tests; server callback tests
confirming the sidebar calls the same functions covered by the backend
suite. Manual verification checklist in the deployment guide: see the menu
after reopening the sheet; download a backup and inspect it; restore into a
changed copy and see the original rows, tags, splits and opening balance
return; passkeys still work afterwards; an invalid file shows validation
details with no change; cancel or a wrong confirmation does not restore.
The agent must record any step it could not perform in real Google Sheets;
it must not report that checklist as run when it was only simulated.

**Acceptance criteria.** The menu opens the sidebar in the bound script, the
download produces a local JSON file with no Drive write, restore preview and
typing `RESTORE` drive the validated server path, status and errors are
understandable, no new public route exists, and the guide contains the
owner-only and fresh-spreadsheet instructions. Automated tests pass and the
real-Sheets limitation is reported honestly.

**Existing tests affected.** None.

**Status.** todo
