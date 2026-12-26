# Edge cases

Known edge cases, grouped by module, with how each one is handled. Test names
are from the Node suite in [`tests/`](../tests/), which mirrors `src/`; run it
with `npm test`. "Backend only" means there is no automated test for it yet.

## Trip status

### E-001: A Trip/Event tag has no status, or an unrecognised one

**Situation.** `TripStatusMap` has no entry for a trip, or the sheet contains a
typo such as `completed`.

**Expected.** Treat it as Active, so the tag stays visible when tagging. A typo
must never hide a tag someone needs.

**Status.** Handled (`tests/core/trip-status.test.js`). Tests:
"normaliseTripStatus defaults missing/unknown to Active", "normaliseTripStatus
keeps known statuses".

### E-002: A trip is Completed or Completed Investment

**Situation.** The status marks the trip as past.

**Expected.** Keep the tag available but hide it behind the past-tags toggle in
the tag selector, rather than deleting it. The transaction and filter screens
can still show past trips explicitly.

**Status.** Handled (`tests/core/trip-status.test.js` and
`tests/features/transactions/transactions.logic.test.js`). Tests:
"partitionTripsByStatus splits current and past", "buildTripSelectorOptions
hides past trips behind hints".

### E-003: A non-string value appears in the trip list

**Situation.** Bad sheet data puts a number or object where a tag name should
be.

**Expected.** Drop the entry instead of rendering `[object Object]` or throwing.

**Status.** Handled (`tests/core/trip-status.test.js`). Test:
"partitionTripsByStatus drops non-strings and bad input".

## Financial logic

### E-004: The opening balance is a numeric string, empty or garbage

**Situation.** The Config sheet holds `"250.5"`, an empty cell, or text that is
not a number.

**Expected.** Parse a plain numeric string, and use 0 for anything unparseable.
The dashboard must still render.

**Status.** Handled (`tests/core/financial.logic.test.js`). Test: "opening
balance accepts strings, garbage becomes 0".

### E-005: The opening balance contains a thousands separator

**Situation.** Config!C2 is stored as text, for example `"1,200"`. The server
parses it with `parseFloat` in `Service_Sheet.getOpeningBalance()`, which stops
at the comma and returns 1.

**Expected.** Read it as 1200, or reject it clearly, rather than showing a
balance that is out by 1199.

**Status.** Handled. Test: "a text opening balance of 1,200 is read as 1200"
(`tests/backend/opening-balance.test.js`).

### E-006: Manual rows sit before the opening balance

**Situation.** `Type` is `Manual` for historical rows that are already reflected
in the opening balance.

**Expected.** Include them in income and expense totals, but invert their net
effect in the adjusted opening balance, so the current balance is not
double-counted.

**Status.** Handled (`tests/core/financial.logic.test.js`). Tests: "manual rows
cancel out of the current balance", "manual-only ledger returns to the opening
balance".

## State and store

### E-007: A subscriber throws during a notification

**Situation.** One component's render fails.

**Expected.** The remaining subscribers still run, so one broken view does not
freeze the others.

**Status.** Handled (`tests/core/state.test.js`). Test: "a throwing subscriber
does not block later subscribers".

### E-008: A caller tries to set a reserved or invalid key

**Situation.** `setState("__proto__", ...)`, `constructor`, `prototype`, a
non-string key, or a value that cannot be cloned.

**Expected.** Reject it (throw) rather than poisoning the store.

**Status.** Handled (`tests/core/state.test.js`). Test: "reserved and invalid
keys are rejected".

### E-009: State values contain circular references

**Situation.** A cloned or compared value refers back to itself.

**Expected.** Clone and compare without infinite recursion.

**Status.** Handled (`tests/core/utils.test.js`). Tests: "deepEqual handles
circular references", "deepClone clones Date, Map, Set and circular refs".

## Splits

### E-010: A SOURCE row has no CHILD rows

**Situation.** Split history has a SOURCE row but the children are missing, for
example after a failed write.

**Expected.** Keep the original Finances row, so the money does not disappear
from the ledger.

**Status.** Handled (`tests/services/transaction.service.test.js`). Test:
"mergeSplits keeps a SOURCE row that has no children".

### E-011: The same split group appears more than once

**Situation.** Raw expenses contain more than one row with the same
`Split Group ID`.

**Expected.** Inject the group's children once, not once per row.

**Status.** Handled (`tests/services/transaction.service.test.js`). Test:
"mergeSplits injects each group's children only once".

### E-012: A split write fails after the PENDING marker is written

**Situation.** The Apps Script execution dies between marking rows PENDING and
promoting them.

**Expected.** History reads hide PENDING rows. The next split write sweeps
PENDING rows older than 10 minutes, so no orphan children remain.

**Status.** Handled. Test: "history reads hide PENDING rows and a later split
sweeps the stale ones" (`tests/backend/split.test.js`).

## Tags

### E-013: A tag save times out or the network drops

**Situation.** The server may or may not have applied some operations.

**Expected.** Do not guess. Reload from the server and tell the user how many
operations were saved and how many may be in flight. A timeout drops the queue
and leaves edit mode, because replaying an unknown chunk could fail and roll
the batch back; the unsent operations must be re-entered. A network error
keeps every unconfirmed operation pending, because replaying it is safe.

**Status.** Handled (`tests/features/tags/tags.logic.test.js`). Tests:
"resolveSaveFailure: TIMEOUT drops the queue, leaves edit mode, counts ops",
"resolveSaveFailure: TIMEOUT on the last chunk", "resolveSaveFailure: NETWORK
keeps every unconfirmed op pending".

### E-014: A new tag is added and then deleted before saving

**Situation.** The pending queue contains `add` then `delete` for a tag that
never existed on the server.

**Expected.** Cancel both operations.

**Status.** Handled (`tests/features/tags/tags.logic.test.js`). Test:
"optimizeQueue cancels add followed by delete of a new tag".

### E-015: Renames form a chain or a cycle

**Situation.** `A` becomes `B`, `B` becomes `C`, or `A` becomes `B` and `B`
becomes `A`.

**Expected.** Collapse a chain into one rename and drop a cycle entirely.

**Status.** Handled (`tests/features/tags/tags.logic.test.js`). Tests:
"optimizeQueue collapses chained renames", "optimizeQueue removes circular
renames entirely".

### E-016: A rename targets an existing tag

**Situation.** `Snowdon` is renamed to `Yr Wyddfa`, which already exists.

**Expected.** Merge the statistics into the existing tag instead of creating a
duplicate.

**Status.** Handled (`tests/features/tags/tags.logic.test.js`). Test:
"calculateTagStats rename merges into an existing tag".

### E-030: A tag helper throws after changing external rows

**Situation.** `_deleteTag` or `_renameTag` changes Finances or Split
Transactions, then its Tags write throws before the helper returns.

**Expected.** The batch restores every changed row, or the response admits
that the external rows were not reverted.

**Status.** Handled for the late Tags write during delete and for partial
external writes during rename (B-006). A throw inside `removeTagFromSplits`
after a partial split write still cannot report rows, and its guard is
unreachable today because the helper catches its own write errors. A missing
`restoreTagInSplits` helper now refuses the delete before any Split
Transactions row is cleared (B-008), with test "a missing split restore helper
refuses the tag delete" (`tests/backend/tags.test.js`). The B-007 rollback
guard remains as defence in depth for a state public actions no longer reach.

### E-031: The post-loop tag sort throws

**Situation.** Every operation applies, then `_sortTags` throws while writing
the Tags sheet.

**Expected.** The batch rolls back and the lock is released. The last applied
operation may appear once as rolled back and once as failed; that duplicate is
cosmetic and the client reads `appliedOperations`.

