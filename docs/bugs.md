# Bugs

Known bugs, open and fixed. Bugs outside the current part's scope are recorded
here rather than fixed on the spot; `high` and `critical` bugs go to the user
straight away. A fixed bug names the regression test that covers it.

## Open

### B-017: `TagsList` viewport resize listener can overwrite non-list Tags views

**Description.** `TagsList.viewportChangeHandler` calls `this.rerender()`
whenever `window.matchMedia("(max-width: 768px)")` changes, even if
`TagsComponent` is currently showing `sublist`, `details` or `add-trip` in the
same mount element. Crossing the 768 px breakpoint while in one of those views
can replace it with the list view.

**Steps to reproduce.** Open the Tags screen, click into a Trip Type drill-down
(`sublist`), tag details (`details`) or Add Trip (`add-trip`), and resize the
browser viewport across 768 px.

**Severity.** Low. No data is lost; navigating back or reopening the view
recovers immediately. Discovered during Phase 12, Part 3 implementation
(pre-existing, outside scope).

**Where.** `src/features/tags/tags.list.js` (`viewportChangeHandler`).

**Status.** Open.

## Fixed

### B-001: `npm run format:check` fails on `main`

**Description.** The formatting gate failed before any change was made. Prettier
reported four files under `.archify/architecture-umhc-treasurer-20261005-162240/`
as badly formatted. The files are generated output from the `archify` skill.

**Steps to reproduce.** On `main`, run `npm run format:check`. It exits non-zero
with warnings for `candidate.json`, `umhc-treasurer.finalize.json`,
`umhc-treasurer.finalize-summary.json` and `umhc-treasurer.html`.

**Severity.** Low. Nothing in the app is affected; the documented check could
not pass.

**Where.** `.archify/architecture-umhc-treasurer-20261005-162240/`.

**Status.** Fixed in Phase 1, part 3 by adding `.archify/` to `.prettierignore`
(see D-005). There is no unit test for this: `npm run format:check` is the
check itself, and it now passes on the whole repository.

### B-002: A comma-formatted opening balance is read as 1

**Description.** `Service_Sheet.getOpeningBalance()` parses Config!C2 with
`parseFloat`, which stops at a comma. If the cell holds `"1,200"` as text, the
server returns 1. `calculateFinancials` then receives that number, so its own
`parseFloat` cannot recover the lost digits. Every balance is wrong by 1199.

**Steps to reproduce.** Format Config cell C2 as plain text, enter `1,200` and
reload. Settings shows the Base Opening Balance as 1, and the dashboard Current
Balance is 1 while there are no transactions.

**Severity.** Low. The settings form rejects a comma (it uses `Number()`), and
a General-format cell coerces `1,200` to a number, so this needs a manually
formatted text cell.

**Where.** The primary fault was `google-apps-script/Service_Sheet.gs:320`.
`src/core/financial.logic.js:29` is a secondary defensive parse and could not
fix the value on its own.

**Status.** Fixed in Phase 3, part 5. Regression tests: "a text opening balance
of 1,200 is read as 1200" and "getAppData reports a comma-formatted opening
balance as 1200" (`tests/backend/opening-balance.test.js`). The read strips
thousands separators before `parseFloat`; empty and non-numeric cells still
give 0, and the cell is not rewritten.

### B-003: A reserved-word JSONP callback is not replaced

**Description.** `createJsonResponse` validates the callback with a regex that
accepts JavaScript reserved words. A request with `callback=false` or
`callback=null` produces `false(json)` or `null(json)`, which is not a callable
wrapper, instead of falling back to `callback`.

**Steps to reproduce.** Call `doGet` with `callback=false`. The reply is not
valid JSONP.

**Severity.** Low. The browser client always generates a safe identifier, and
the result is a broken response rather than script injection.

**Where.** `google-apps-script/Code.gs:330`, the callback regex.

**Status.** Fixed in Phase 4, part 2. Test: "reserved-word callbacks fall back
to the default wrapper" (`tests/backend/code.test.js`). Reserved names now
fall back to `callback`, so the reply stays callable. Non-callable identifiers
that pass the identifier regex are a separate residual; see E-032.

### B-004: An unexpected write error leaves a tag batch half-applied