**Status.** Handled. Test: "a throw in the post-loop sort rolls the batch
back" (`tests/backend/tags.test.js`).

### E-033: A direct `deleteTag` leaks a partial Tags write

**Situation.** The direct `deleteTag` endpoint calls `_deleteTag` without the
batch snapshot. If the Tags `copyTo` succeeds and the following
`clearContent` throws, the Tags sheet is left partially changed.

**Expected.** Restore the Tags sheet, or report that the data is inconsistent.

**Status.** Not handled. The batch path restores Tags from its snapshot; the
direct endpoint has none. A fail-after-write test could use the harness's
`when: "after"` fault mode.

### E-034: A refused delete still rewrites the Tags sheet

**Situation.** A batch delete is refused by the `Service_Split` pre-flight
because `restoreTagInSplits` is missing. `_runTagBatch` still calls
`_rollbackTagBatch`, which restores the Tags snapshot and reports the rollback
as attempted and successful, appending "Changes reverted." to the message.

**Expected.** No data changes and the response is truthful. The extra write and
the sentence are cosmetic.

**Status.** Not handled, accepted. The refusal happens before any external
write, and the snapshot restore writes the same values back. Low impact; see
B-008.

## Excel import

### E-017: Dates arrive as DD/MM/YYYY, impossible dates, or ISO strings

**Situation.** Bank exports use different date formats.

**Expected.** Convert DD/MM/YYYY, pass YYYY-MM-DD through, and reject impossible
dates such as 31/02 instead of silently rolling them over.

**Status.** Handled (`tests/services/excel.service.test.js`). Tests:
"normalizeDateString converts DD/MM/YYYY with padding", "normalizeDateString
rejects impossible rollover dates".

### E-018: The header is not on the first row

**Situation.** The export has title or account preamble rows above the header.

**Expected.** Find the header row before parsing the data.

**Status.** Handled (`tests/services/excel.service.test.js`). Test:
"parseAndCleanData finds the header after preamble rows".

### E-019: A row continues the transaction above it

**Situation.** A description or note wraps onto the next row with no date.

**Expected.** Merge it into the previous transaction.

**Status.** Handled (`tests/services/excel.service.test.js`). Test:
"parseAndCleanData merges continuation rows without a date".

### E-020: The export uses credit and debit columns

**Situation.** A single amount column is labelled Credit/Debit instead of
separate Income/Expense columns.

**Expected.** Recognise the headers and map them to income and expense.

**Status.** Handled (`tests/services/excel.service.test.js`). Test:
"parseAndCleanData recognises credit/debit column names".

## API and sessions

### E-021: The stored script URL is tampered with

**Situation.** Local storage contains a URL that is not a Google Apps Script web
app.

**Expected.** Reject it at read time as well as at save time.

**Status.** Handled (`tests/services/api.service.test.js`). Tests:
"_validateScriptUrl accepts only Apps Script web app URLs", "_validateScriptUrl
rejects everything else".

### E-022: The server cannot get the script lock

**Situation.** Another write holds the lock for longer than 10 seconds.

**Expected.** Nothing runs. Return "System is busy", set `err.code` to `BUSY`,
and let the client retry or reload safely.

**Status.** Handled. Test: "a held lock makes withScriptLock return the busy
response" (`tests/backend/lock.test.js`).

### E-023: A request times out, so the outcome is unknown

**Situation.** The client gives up before the server answers.

**Expected.** Never apply optimistic state. Reload from the server and tell the
user what is known. For tag batches, a timeout drops the queue and a network
error keeps the unconfirmed operations (E-013).

**Status.** Handled (`tests/features/tags/tags.logic.test.js`). Covered
indirectly by the `resolveSaveFailure` tests above.

### E-024: A read queues behind a write

**Situation.** A read waits for the lock.

**Expected.** The read timeout (30 s) is longer than the lock wait (10 s), so the
user sees "System is busy" rather than a client timeout. Writes get 60 s.

**Status.** Handled (`tests/services/api.service.test.js`). Tests:
"resolveTimeout gives reads 30 s by default", "resolveTimeout gives mutating
requests 60 s".

### E-032: A valid-identifier callback is not callable

**Situation.** A caller sends `callback=arguments`, `callback=window`,
`callback=Math` or another identifier that passes the regex but is not a
function.

**Expected.** The reply is callable, or the name falls back to `callback`.

**Status.** Not handled. B-003 covers reserved words only; a finite denylist
cannot cover every non-callable global. The app always generates a safe name,
so this needs a hand-made or third-party caller.

## Roles

### E-025: The server reports an unknown role

**Situation.** A response contains a role other than `admin`.

**Expected.** Treat the user as a viewer, the least-privileged choice, so a bad
value can never grant edit rights.

**Status.** Handled in `AuthService.buildCurrentUser`; no automated test.

### E-026: A viewer opens the upload hash directly

**Situation.** A viewer types `#upload` or follows an old link.

**Expected.** Redirect to the dashboard, hide the upload nav item, and reject the
write on the server even if the request is made by hand.

**Status.** Handled in `App.js` and `Code.gs`; no automated test.

## Dates and timeframes

### E-027: A date filter boundary falls on a transaction day

**Situation.** A transaction is dated on the first or last day of a range.

**Expected.** Include both boundary days, using local midnight rather than UTC,
so the result does not shift by a day in British Summer Time.

**Status.** Handled (`tests/core/utils.test.js` and
`tests/features/analysis/analysis.logic.test.js`). Tests: "parseDate parses
YYYY-MM-DD as local midnight", "getFilteredData includes both boundary days".

### E-028: An unknown timeframe key reaches the date helper

**Situation.** A saved or malformed preset contains an unrecognised timeframe.

**Expected.** Fall back to the past 30 days instead of returning an empty or
invalid range.

**Status.** Handled (`tests/core/utils.test.js`). Test: "getDateRange falls back
to past 30 days for unknown keys".

## Configuration

### E-029: A sheet still uses the old Config layout

**Situation.** An existing deployment has the initial balance in B1/B2.

**Expected.** Migrate it to C1/C2 on login, idempotently, and do not run the
migration on every read.

**Status.** Handled in `Service_Sheet.gs`; backend only, no automated test.

## AI tag suggestions

### E-035: A Trip/Event is named like an Object property

**Situation.** A tag is literally named `toString`, `constructor` or
`__proto__`, and `TripTypeMap` is a plain object, so `map[trip]` returns an
inherited value.

**Expected.** The prompt shows no inherited Type or Status for that tag; a
genuine own value is still shown.

**Status.** Handled. `_buildPrompt` reads Type and Status through `_ownTagText`,
which uses `Object.prototype.hasOwnProperty.call`. Test: "a trip named like an
Object property picks up no inherited Type or Status" (`tests/backend/ai.test.js`).
A genuine Type or Status for a tag literally named `__proto__` is still lost
when the Tags sheet is read (E-063).

### E-036: `Service_AI.gs` is deployed without the new `Config.gs`

**Situation.** A partial paste leaves `AI_CONFIG` undefined while `Service_AI.gs`
and `Code.gs` are current.

**Expected.** The app still loads, and suggestions report "not configured"
instead of the whole `getAppData` read failing.

**Status.** Handled by `_aiConfigValue` and the `getStatus` try/catch;
`suggestTags` returns `AI_NOT_CONFIGURED`. There is no automated test, because
the backend harness compiles every `.gs` file and a top-level `const` cannot be
hidden at runtime. Verified by inspection and an isolated `vm` run. The guards
cover absence only: a malformed value such as `MAX_DESCRIPTION_LENGTH: 0` is
used as-is, which is reachable only by hand-editing `Config.gs`.

### E-037: Only one tag list has entries

**Situation.** Trips exist but Categories are empty, and every selected row is
missing only a Category.

**Expected.** No provider call, because no valid proposal is possible.

**Status.** Not handled. The plan's shortcut needs both lists to be empty, so
the call happens and the reply is validated to an empty list. It costs one call
and returns no wrong data; a per-row reachability check would avoid it.

### E-038: The same row id appears twice in a batch

**Situation.** A client sends `42` twice, or `42` and `"42"`.

**Expected.** One proposal for the row, carrying the id type the request used.

**Status.** Handled. Reply entries are matched by string id and the first valid
entry wins. `reconcileSuggestions` keeps the first requested entry for a
duplicate id and matches a string reply id to a numeric request; both are tested
in `tests/features/transactions/transactions.suggestions.test.js`. Duplicate rows
inside one outgoing batch are still untested; the client sends each selected row
once.

### E-039: An empty batch on an unconfigured deployment

**Situation.** The action is called with `rows=[]` before any key is set.

**Expected.** `AI_NOT_CONFIGURED`, because configuration is checked before the
empty-batch shortcut.

**Status.** Handled by the order of the checks. Not separately tested, and the
planned client never sends an empty batch.

### E-040: A tag is renamed while a suggestion request is in flight

**Situation.** The prompt offered a tag that no longer exists when the reply is
used.

**Expected.** The stale value is dropped and the rest of the proposal survives.

**Status.** Handled at three layers: the server validates against the live list,
the client reconciles against the store, and `updateExpenses` validates again at
save time. No test covers a mid-flight rename; the unknown-tag tests cover the
outcome.

### E-041: A full batch makes a long JSONP URL

**Situation.** 25 rows with long descriptions travel as query parameters, since
JSONP cannot POST.

**Expected.** The request stays within what Apps Script accepts.

**Status.** Handled per row by `MAX_ROWS` (25) and `MAX_DESCRIPTION_LENGTH`
(200), with no total-size cap. Real bank descriptions are far shorter. If a
statement ever approaches the limit, lower `MAX_ROWS` in `Config.gs`.

### E-042: A tag is added to a row after it was selected

**Situation.** A row is selected while missing a Category. Before the proposal
is applied, a reload or another tab gives it a Category.

**Expected.** The Category proposal is dropped, and a Trip/Event proposal for
the same row still applies.

**Status.** Handled in `reconcileSuggestions`, which accepts a field only when it
is still blank on the current row, and again at the Part 3 merge. Test: "a field
that is no longer blank on the current row is dropped". A change made in another
session that this tab never reloads is the save path's existing last-write-wins
behaviour.

### E-043: A login to a different backend fails to load

**Situation.** The previous backend had AI configured, the next login points at
an older backend, and `getAppData` fails.

**Expected.** AI stays disabled rather than trusting the previous status.

**Status.** Handled by resetting `ai` to the default in both `loadInitialData`
failure paths. There is no App test; verified by inspection.

### E-044: A selected row has no usable id

**Situation.** A ledger row without a numeric or `S-<n>` id reaches the request.

**Expected.** The backend rejects the batch rather than returning a suggestion
without `row`.

**Status.** Handled on the backend. The client assumes every ledger row has an
id, which it does. Low.

### E-045: Income and expense change but the net does not

**Situation.** A row is edited from 10 income and 0 expense to 15 income and 5
expense between selection and apply.

**Expected.** Ideally the fingerprint notices the change.

**Status.** Not handled. The fingerprint is the net amount, as the plan
specifies, so an equal net passes. Rare and low risk.

### E-046: A provider call outlives the client timeout

**Situation.** The provider hangs past the 45 s client timeout.

**Expected.** No data changes, because the action writes nothing, but the
provider call may run to the Apps Script execution limit and be billed.

**Status.** Not handled. Apps Script offers no per-call deadline. Only cost and
latency are affected.

### E-047: An injected `suggest` rejects with a falsy value

**Situation.** A caller supplies a `suggest` function that rejects with
`undefined` or `null`.

**Expected.** The caller can tell that later batches were not sent.

**Status.** Not handled. `collectSuggestions` returns the raw rejection reason,
so `error: undefined` looks like success to a truthiness check. `ApiService`
always rejects with an `Error`, so the planned call cannot hit it. Low.

### E-048: A live tag has outer whitespace

**Situation.** A tag in the Tags sheet has leading or trailing spaces, which is
possible only by editing the sheet directly because the tag UI trims.

**Expected.** The client's match agrees with the backend's exact match.

**Status.** Not handled. `isAllowedTag` trims the proposal but matches the
untrimmed live list, so the backend would accept the tag and the client drops
it. That is a missed suggestion, never a wrong write. Low.

## AI tag suggestions: review panel

### E-049: Focus after Apply

**Situation.** The panel closes, the pending changes render and the save loader
replaces the AI button.

**Expected.** Focus lands somewhere sensible after the save.

**Status.** Not handled. Cancel, Escape and close restore focus to the AI
button; Apply hands over to the save flow and focus can fall back to the page
body. Low.

### E-050: No way to cancel a request in flight

**Situation.** A provider is slow and the user wants to stop.

**Expected.** A way out.

**Status.** Not handled. Both toolbar buttons are disabled while the request
runs, so the 45 s client timeout is the bound. Low.

### E-051: Switching tabs during the request

**Situation.** The user leaves the transactions tab while the provider is
answering.

**Expected.** The reply does not open a panel over another screen.

**Status.** Not handled. The component stays alive across tabs, so the panel can
open over whichever tab is showing, and the return-focus button is in a hidden
section. Low.

### E-052: Tab trap when focus is not inside the panel

**Situation.** A click on a non-focusable part of the panel leaves focus on the
body.

**Expected.** Tab stays inside the panel.

**Status.** Not handled. The trap wraps only when focus is on the first or last
focusable element, the same shape as the shared `ModalComponent`. Low.

### E-053: First-open styling and short viewports

**Situation.** The stylesheet has not loaded when the panel opens, or the
viewport is very short.

**Expected.** The panel is styled on first paint and the notice stays readable.

**Status.** Not handled. `modal.css` is injected at construction but not
awaited, though the panel only opens after a provider request. On a very short
viewport the body has `overflow: hidden` and the notice has no scroll. Phone
layout is unchecked. Low.

## AI suggestions: setup and login errors

### E-054: `Service_AI.gs` is added to an already-authorised deployment

**Situation.** The script was deployed before `Service_AI.gs` existed, then the
file is pasted and the deployment updated.

**Expected.** The owner is told to grant the external-request permission from
the editor, because a web-app request cannot show a consent screen and a
redeploy does not grant it.

**Status.** Handled by the `authorizeAi` function and the backend guide. The
Google consent screen itself cannot be exercised outside the editor, so there is
no automated test for the grant.

### E-055: `Unauthorized` covers more than a wrong passkey

**Situation.** The server returns the same `Unauthorized` for a wrong passkey,
the ten-attempt lockout, clock skew beyond 300 seconds and a missing passkey
configuration.

**Expected.** The login message does not insist the passkey is wrong.

**Status.** Handled by "The passkey was not accepted. Please check it and try
again, or wait a few minutes if it keeps failing." A missing passkey
configuration still needs the owner to fix the Config sheet.

### E-056: A thrown provider error contains more than the key

**Situation.** A `UrlFetchApp` exception message includes text other than the
key, possibly a description if the provider echoed one.

**Expected.** No key, prompt, description or reply reaches the log.