**Description.** `_runTagBatch` has no `try`/`catch` around its operation
switch. An uncaught throw from `_addTag`, `_deleteTag`, `_renameTag`,
`_updateTripType`, `_updateTripStatus` or `_sortTags` escapes to the outer
catch in `processTagOperations` (lines 72 to 78), which returns a generic
failure without calling `_rollbackTagBatch`. The Tags sheet and the expense or
split rows can be left half-changed. `_snapshotTagSheet` fails before any
change, and `_restoreTagSheet` runs inside `_rollbackTagBatch`'s own
`try`/`catch`, so neither can escape this way.

**Steps to reproduce.** In the backend harness, fail the next `Tags`
`setValue` write and send `[["Food", null, "delete", "Category"],
["", "Travel", "add", "Category"]]`. The response is the generic failure,
Food is gone from Tags and Finances, and Travel was not added.

**Severity.** Medium. It needs a transient or quota-style write failure, but
the result is a half-applied batch.

**Where.** `google-apps-script/Service_Tags.gs:743` (`_runTagBatch`), with the
outer catch at `Service_Tags.gs:72`.

**Status.** Fixed in Phase 4, part 1. Test: "an unexpected write throw rolls the
whole batch back" (`tests/backend/tags.test.js`). The operation loop and the
final sort are wrapped inside the lock, and an unexpected throw now calls
`_rollbackTagBatch` and returns its structured result. A helper that throws
after changing external rows but before returning is still a gap; see B-006.

### B-005: Split history total counts hidden PENDING rows

**Description.** `getSplitHistory` filters PENDING rows out of `data` but
returns `total` as `lastRow - 1`, which still counts them. A caller can see a
total larger than the rows that are ever returned, and pagination driven by
`total` overcounts.

**Steps to reproduce.** Seed a PENDING row in Split Transactions and call
`getSplitHistory`. The row is absent from `data` but included in `total`.

**Severity.** Low. No money or data is changed; the count is cosmetic and
affects pagination metadata.

**Where.** `google-apps-script/Service_Split.gs:580` and the return at line 661.

**Status.** Fixed in Phase 4, part 2 (D-017). Test: "history has no total field
and paginates on hasMore alone" (`tests/backend/split.test.js`). `total` is
removed from all three returns; the client paginates on `hasMore` only.

### B-006: A late tag write can leave external rows changed

**Description.** `_deleteTag` removes the tag from Finances and Split
Transactions, then writes the Tags sheet. If that Tags write throws, the
helper never returns, so `_runTagBatch` records no compensation.
`_rollbackTagBatch` restores the Tags sheet and reports "Changes reverted",
while the external cells stay cleared. `_renameTag` has a narrower version:
if an external update throws after a partial write, its success flag is still
false, so the catch reverts the master but not the partially changed rows.

**Steps to reproduce.** In the backend harness, call
`failNextWrite("Tags", "copyTo")` with the batch
`[["Food", null, "delete", "Category"], ["", "Travel", "add", "Category"]]`.
Tags has Food back, but the Food Category cells in Finances and Split
Transactions are empty, and the response says the changes were reverted.

**Severity.** Medium. The window is narrow, but the response claims a complete
rollback when external rows are still changed.

**Where.** `google-apps-script/Service_Tags.gs`, `_deleteTag` Step 2 and the
external updates in `_renameTag`.

**Status.** Fixed in Phase 5. Regression tests (all in
`tests/backend/tags.test.js`): "a Tags write throw during delete restores the
external rows", "a Tags write throw during a direct delete restores both
external sheets", "a Finances write throw during rename reverts the external
rows", "a Split Transactions write throw during rename reverts the external
rows", "a failed compensation reports the rename as inconsistent" and "a
failed batch compensation reports the rename as inconsistent".

### B-007: Batch rollback treats a missing split restore helper as success

**Description.** In `_rollbackTagBatch`, when a compensation has non-empty
`splitRows` but `Service_Split.restoreTagInSplits` is missing, the restore was
skipped and `rollbackSuccess` stayed true. The response could say "Changes
reverted" while the Split Transactions rows were still cleared.

**Steps to reproduce.** Not reachable through the public actions after B-008.
Before B-008, hiding `Service_Split.restoreTagInSplits` and failing the Tags
write after a delete left the split rows cleared while the rollback claimed
success.

**Severity.** Low. It needs a missing dependency, but the claim was false.

**Where.** `google-apps-script/Service_Tags.gs`, `_rollbackTagBatch`.

**Status.** Fixed, with the rollback branch now defence in depth. When
`splitRows` is non-empty and the helper is missing, the rollback logs the
affected rows, sets `rollback.success: false` and returns the inconsistent
detail, so it no longer claims "Changes reverted". B-008 now refuses the delete
before any Split Transactions row is cleared, so public actions cannot reach
this branch. Its original regression test, "a missing split restore helper
reports an inconsistent rollback", was replaced by the B-008 test. The guard
stays so a future path that clears split rows still fails closed.

### B-008: A tag delete proceeds without a split restore helper

**Description.** `_deleteTag` checked that `Service_Split.removeTagFromSplits`
existed before clearing the tag from Split Transactions, but not that
`Service_Split.restoreTagInSplits` existed. A deployment that had the remove
helper but not the restore helper could still delete the tag from Split
Transactions. If the batch later failed, those rows could not be restored.
B-007 made the response honest about that state; B-008 prevents it.

**Steps to reproduce.** In the backend harness, call
`backend.helpers.hideSplitRestore()` and delete a Category that is used by
split rows. Before the fix, the delete succeeded and the Split Transactions
cells were cleared.

**Severity.** Low. It needs a mismatched deployment, but it cleared data that
the code then could not restore.

**Where.** `google-apps-script/Service_Tags.gs`, the `Service_Split` pre-flight
in `_deleteTag` (around line 377).

**Status.** Fixed. The pre-flight now requires `restoreTagInSplits` as well as
`removeTagFromSplits`, so a mismatched deployment returns "Service_Split
dependency not available. Tag NOT deleted." before any external write.
Regression test: "a missing split restore helper refuses the tag delete"
(`tests/backend/tags.test.js`). The B-007 rollback guard remains defence in
depth because public actions no longer reach it.

### B-009: DeepSeek requests run in thinking mode

**Description.** DeepSeek enables thinking mode by default with high effort. The
suggestion request sends `temperature: 0` and `max_tokens: 800` but no
`thinking` field, so the provider reasons before answering. Thinking mode
ignores the temperature, adds reasoning tokens before the JSON, and can use up
the output budget, so a batch can be slow, cost more, or come back without
readable JSON. Other providers are unaffected.

**Steps to reproduce.** Configure `AI_PROVIDER=deepseek` and
`AI_MODEL=deepseek-flash`, then request suggestions. The outgoing body has no
`thinking` field. A provider key is needed, so this cannot be reproduced in the
test suite; the fix is pinned by the request body instead.

**Severity.** Medium. It bills reasoning tokens for a classification task and
can make the feature slow or return an unreadable reply.

**Where.** `google-apps-script/Service_AI.gs`, `_callProvider`, and the
`deepseek` entry in `google-apps-script/Config.gs`.

**Status.** Fixed by adding `extraBody: { thinking: { type: "disabled" } }` to
the `deepseek` registry entry and merging a provider's `extraBody` into the
request body. Regression tests: "a DeepSeek request disables thinking mode" and
"an OpenAI-compatible provider sends no thinking field"
(`tests/backend/ai.test.js`).

### B-010: A thrown provider request is undiagnosable, and the guide says a web-app run grants the scope

**Description.** When `UrlFetchApp.fetch` throws, `_callProvider` returned "Could
not reach the AI provider" and discarded the exception. The log recorded only
provider, model, status 0 and row count, so a missing
`script.external_request` grant, a malformed `AI_BASE_URL` and a network failure
were indistinguishable. The backend guide also said the first suggestion run
"asks for permission", which a web-app JSONP request cannot do; a redeploy does
not re-prompt either.

**Steps to reproduce.** Add `Service_AI.gs` to an already-authorised deployment,
redeploy, set the properties, and press "Suggest tags" without running anything
in the editor. The action returns `AI_UNAVAILABLE` with status 0 and no reason.

**Confirmed cause.** The user ran a fetch from the editor, was prompted for the
external-request permission, granted it, and suggestions then worked. The code
gap was that the failure could not tell them that.

**Severity.** Medium. The feature is blocked and the user is sent to the wrong
place.

**Where.** `google-apps-script/Service_AI.gs`, `_callProvider`'s catch and
`_logFailure`; `google-apps-script/README.md`, step 5.

**Status.** Fixed. The catch logs a key-redacted, 300-character exception detail
and turns the UrlFetchApp permission wording into an actionable message naming
`authorizeAi`. A top-level `authorizeAi()` makes one harmless fetch so the owner
can grant the scope from the editor. `AI_BASE_URL` is validated before any call
(host required, https except loopback, no userinfo, bad port, query, fragment or
duplicated endpoint). Regression tests: "a permission error names authorizeAi
and logs the reason", "a thrown error that contains the key is redacted",
"authorizeAi probes Google once without credentials", and the `AI_BASE_URL`
validation tests (`tests/backend/ai.test.js`). The Google consent screen itself
cannot be tested outside the editor (E-054).