**Status.** Partially handled. `_redactError` replaces the key, collapses
whitespace and caps the detail at 300 characters, but it does not inspect
payload text. In practice the request body is not in a `UrlFetchApp` throw with
`muteHttpExceptions`, and the log is server-side only. Low.

### E-057: A failed login drops the script URL pin

**Situation.** An `Unauthorized` login reply calls `clearSession()`, which nulls
the in-memory script URL lock, so the next attempt re-reads `script_url` from
`localStorage`.

**Expected.** The pin survives an ordinary wrong passkey.

**Status.** Not handled. Pre-existing: the old code also cleared the session on
any `Unauthorized`. Low.

### E-058: A malformed `AI_BASE_URL` leaves the button enabled

**Situation.** `AI_BASE_URL` is set to an invalid value.

**Expected.** The status block could mark AI unconfigured.

**Status.** Not handled. `getStatus()` does not validate the base URL, so the
button stays enabled and the click shows the specific `AI_BASE_URL` message.
Low; the message is actionable.

### E-059: A query string in `AI_BASE_URL` is rejected

**Situation.** A gateway that needs a query parameter, such as Azure OpenAI's
`api-version`, cannot use the override.

**Expected.** Documented as unsupported.

**Status.** Handled by rejection. The current OpenAI-compatible adapter does not
support Azure's deployment path or `api-key` header anyway. Low.

### E-060: The JSONP failure callback has no end-to-end test

**Situation.** The callback that combines `_responseError`,
`_shouldExpireSession`, `clearSession()` and the event dispatch could regress
while its pure helpers stay green.

**Expected.** A test through `request()` with a captured callback pins the login
event suppression and the session clear.

**Status.** Not handled. The pure helpers are tested, and `AuthService.login` is
tested with a mocked `ApiService.login`, but the callback glue is covered by
inspection only. Low.

### E-061: An `AI_BASE_URL` with an empty bracketed host

**Situation.** The override is set to `https://[]`, `https://[]/v1` or
`https://]`.

**Expected.** The value is rejected with a message naming `AI_BASE_URL`.

**Status.** Not handled. The parser accepts a malformed non-empty host, so the
request reaches `UrlFetchApp` and returns the generic "Could not reach the AI
provider" message. The value is owner-set, so there is no security impact. Low.

### E-062: A model with a lower output ceiling than 10000

**Situation.** `AI_PROVIDER=openai` is used with a model that accepts fewer than
10000 output tokens.

**Expected.** The provider's own limit is respected.

**Status.** Not handled for the OpenAI-compatible family, which sends the
configured 10000. Anthropic is capped at 8192. A provider that rejects the value
returns "The AI provider returned an error"; lower `MAX_TOKENS` in `Config.gs`
if that happens. Low.

### E-063: A Trip/Event named `__proto__` loses its Type and Status

**Situation.** The Tags sheet has a trip literally named `__proto__` with a Type
or Status cell.

**Expected.** The value is stored and shown like any other trip.

**Status.** Not handled. `Service_Tags._getTags` assigns `map[trip] = value` on
a plain object, and assigning `__proto__` is a no-op or changes the prototype,
so the genuine value is lost before the prompt is built. `_ownTagText` prevents
inherited values from leaking, but cannot recover the lost one. Pre-existing and
low; `Object.create(null)` or a `Map` would fix it.

### E-064: An ISO-shaped impossible date rolls over

**Situation.** A ledger date is `2024-02-30`.

**Expected.** No date reaches the prompt, or the row is rejected.

**Status.** Not handled. `parseDate` rolls it to 1 March, and `promptDate` sends
`2024-03-01`. The "invalid becomes empty" contract covers unparseable values,
not rollovers. Low.

### E-065: The backend does not validate the date format or length

**Situation.** A malformed client sends arbitrary text or a very long value as
the date.

**Expected.** Only an empty string or a `YYYY-MM-DD` date is accepted.

**Status.** Not handled. `_parseRequestRows` trims the date and rejects a
non-string but does not cap its length or check the shape. The app always sends
a formatted date. Low.

### E-066: A date change while the review panel is open is not fingerprinted

**Situation.** A row's date changes after the suggestion request but before the
panel is applied.

**Expected.** The proposal is dropped as stale.

**Status.** Not handled. The fingerprint is the description and amount, not the
date. The panel shows the current date and the user reviews before applying.
Low.

### E-067: A selected row becomes fully tagged while AI mode is active

**Situation.** A reload or another tab gives a selected row its missing tag.

**Expected.** The row leaves the filtered list, the selection and the count, so
it cannot be sent.

**Status.** Handled by `applyFilters` and `reconcileSelectionWithVisibleRows`;
there is no dedicated component test. Low.

### E-068: No incomplete rows while AI mode is active

**Situation.** Every transaction already has both tags.

**Expected.** An empty list, not an error, and a usable toolbar.

**Status.** Handled by the table and mobile empty states. No dedicated test.

### E-069: A row with no description is listed in AI mode

**Situation.** A row is missing a tag but has a blank description.

**Expected.** It is shown, then skipped and counted when suggesting, because
the model has nothing to read.

**Status.** Handled by `selectRowsForSuggestions`. The toolbar hint does not
promise that every listed row can be sent.

### E-070: A whitespace-only tag and the "(No Tag)" filter

**Situation.** A cell contains only spaces. `filterData` treats it as a tag,
while `missingTagFields` trims it and treats it as missing.

**Expected.** Both agree.

**Status.** Not handled. Pre-existing and only reachable by editing the sheet
directly. Low.

### E-071: The AI-mode display filter has no component test

**Situation.** The enter, exit and re-filter wiring could regress while
`filterRowsMissingTags` stays green.

**Expected.** A test pins the display behaviour.

**Status.** Not handled. The pure helper is tested; the component has no test
harness. Low.

### E-072: AI returns no suggestion for one missing field or for a whole row

**Situation.** A selected row is missing one or both tags, and the AI suggests
only one field or neither field.

**Expected.** Keep every still-eligible requested row in the review dialog,
show `"No tag"` for any unsuggested missing field, let the editor pick tags
manually, and start rows with zero AI suggestions unticked with disabled ticks
until a tag is chosen.

**Status.** Handled (`buildReviewRows`, `TransactionsSuggestionsModal`, and
`TransactionsComponent`). Tested in
`tests/features/transactions/transactions.suggestions.test.js` and
`tests/features/transactions/transactions.suggestions-modal.test.js` (D-022).

### E-073: Pressing Escape or clicking the overlay while `TagSelector` is open in the review dialog

**Situation.** The editor opens `TagSelector` on a pill inside the review dialog
and presses `Escape` or clicks the modal overlay to dismiss the popover.

**Expected.** Close only `TagSelector` and return focus to the pill trigger,
keeping the review dialog and any unsaved edits open.

**Status.** Handled (`TagSelector` stops propagation on `Escape`, and
`TransactionsSuggestionsModal` intercepts overlay clicks and traps `Tab` inside
the open popover). Tested in `tests/shared/tag-selector.component.test.js` and
`tests/features/transactions/transactions.suggestions-modal.test.js`.

### E-074: Clicking a non-pill control in the review dialog while `TagSelector` is open

**Situation.** `TagSelector` is open on a pill and the editor clicks another
focusable control inside the dialog, such as a row tick checkbox.

**Expected.** The popover closes and focus stays on the clicked control.

**Status.** Not handled. `TagSelector`'s `globalClickHandler` closes the
popover and invokes `onClose`, which restores focus to the pill trigger. Low.

### E-075: Synthetic proposal for an already-tagged field passed directly to the review dialog

**Situation.** A caller passes a `suggestions` entry directly to
`TransactionsSuggestionsModal.open` containing a value for a field that is
already set on `rowsById`.