### B-011: A wrong passkey is reported as a network failure

**Description.** A wrong passkey returns `{success:false, message:"Unauthorized"}`
from the server. `ApiService` rejects with `Error("Unauthorized")`, and
`AuthService.login`'s catch treated every rejection as a transport failure,
showing "Could not reach server. Please check your connection and try again."
The `else` branch for a deliberate rejection was unreachable.

**Steps to reproduce.** Open the login screen and enter a wrong passkey.

**Severity.** Medium. It hides the real cause and sends the user to check a
connection that is working.

**Where.** `src/services/auth.service.js`, `login`'s catch;
`src/services/api.service.js`, the JSONP failure callback.

**Status.** Fixed. `_responseError` marks an Unauthorized reply with
`code: "UNAUTHORIZED"`, `describeLoginFailure` maps that to "The passkey was not
accepted. Please check it and try again, or wait a few minutes if it keeps
failing.", `TIMEOUT` and `NETWORK` keep the connection message, and a failed
login no longer dispatches `sessionExpired`. Regression tests:
`tests/services/auth.service.test.js` ("a rejected passkey returns false and
explains the passkey", "a timeout returns false with the network message",
"a generic rejection with a server message surfaces that message") and
`tests/services/api.service.test.js` ("_responseError marks an Unauthorized
reply as UNAUTHORIZED", "_shouldExpireSession ignores a failed login").

### B-012: Clicking outside the tag list in Transactions fails to dismiss it cleanly

**Description.** When `TagSelector` was open in the Transactions section,
clicking outside the popover could fail to hide it or cause unintended
actions: clicking a transaction row or mobile card opened `SplitTransactionModal`
via `handleRowClick`, clicking the active `.tag-pill` or `.add-tag-placeholder`
kept the popover open because `TagSelector` ignored those classes and
`TransactionsComponent` delegated on `document` after `TagSelector`, clicking
`.remove-btn` left the popover open at stale coordinates, and iOS Safari taps on
non-interactive page elements never fired a `document` `click`.

**Steps to reproduce.** Open the Transactions screen, click `+` or a tag pill
to display the tag list, then click on the transaction row, the same trigger,
`.remove-btn`, or (on iOS Safari) non-interactive background space.

**Severity.** Medium. Made the tag popover awkward to dismiss without picking a
tag or clicking its `×` button.

**Where.** `src/shared/tag-selector.component.js`,
`src/features/transactions/transactions.component.js`,
`src/features/transactions/transactions.suggestions-modal.js` and
`src/features/transactions/split-transaction.modal.js`.

**Status.** Fixed. Removed caller CSS exclusions from `TagSelector`, added
`TagSelector.toggle()` and clean re-opening in `show()`, added a
`pointerdown`/`pointerup` fallback for iOS Safari non-interactive taps, bound
`TransactionsComponent`'s tag-trigger handler on `this.element` so it runs before
`document`, guarded `handleRowClick` and `renderTransactionsDisplay` on
`tagSelector.isOpen`, and closed `tagSelector` on `.remove-btn` and `Escape`.
Regression tests: `tests/shared/tag-selector.component.test.js`,
`tests/features/transactions/transactions.component.test.js` and
`tests/features/transactions/transactions.suggestions-modal.test.js`.

### B-013: Passkey input and login controls stay enabled while logging in

**Description.** While `AuthService.login` was in flight (`isLoading: true`),
`LoginComponent` showed the spinner in `#login-status` but only disabled
`#api-key` and `#login-button` during `isVerifyingSession`, leaving `#api-key`,
`#login-button` and `#change-url-button` enabled during login. Users could
still type in the passkey box, resubmit, or switch to the Script URL screen
mid-request.

**Steps to reproduce.** Open the login screen, enter a passkey, submit it, and
type into the passkey input while the loading spinner is visible.

**Severity.** Low. No data corruption occurs, but the user can edit the input or
trigger duplicate login requests while one is in flight.

**Where.** `src/features/login/login.component.js` and
`src/features/login/login.css`.

**Status.** Fixed. `LoginComponent.syncStatusAndControls()` disables `#api-key`,
`#login-button` and `#change-url-button` whenever `isLoading` or
`isVerifyingSession` is true, re-enables them when both finish while keeping
any error alert and the entered passkey value, and `handleLogin()` and
`#change-url-button` guard against re-entry while busy. `login.css` adds
`#api-key:disabled` and explicit `#id:disabled` / `:hover:not(:disabled)` rules
so ID specificity does not override `shared.css`. Regression tests:
`tests/features/login/login.component.test.js`.

### B-014: Shift+click leaves the clicked transaction checkbox unchecked

**Description.** In the transactions section, clicking one row checkbox and
Shift-clicking another selected every box from the anchor up to the box before
the clicked one, but left the clicked box unchecked. The shared range binder
had called `preventDefault()` on the Shift+click and re-applied the clicked
box's state in `queueMicrotask`; a real browser restored the previous checked
state after that callback, so the clicked box disagreed with the selection.

**Steps to reproduce.** Open Transactions, enter Bulk Tagging Mode, tick the
first row checkbox, then Shift-click the third. The first and second rows are
selected; the third is not.

**Severity.** Medium. The requested gesture did not work and the clicked row
was silently left out; no data was changed and no money was at risk.

**Where.** `src/shared/checkbox-range.js`, the Shift+click branch;
`src/shared/sortable-table.component.js`, `handleRowSelect`.

**Status.** Fixed. The binder no longer cancels the native click or uses a
microtask. It reads the state the native toggle produced, applies the range,
and lets the box's own click/change handlers run afterwards.
`SortableTable.handleRowSelect` ignores the duplicate report when the range
already put the row in the requested state, so `onSelectionChange` still fires
once per range. Regression tests: "a Shift+click does not cancel the native
click and leaves the clicked box checked", "the clicked box is checked
immediately after a Shift+click" and "clicking the first box then Shift+clicking
the third selects all three and checks the third"
(`tests/shared/checkbox-range.test.js`). The two Part 1 tests written for the
cancelled-click approach were replaced; no pre-phase test changed.

### B-015: `ws` advisory in the development dependency tree

**Description.** `npm audit` reports a high severity advisory,
GHSA-37g9-w4hg-h9qr, for `ws` 8.0.0 to 8.22.2: unbounded automatic pong
responses can exhaust memory. `ws` is a transitive dependency of
`@happy-dom/global-registrator`, so it is development only and is never shipped
with the static app. `npm audit --omit=dev` reports no vulnerabilities, and the
tests do not open WebSocket connections.

**Steps to reproduce.** Run `npm audit` on `main` before Phase 9. It reports
one high severity vulnerability in `node_modules/ws` 8.22.0.

**Severity.** Low. Nothing in `src/` or the deployed site uses `ws`, and no test
starts a WebSocket server.

**Where.** Transitive under `node_modules/@happy-dom/global-registrator`, in the
development dependency tree.

**Status.** Fixed in Phase 9, part 1. `npm update ws` moved the resolution from
8.22.0 to 8.23.2 within happy-dom's existing `^8.21.0` range, changing
`package-lock.json` only; `package.json` and happy-dom are unchanged. There is
no regression test for a dependency bump: the check is `npm audit` reporting no
vulnerabilities, alongside the full suite.

### B-016: A pending trip status or type reorders the Trip/Event tag table

**Description.** With the Trip/Event tag table sorted by Status, cycling a
trip's status moved it to a new position immediately, because the sort used
the virtual status map that includes the unsaved queue. The same happened to a
trip's Type sort value when its Type was changed and not yet saved. Changing
several statuses made the list jump around on every click.

**Steps to reproduce.** Open Tags, open the Trip/Event tab, click the Status
column header to sort, then click a status icon. Before the fix, the row moved
to the position its new status implies before Save was pressed.

**Severity.** Low. The change was still saved correctly; only the order of the
table moved while editing.

**Where.** `src/features/tags/tags.list.js`, `renderActiveTable`: the Status
and Type columns sorted the virtual `row.status` and `row.tripType` values.

**Status.** Fixed in Phase 10, part 1. The two columns sort by
`getCommittedTripSortValues` from `tags.logic.js`, which reads the committed
maps and resolves a pending rename back to the committed tag name. The cells
still show pending values. Regression tests in
`tests/features/tags/tags.list.test.js`: "cycling a status leaves the row in
place under a Status sort and shows the pending status", "assigning a pending
Type leaves the row in place under a Type sort and shows the new Type",
"renaming a trip in edit mode keeps its committed sort value until save",
"after saving a status and reloading, the committed status drives the order"
and "after saving a Type and reloading, the committed Type drives the order".