**Expected.** Kept fields stay read-only.

**Status.** Not handled in `renderRow` (`proposed !== undefined` is checked
before `currentValue`), and unreachable through the app because
`reconcileSuggestions` never proposes an already-tagged field and
`filterStillMissing` drops it on apply. Low.

## Tag selector and transactions ledger

### E-076: iOS Safari outside tap vs same-gesture click handlers

**Situation.** On iOS Safari, tapping non-interactive background elements
(`div`, headings, whitespace) fires `pointerdown` and `pointerup` without a
`click` event. Conversely, closing synchronously on `pointerup` would clear
`isOpen` before same-gesture `click` handlers (row clicks, `.modal-overlay`,
`toggle()`) run.

**Expected.** Outside taps on non-interactive elements hide `TagSelector`, while
same-gesture `click` handlers still observe `isOpen === true` and `> 10` px
drags, `pointercancel`, non-primary mouse buttons and gestures starting inside
the popover do not dismiss it.

**Status.** Handled (`TagSelector` schedules `setTimeout(..., 0)` on outside
`pointerup` guarded by `_openSeq` and clears pending timers in `show()`,
`close()` and `destroy()`). Tested in
`tests/shared/tag-selector.component.test.js` and
`tests/features/transactions/transactions.component.test.js`.

### E-077: Clicking a row, card, active trigger or remove button while `TagSelector` is open

**Situation.** In the Transactions ledger, `TagSelector` is open on a row pill
or `+` placeholder and the user clicks on the transaction row or mobile card,
clicks the same trigger again, clicks a different trigger, clicks `.remove-btn`,
or presses `Escape` with focus outside the popover.

**Expected.** Clicking a row or mobile card closes `TagSelector` without opening
`SplitTransactionModal`; clicking the active trigger toggles it closed; clicking
a different trigger closes the previous session (firing `onClose`) and opens the
new one; clicking `.remove-btn` closes `TagSelector` and clears the tag; and
`Escape` or `renderTransactionsDisplay()` closes it cleanly.

**Status.** Handled (`TransactionsComponent` binds tag-trigger clicks on
`this.element` before `document`, uses `TagSelector.toggle()`, and checks
`tagSelector.isOpen` in `handleRowClick`, `handleInteractiveTagKeydown` and
`renderTransactionsDisplay()`; `TransactionsSuggestionsModal` and
`SplitTransactionModal` also use `toggle()`). Tested in
`tests/features/transactions/transactions.component.test.js` and
`tests/features/transactions/transactions.suggestions-modal.test.js`.

### E-078: Programmatic `applyFilters()` or `toggleSelectionMode(true)` while `TagSelector` is open

**Situation.** `applyFilters()` (called on `expenses` store updates) and
`toggleSelectionMode(true)` (called via `transactionParams`) rebuild the
table/mobile rows without calling `renderTransactionsDisplay()`.

**Expected.** An open `TagSelector` closes rather than staying anchored to a
detached trigger.

**Status.** Not handled. Unreachable from normal UI clicks because clicking
filters or mode buttons dismisses `TagSelector` first; low risk.

### E-079: Pressing `Escape` in `SplitTransactionModal` when focus leaves `TagSelector`

**Situation.** `TagSelector` is open inside `SplitTransactionModal` and focus
moves outside `.tag-selector-popover` before the user presses `Escape`.

**Expected.** Close only `TagSelector` rather than the whole split modal,
matching `TransactionsSuggestionsModal` (`E-073`).

**Status.** Not handled. Pre-existing; `SplitTransactionModal.handleEscape` does
not check `this.tagSelector.isOpen`, though closing the modal destroys
`TagSelector` cleanly. Low.

## Login

### E-080: Session verification and login loading overlap or mount while busy

**Situation.** `LoginComponent` mounts while `isLoading` is already `true`,
`isVerifyingSession` and `isLoading` overlap, `isLoading` drops to `false`
when an `error` is already set, or the user switches to the Script URL setup
screen.

**Expected.** `#api-key`, `#login-button` and `#change-url-button` stay disabled
whenever either flag is active, `#login-status` prioritises the loader over
`"Verifying session..."` and keeps an active error alert after loading ends,
duplicate submissions are ignored while busy, and switching to setup clears
detached login control references.

**Status.** Handled in `LoginComponent.syncStatusAndControls()`,
`handleLogin()`, and `renderSetup()`. Tested in
`tests/features/login/login.component.test.js`.

## Checkbox range selection

### E-081: Shift+click after the list has been sorted

**Situation.** The user clicks a row checkbox, sorts the table, then
Shift-clicks another row checkbox.

**Expected.** The range follows the current visible order, not the order at the
first click.

**Status.** Handled (`tests/shared/checkbox-range.test.js` and
`tests/shared/sortable-table.component.test.js`). Tests: "Shift+click calls
onRange with the inclusive range in DOM order", "Shift-click across sorted rows
selects the visible range and fires onSelectionChange once".

### E-082: The anchor row leaves the list before the Shift click

**Situation.** The anchor row is filtered out, deleted by a reload, or becomes
disabled before the user Shift-clicks.

**Expected.** Treat the Shift click as a plain click, toggle only that box, and
make it the new anchor, rather than ranging from a row that is no longer there.

**Status.** Handled (`tests/shared/checkbox-range.test.js`). Test: "Shift+click
without an anchor or with an anchor no longer in the DOM behaves like a plain
click".

### E-083: A disabled box sits inside or at the end of a range

**Situation.** The AI review dialog has ticks that cannot be selected, and a
Shift+click spans them.

**Expected.** The range skips disabled boxes, and a disabled box cannot be the
anchor or the Shift-click target.

**Status.** Handled by the binder (`tests/shared/checkbox-range.test.js`). Test:
"disabled boxes are omitted from a range and cannot be an anchor or a target".
The review dialog itself is wired in Part 3.

### E-084: The range reaches a Select All checkbox

**Situation.** A group has a Select All box between or beside the row boxes and
a Shift+click spans it.

**Expected.** Select All is never part of a range; clicking it resets the
anchor instead.

**Status.** Handled (`tests/shared/checkbox-range.test.js`). Test: "a checkbox
without data-select-id resets the anchor and is ignored". SortableTable's
Select All also resets the anchor explicitly
(`tests/shared/sortable-table.component.test.js`, "Select All selects every row,
clears them and resets the anchor").

### E-085: A Shift+click must not cancel the native checkbox toggle

**Situation.** The binder applies the range to the clicked box and the boxes
before it. If it cancelled the native click, a browser could restore the
clicked box's previous checked state after the event, leaving it out of the
range.

**Expected.** The clicked box keeps the state its native toggle produced, and
the range includes it.

**Status.** Handled by leaving the native toggle alone and letting the box's
own click/change handler run after the range (B-014). Tests: "a Shift+click
does not cancel the native click and leaves the clicked box checked", "clicking
the first box then Shift+clicking the third selects all three and checks the
third" (`tests/shared/checkbox-range.test.js`).

### E-086: A checkbox stops the click from propagating

**Situation.** SortableTable and the mobile cards call `stopPropagation()` in
their checkbox click handlers.

**Expected.** Range selection still sees the click.

**Status.** Handled by delegating in the capture phase
(`tests/shared/checkbox-range.test.js` and the desktop selection test in
`tests/features/transactions/transactions.component.test.js`).

### E-087: A row or card is selected by clicking outside its checkbox

**Situation.** The user selects a desktop row or mobile card by clicking the
row or card, then Shift-clicks a checkbox.

**Expected.** The last row or card click becomes the range anchor.

**Status.** Not handled. The binder only observes checkbox clicks, so the range
falls back to the last checkbox click or to a plain click. Low, because the
requested gesture is clicking the checkboxes themselves.

### E-088: Mobile Select All Visible, Clear, or leaving selection mode leaves a stale anchor

**Situation.** The user selects a range, then presses Select All Visible or
Clear in the mobile selection bar, or leaves selection mode, and later
Shift-clicks a checkbox.

**Expected.** The anchor is cleared so the next Shift+click is a plain click.

**Status.** Not handled for the mobile bar and for the mobile binder on leaving
selection mode. `SortableTable.clearSelection()` resets its own anchor, but the
mobile binder is separate. Low.

### E-089: A search filters the visible tag list

**Situation.** The user types into a Category, Trip or Type search, then
Shift-clicks from one visible tag to another.

**Expected.** The range covers only the visible tags, in their current order.

**Status.** Handled (`tests/features/transactions/transactions.filters.test.js`
and `tests/features/analysis/analysis.filters.test.js`). Tests: "a
search-filtered list ranges over the visible tags only", "Shift+click reports
the inclusive Category range in DOM order".

### E-090: Select All sits inside a filter list

**Situation.** A Shift+click spans the Select All checkbox in a ledger or
analysis filter list.

**Expected.** Select All is skipped and resets the anchor; it is never checked
or unchecked as part of the range.

**Status.** Handled (`tests/features/transactions/transactions.filters.test.js`
and `tests/features/analysis/analysis.filters.test.js`). Tests: "Select All is
excluded from ranges and resets the anchor", "only the tag and (No Tag)
checkboxes opt into range selection".

### E-091: A Type range meets the trip-status scope

**Situation.** The analysis Type range includes a type whose trips are hidden by
the current trip-status filter, or a type with no trips, or a name that is not
in `TripTypeMap`.

**Expected.** Only visible trips are added or removed, matching a single Type
click; unknown types and empty types do nothing.

**Status.** Handled (`tests/features/analysis/analysis.component.test.js` and
`tests/features/analysis/analysis.logic.test.js`). Tests: "Shift-click in the
Type filter list selects every visible trip of every type in the range",
"getTripsForTypes ignores unknown types and types with no trips",
"getTripsForTypes returns an array when the map is missing".

### E-092: A filter list is re-rendered between clicks

**Situation.** The filter list contents are replaced after each single click or
range, and the user Shift-clicks again.

**Expected.** The anchor survives the replacement because it is an id, not a
DOM node.

**Status.** Handled (`tests/features/transactions/transactions.filters.test.js`
and `tests/features/analysis/analysis.controls.test.js`). Tests: "the binder
survives re-rendering the list contents", "destroy() removes the range
listeners".

### E-093: A second `AnalysisFilters.render()` drops the search listeners

**Situation.** `AnalysisFilters.render()` is called a second time after the
constructor, for example after a future layout change.

**Expected.** Search inputs and range binders keep working.

**Status.** Not handled. The range binders are rebuilt, but `bindEvents()` only
runs in the constructor, so the search listeners on the new inputs are missing.
Pre-existing; `render()` is only called from the constructor in the app today.
Low.

### E-094: A disabled AI review tick sits inside a range

**Situation.** A review row has no tag, so its tick is disabled, and a
Shift+click spans it.

**Expected.** The disabled row is skipped, stays unticked and disabled, and a
Shift+click directly on it does nothing.

**Status.** Handled (`tests/features/transactions/transactions.suggestions-modal.test.js`).
Tests: "a disabled tick inside a range is skipped and cannot be Shift-clicked",
"Shift-click selects the inclusive range of enabled ticks".

### E-095: Select all or Clear all is used between range clicks

**Situation.** The editor Shift-clicks a range, then presses Select all or Clear
all in the review footer, then Shift-clicks again.

**Expected.** The next Shift+click behaves like a plain click because the anchor
was cleared with the whole selection.

**Status.** Handled (`tests/features/transactions/transactions.suggestions-modal.test.js`).
Test: "Select all and Clear all reset the range anchor".

### E-096: The Tags, Add Trip filter is re-rendered, or Select All Visible is used

**Situation.** A Shift+click range updates the type filter, which re-renders the
list, or the user presses Select All Visible and later Shift-clicks.

**Expected.** The anchor survives the list re-render, and Select All Visible is
excluded from ranges and resets the anchor.

**Status.** Handled (`tests/features/tags/tags.add-trip.test.js`). Tests: "a
Shift-click after the filter list is re-rendered still uses the same anchor",
"Select All Visible is excluded from a range and resets the anchor", "Shift-click
applies the inclusive type range including (No Type) and updates the table
once".

### E-097: A tag or type name is an empty string

**Situation.** The sheet contains a blank Type or tag name, and the user
Shift-clicks over it.

**Expected.** Treat a blank name as a normal entry, or reject it in the data.

**Status.** Not handled. The range binder reserves empty `data-select-id` for a
Select All box, so a blank Type is never part of a range. There is no blank-name
validation in `TagsAddTrip`. Low, because the sheet is edited by hand and a
blank tag is already unusable elsewhere.

### E-098: A Type is literally named `__NO_TYPE__`

**Situation.** A sheet Type has the same text as the internal "(No Type)"
sentinel.

**Expected.** The two controls stay separate.

**Status.** Not handled. Both checkboxes carry the same `data-select-id`, so a
range treats them as one and a click updates both. Pre-existing sentinel pattern
(the ledger uses `__NO_TAG__` the same way). Low; it needs a deliberate sheet
value.

### E-099: A touch device has no Ctrl, Cmd or Shift key

**Situation.** The app is used on a phone or tablet.

**Expected.** A tap still toggles one checkbox; range selection is not available
because there is no modifier key.

**Status.** By design. The same binder is attached, but a tap has no modifier,
so it behaves like a plain click. No test covers touch modifiers because there
are none.

### E-100: Ctrl+click on macOS opens a context menu

**Situation.** A macOS user holds Ctrl instead of Cmd and clicks a checkbox.

**Expected.** Cmd+click is the additive modifier on macOS; Ctrl+click may be
handled by the operating system as a secondary click.

**Status.** By design and not testable in happy-dom. The binder accepts both
`ctrlKey` and `metaKey`, so Cmd+click and Windows/Linux Ctrl+click work. The
README names Ctrl/Cmd.

### E-101: A standalone toggle is not part of a group

**Situation.** The user Shift-clicks accessibility mode or "Show new
transactions only".

**Expected.** The toggle changes once, as before; there is no range.

**Status.** By design (D-023). These controls opt out by not carrying
`data-select-id`.

## Trip/Event tag sort

### E-102: A pending status, Type or rename while the table is sorted

**Situation.** The Trip/Event tag table is sorted by Status or Type, and the
user cycles a status, assigns a Type, or renames a trip in edit mode.

**Expected.** The row stays where the committed value put it until the change
is saved and the tags reload. The cell still shows the pending value
immediately.

**Status.** Handled (`tests/features/tags/tags.list.test.js`). Tests: "cycling
a status leaves the row in place under a Status sort and shows the pending
status", "assigning a pending Type leaves the row in place under a Type sort
and shows the new Type", "renaming a trip in edit mode keeps its committed
sort value until save", "after saving a status and reloading, the committed
status drives the order" and "after saving a Type and reloading, the
committed Type drives the order".

### E-103: A deleted trip is added again under the same name before save

**Situation.** In edit mode a trip is deleted and then re-added with the same
name before saving, while the table is sorted by Status or Type.

**Expected.** Ideally the new tag sorts with its new status and no type.

**Status.** Not handled. The committed maps still hold the old name, so the
sort reuses its old Status and Type until the reload after save. Very narrow;
see B-016.

## Backup and restore

### E-104: Previewing a restore when the destination has no Config tab

**Situation.** The owner runs `previewBackupRestore` against a fresh spreadsheet
that does not yet have a `Config` tab. `_getConfigSheet()` would normally create
the missing sheet with `insertSheet`.

**Expected.** `previewRestore` checks for passkeys without creating or modifying
any sheet, reports `hasPasskeys: false` and adds a warning reminding the owner
that passkeys are not in the backup.

**Status.** Handled (`Service_Sheet.hasPasskeys()` reads `getSheetByName`
directly without inserting a sheet). Tested in
`tests/backend/backup-format.test.js`.

### E-105: Oversized backup input padded with whitespace or multi-byte UTF-8

**Situation.** A backup file exceeds the 25 MiB UTF-8 byte limit because of
multi-byte characters or whitespace padding, even when its JavaScript string
`.length` or trimmed text would look smaller.

**Expected.** Reject the input with a size-limit error before trimming or
parsing JSON.

**Status.** Handled (`Service_Backup.gs` measures UTF-8 byte length on the raw
string before trimming or parsing). Tested in
`tests/backend/backup-format.test.js`.

### E-106: Backup JSON contains prototype-property keys or tag names such as `__proto__`

**Situation.** A backup file contains an object key or tag name like `__proto__`
or `constructor`.

**Expected.** Canonicalisation and relationship warning checks neither mutate
prototypes nor pick up inherited properties.

**Status.** Handled (`Service_Backup.gs` uses `Object.defineProperty` during
canonicalisation and `Map`/`Set` for warning checks). Covered by
`tests/backend/backup-format.test.js`.

### E-107: Backup of an imperfect database

**Situation.** A backup contains missing or blank tag references, an unknown
trip status, orphan split `SOURCE` or `CHILD` rows, child totals that do not
reconcile with the source amount, or an unparseable opening balance.

**Expected.** Structural validation still succeeds so a real database remains
restorable, surfacing each anomaly under `warnings` rather than `errors`.

**Status.** Handled (`Service_Backup.previewRestore`). Tested in
`tests/backend/backup-format.test.js`.

### E-108: Exporting from a sheet with an un-migrated legacy Config layout

**Situation.** The `Config` tab still uses the old layout (`B1 === "Initial Balance"`,
opening balance in `B2`, and `C2` empty).

**Expected.** Backup export reads `B2` as `openingBalance` without migrating or
writing to the `Config` tab.

**Status.** Handled (`Service_Sheet.readBackupSnapshot` checks `B1` and falls
back to `B2` read-only). Tested in `tests/backend/backup-export.test.js`.

### E-109: An existing app tab is completely blank or has extra columns during export

**Situation.** One of `Finances`, `Tags`, or `Split Transactions` exists with
zero non-blank rows/columns, or contains columns beyond the canonical header
list.

**Expected.** A completely blank tab exports as an empty dataset with canonical
headers and no sheet write. A tab with extra columns or mismatched headers
refuses export with an error naming the tab rather than silently truncating or
mislabelling columns.

**Status.** Handled (`Service_Sheet.readBackupSnapshot`). Tested in
`tests/backend/backup-export.test.js`.

### E-110: `hasPasskeys()` and restore on an un-migrated legacy Config sheet

**Situation.** `Config` still has `B1 === "Initial Balance"` and a non-empty
string in `B2` (the legacy opening balance), with no viewer passkey.

**Expected.** `Service_Sheet.hasPasskeys()` does not mistake the legacy opening
balance cell `B2` for a viewer passkey, and restoring into a legacy Config sheet
preserves the admin passkey without turning `B2` into a viewer passkey.

**Status.** Handled (`Service_Sheet.hasPasskeys()` ignores `B2` while
`B1 === "Initial Balance"`, and restore clears `B2` before relabelling `B1` to
`"View Only Passkey"`). Tested in `tests/backend/backup-restore.test.js`.

### E-111: Literal string starting with `'` during restore

**Situation.** A backup cell holds a literal string beginning with an apostrophe
(for example `"'O'Brien"`). Google Sheets consumes a single leading apostrophe
as a plain-text escape prefix on write.

**Expected.** The literal leading apostrophe survives write and read-back
verification, while formula-leading strings (`=`, `+`, `-`, `@`, `\t`, `\r`,
`\n`) remain sanitised plain text rather than executing as formulas.

**Status.** Handled (`_prepareCellForRestoreWrite` in `Service_Sheet.gs`
doubles a leading `'` and sanitises formula-leading strings; `tests/backend/fakes.js`
models Sheets' single-apostrophe escape). Tested in
`tests/backend/backup-restore.test.js`.

### E-112: Opening balance cell number format across numeric and string restores

**Situation.** `Config!C2` previously held a text-formatted opening balance and
is later restored with a number, or vice versa (for example `"1,250.50"`).

**Expected.** `Config!C2` preserves text opening balances as strings and numeric
opening balances as numbers without unwanted auto-parsing or sticky text format.

**Status.** Handled (`Service_Sheet.gs` sets `Config!C2` number format to `"@"`
for non-empty strings and `"General"` otherwise). Tested in
`tests/backend/backup-restore.test.js`.

### E-113: Trailing all-blank rows in a hand-crafted v1 backup

**Situation.** A manually edited backup file ends a sheet's `rows` array with
one or more completely blank rows. Google Sheets' `getLastRow()` excludes
trailing all-blank rows on read-back.

**Expected.** Read-back verification detects the row-count mismatch, fails
closed, and leaves the restore marker set rather than silently dropping rows.

**Status.** Handled (`Service_Backup.restoreBackup` canonical read-back
verification). Tested in `tests/backend/backup-restore.test.js`.

### E-114: Numeric- or date-looking string in a non-Date column on real Google Sheets

**Situation.** A backup contains a string cell that looks like a number or date
(for example a numeric bank reference stored as text in `Description`), and
`_replaceTabForRestore` sets plain-text format (`"@"`) only on the `Date` column
(and `Config!C2`).

**Expected.** Ideally non-Date string cells stay strings in real Google Sheets
so read-back verification cannot fail on Sheets auto-parsing under a `"General"`
cell format.

**Status.** Not handled. In real Google Sheets, `setValues` under a `"General"`
format could coerce a numeric- or date-looking string to a number or Date and
fail read-back verification (leaving the restore marker set, fail-closed). Low
risk for typical bank descriptions, noted during Part 3 review.

### E-115: Sidebar status check fails or a restore starts elsewhere after opening

**Situation.** `getBackupStatus()` fails with a `google.script.run` transport
error when `BackupUI.html` opens, or another session starts a restore after the
sidebar is already open and the owner clicks **Download backup**.

**Expected.** When the marker state is unknown, disable **Download backup**,
show a warning with a retry button, and keep restore available so recovery is
never blocked. If `downloadBackup()` is rejected because a restore is in
progress, refresh status to display the locked banner while keeping the error
message visible.

**Status.** Handled (`google-apps-script/BackupUI.html`). Tested in
`tests/backend/backup-ui.test.js`.

### E-116: Re-selecting the same file path after a preview failure

**Situation.** Selecting a `.json` file in `BackupUI.html` fails preview (for
example an oversized file, `FileReader` error, transport failure or validation
error), and the owner tries to pick the same file path again to retry.

**Expected.** Clear `fileInput.value` on every preview error path so real
browsers fire the `change` event again when the owner selects the same file.
Keep `pendingPreview` intact on restore failure so the owner can retry
directly.

**Status.** Handled (`clearPreview(true)` in `google-apps-script/BackupUI.html`).
Tested in `tests/backend/backup-ui.test.js`.

### E-117: Restore failure with unknown marker state in the sidebar

**Situation.** `applyBackupRestore()` fails with a pre-write rejection that
omits `restoreInProgress` (such as `"System is busy"`) or with a
`google.script.run` transport error returning no structured payload.

**Expected.** Query `getBackupStatus()` instead of guessing or claiming the
spreadsheet is unchanged, then report whether the restore marker is set, clear,
or could not be confirmed, along with the appropriate next step.

**Status.** Handled (`google-apps-script/BackupUI.html`). Tested in
`tests/backend/backup-ui.test.js`.

## Committee-year detection and Tags filtering

### E-118: Non-consecutive year pairs, 3-part dates, long digit runs and century wrap (`99/00`)

**Situation.** A tag name contains a non-consecutive pair (`25/27`, `25/25`,
`26/25`), a 3-part date (`11/12/2025`, `2025-11-12`), long digit runs
(`125/260`), multiple valid pairs, or a century-wrap pair (`99/00`).

**Expected.** Reject non-consecutive pairs, 3-part dates and long digit runs;
accept `99/00` (sorted older than `00/01` and `25/26` via a 70/69 century
pivot); and pick the last valid pair when a name contains more than one. Avoid
regex lookbehind so Safari 14.1+ (`D-004`) stays supported.

**Status.** Handled (`src/core/committee-year.js`). Tested in
`tests/core/committee-year.test.js`.

### E-119: Prototype-property tag names during Tags filtering and stats roll-up

**Situation.** A Trip/Event or Trip Type tag is literally named `toString`,
`constructor` or `valueOf` (`E-035`) while computing available years, committed
filter values, stats or filtered tag lists.

**Expected.** Use own-property lookups so inherited `Object.prototype` values
never leak into Type, Status or committee-year resolution.

**Status.** Handled (`src/features/tags/tags.logic.js`). Tested in
`tests/features/tags/tags.logic.test.js`.

### E-120: Pending status, Trip Type, or rename edit while status/year filters are active

**Situation.** An editor cycles a trip's status, changes its Trip Type, or
renames a trip or Trip Type (including renaming the only Trip Type in the
currently filtered committee year) before clicking **Save Changes**.

**Expected.** Filter matching and `getAvailableTagYears` evaluate against
committed values (`D-026`), so the edited tag stays visible until Save reloads
committed tags.

**Status.** Handled (`src/features/tags/tags.logic.js`). Tested in
`tests/features/tags/tags.logic.test.js`.

### E-121: Empty filter selections and newly added tags in Edit Mode

**Situation.** The user unticks every status or every committee year, or adds a
brand-new tag in Edit Mode while a status or committee-year filter is narrowed
(including renaming or deleting that newly added tag before saving).

**Expected.** An explicit empty selection hides all rows safely without
collapsing back to "all years". In Edit Mode, `0`-transaction Trip Types stay
visible and newly queued `add` tags stay visible even if they do not match the
narrowed filter.

**Status.** Handled (`src/features/tags/tags.logic.js`). Tested in
`tests/features/tags/tags.logic.test.js`.

### E-122: Shift+click range update followed by the native `change` event in `TagsFilters`

**Situation.** In `TagsFilters`, Shift+clicking a Status or Committee Year
checkbox triggers `bindCheckboxRange`'s capture callback first and then the
checkbox's native `change` event for the clicked box.

**Expected.** `onStatusChange` or `onYearsChange` fires once for the whole
range rather than firing twice, and plain clicks afterwards work normally.

**Status.** Handled (`src/features/tags/tags.filters.js` suppresses the
trailing `change` for ids applied in the range, resetting on the next capture
click and microtask). Tested in `tests/features/tags/tags.filters.test.js`.

### E-123: `TagsFilters.destroy()` while the help modal stylesheet is still fetching

**Situation.** The user clicks the `?` help button and `TagsFilters.destroy()`
runs before `ModalComponent._ensureStylesLoaded()` finishes a slow initial
network fetch of `modal.css` (longer than one microtask).

**Expected.** The help modal does not mount after the component is destroyed.

**Status.** Not handled beyond a single-microtask dismissal guard in
`src/features/tags/tags.filters.js`. If `modal.css` takes multiple turns to
load on first open, the alert dialog may still appear until dismissed. Low.

### E-124: Preserving `TagsFilters` state across re-renders and tearing down on non-filter views

**Situation.** While the user filters Tags, types in search, or switches
between **Trip Types** and **Trip/Event Tags**, `TagsList.render()` rebuilds
the section DOM. Conversely, switching to **Category Tags**, opening the Trip
Type drill-down (`TagsSubList`), entering saving state, or destroying
`TagsComponent` removes the filter bar.

**Expected.** Shift+click range anchors (`E-092`) and mobile disclosure
expanded state survive filter updates, search typing and switches between
**Trip Types** and **Trip/Event Tags**, while switching to **Category Tags**,
leaving the list view, or destroying tears down `TagsFilters` cleanly without
leaking range binders, media-query listeners or open help modals.

**Status.** Handled (`TagsList` reuses its `.tags-filters-slot` DOM node before
`replace()` so `dom.js` `cleanup()` does not strip `TagsFilters` listeners, and
`TagsComponent` calls `tagsList.destroyFilters()` on non-list or saving views).
Tested in `tests/features/tags/tags.filtering.test.js`.

### E-125: Shared `.secondary-btn` hover on disabled filter buttons and dynamic `analysis.css` cascade

**Situation.** **Current year** and **Reset filters** share `.secondary-btn`
from `src/styles/shared.css` (whose `:hover` rule does not guard
`:not(:disabled)`), while visiting **Analysis** dynamically injects
`analysis.css` after `tags.css`, declaring global `.tag-selector` and
`.tag-checkbox-item` heights. Older Safari (14.1 to 15.3, `D-004`) also lacks
CSS `:has()` and `:focus-visible`.

**Expected.** A disabled **Current year** button does not highlight on hover,
visiting **Analysis** does not alter Tags filter box heights or spacing, and
checked/focused checkboxes remain styled without `:has()` while keeping native
focus visibility on Safari 14.1+.

**Status.** Handled (`src/features/tags/tags.css` overrides
`.tags-filter-btn:disabled:hover`, uses dedicated `.tags-filter-options` and
`.tags-filter-pill` rules instead of bare `.tag-selector`, toggles
`.tags-filter-pill--checked` in JS rather than `:has()`, and styles
`.tags-filter-checkbox:focus-visible` without suppressing `:focus`). Shared
button classes and desktop filter placement are tested in
`tests/features/tags/tags.filters.test.js` and
`tests/features/tags/tags.filtering.test.js`; visual/hover checks remain manual
(`D-008`).

### E-126: Long summary chip in collapsed mobile Tags filter disclosure on very narrow (~320px) phones

**Situation.** On a very narrow phone viewport (~320px), the collapsed
`.tags-filters-disclosure` header displays `.mobile-summary-row__item` chips
that inherit `white-space: nowrap` from `src/shared/mobile-disclosure.css`
(unlike `.tags-sublist-filter-summary .mobile-summary-row__item`, which wraps).
A long two-status chip such as `"Investment, Completed Investment"` can clip
horizontally inside the collapsed disclosure header.

**Expected.** Summary chips inside `.tags-filters-disclosure` wrap cleanly on
very narrow phones without horizontal clipping.

**Status.** Not handled. Low severity, discovered during Phase 12b Part 2
review; expanding the disclosure or viewing the `TagsSubList` summary banner
shows the full labels. Visual verification on desktop and `<= 768px` viewports
remains manual (`D-008`).
