# Decisions

Design and code decisions, open and closed. Each entry keeps the question, the
context, the options and the outcome, so the reasoning survives a change of
agent. A closed decision is only reopened by a new entry that supersedes it.

## Open

None open.

## Closed

### D-001: Adopt the agent workflow described in `AGENTS.md`

**Question.** Should this repository adopt the supplied agent workflow, with
`AGENTS.md` at the root and the seven planning files?

**Context.** The user supplied `AGENTS.md` and asked for it to be implemented in
the repository. The workflow depends on planning files that did not exist yet,
and on a project-specific section that was empty.

**Options.** (a) Keep the document outside the repository. (b) Commit it and
create the planning files it refers to.

**Choice.** Option (b). `AGENTS.md` is at the root, formatted with Prettier, with
section 10 filled in for this project. The seven planning files exist and are
seeded from the code as it is.

**Reason.** The user asked for it, and the planning files are what make work
resumable across sessions.

**Decided by.** User, 2026-11-08.

### D-002: `[skip ci]` and the mirror workflow

**Question.** `AGENTS.md` section 3 says to add `[skip ci]` to commits when a
repository already has CI that runs on push. Should commits here carry it?

**Context.** The only workflow is `.github/workflows/sync.yml`. It triggers on a
push to `main`, runs no tests, and force-pushes `main` to
`UMHC/umhc-treasury`, which is how the public site is updated. A push to any
other branch triggers nothing.

**Options.** (a) Add `[skip ci]` to every commit, as section 3 says. (b) Never
add it on `main`.

**Choice.** Option (b). Commits destined for `main` must not carry `[skip ci]`;
feature-branch commits need not carry it because they do not trigger the
workflow.

**Reason.** `[skip ci]` would silently stop the deployment mirror, leaving the
public site stale. The workflow is a deployment step, not a test run, so the
rule in section 3 does not serve its purpose here. Tests stay local. This
entry should be revisited if a test workflow is ever added.

**Superseded in part by.** D-024, which adds a test workflow and branch
protection. Its `[skip ci]` rule is now the opposite: never add it, because it
would skip the checks and the deployment.

**Decided by.** Overseer, 2026-11-08.

### D-003: How should the full test suite run outside a browser?

**Question.** What is the supported way for an agent to run every test on a
machine, with a pass or fail result it can trust?

**Context.** The suite lived in `src/features/settings/selftest/` and only ran
inside the app from Settings, Diagnostics, Run Self-Test, which needed a login
against a real Apps Script backend. An agent could not run it from a terminal or
in a container without the backend URL and a passkey, and could not show a
reviewer a pass. `pnpm test` was a placeholder that exited 1. This blocked
Phase 2 of `rough_plan.md`.

**Options.**

1. **Keep it browser-only.** No new dependency. An agent opens the app, logs in
   and clicks Run Self-Test by hand, then reports that it did. Cannot be
   automated, and a headless session cannot do it at all.
2. **Add a Node runner with a DOM library.** One documented command imports the
   same test files and runs them outside a browser. All tests keep working,
   including the DOM ones. Cost: one dev dependency, plus a small entry script
   and a package script.
3. **Split the suite.** Run the pure tests under Node's built-in test runner and
   keep the DOM tests browser-only. No dependency for the pure majority, but two
   entry points, and the DOM tests still need a browser.
4. **Drive a real browser (for example Playwright).** Tests the real app, but
   adds a heavy dependency, still needs a backend login, and is slow.

**Recommendation.** Option 2, with jsdom named as the example.

**Choice.** Option 2, with happy-dom instead of jsdom. `npm test` runs
`node --test` over `tests/**/*.test.js`; `tests/setup.js` registers happy-dom's
browser globals. The existing tests were converted from the in-app runner to
`node:test`, and the in-app self-test and the Settings Diagnostics screen were
removed.

**Reason.** It runs the whole suite outside a browser with no backend, and the
DOM library is development-only. The coverage was carried over test by test
into `tests/`, which mirrors `src/`. It is the same approach the recommendation
described.

**Decided by.** User, 2026-11-08, merged in PR #4 (`14fa519`).

### D-004: Target platforms

**Question.** Which platforms must the app and its tests support?

**Context.** This is a static web app with no native code. It uses ES modules,
`SubtleCrypto`, `structuredClone` and modern CSS, so it needs a current browser.
The development machines are macOS (Apple Silicon), Windows 11 and a Linux
container, as described in `AGENTS.md` section 3. The app already ships phone
layouts.

**Options.** (a) Desktop browsers only. (b) Desktop plus phone browsers. (c) Add
a native or server component.

**Choice.** Option (b). Supported targets are current Chrome, Edge, Firefox and
Safari on desktop, and Chrome on Android and Safari on iOS. Development and
tests run on any of the three development machines with a current browser. There
are no GPU, CUDA or Metal tests and no hardware-specific skips.

**Reason.** The app already ships phone layouts, so excluding phones would drop
a supported way of using it. The browser APIs in use are available in all the
listed targets.

**Superseded in part by.** D-008, which updates where the tests run.

**Decided by.** Overseer, 2026-11-08.

### D-005: Formatting gate and generated `.archify` artefacts

**Question.** How should the formatting check (now `npm run format:check`) be
made to pass on `main`?

**Context.** The baseline check on `main` failed: four committed files under
`.archify/architecture-umhc-treasurer-20261005-162240/` are not
Prettier-formatted. They are generated output from the `archify` skill, not
hand-written source.

**Options.** (a) Reformat the generated files and commit the churn. (b) Add
`.archify/` to `.prettierignore`. (c) Remove `.archify/` from the repository.

**Choice.** Option (b).

**Reason.** Formatting generated files would churn on every regeneration without
changing anything a reader cares about. The folder is not edited by hand. The
rest of the repository stays in the formatting gate. Option (c) would lose the
diagram, which is still useful.

**Decided by.** Overseer, 2026-11-08.

### D-006: `architecture.md` and `info.txt`

**Question.** Which document is the maintained map of the codebase?

**Context.** `info.txt` is a 30 KB architecture write-up from an earlier session.
It is detailed and mostly accurate, but it is not part of the planning files and
would be expensive to keep current. `AGENTS.md` requires `architecture.md` to be
updated after every approved part.

**Options.** (a) Maintain `info.txt` as the map. (b) Maintain `architecture.md`
as the map and keep `info.txt` as a historical reference.

**Choice.** Option (b). `architecture.md` is the maintained map.
`info.txt` stays as a detailed historical snapshot, is not updated after each
part, and must not be trusted over the code or `architecture.md`.

**Reason.** The workflow already updates `architecture.md`. Two maintained maps
would drift apart, and a stale map is worse than a short current one.

**Superseded by.** D-007, then D-013.

**Decided by.** Overseer, 2026-11-08.

### D-007: `info.txt` is maintained again

**Question.** Which document is the maintained map now that `CLAUDE.md` says to
keep `info.txt` in step with the code?

**Context.** D-006 made `architecture.md` the only maintained map and froze
`info.txt`. `CLAUDE.md`, merged in PR #4, says both apply and that `info.txt`
must be kept in step when the architecture changes. The later instruction takes
precedence.

**Options.** (a) Keep D-006 and drop the requirement from `CLAUDE.md`. (b)
Maintain both, with different roles.

**Choice.** Option (b). `architecture.md` stays the short agent map; `info.txt`
is the detailed reference and is updated when the architecture changes. Known
drift in `info.txt` is listed in `architecture.md` and fixed when that area is
next touched.

**Reason.** The user asked for `info.txt` to be maintained, and its detail is
useful. The two documents have different jobs, so they do not need to duplicate
each other.

**Decided by.** User, via `CLAUDE.md`, 2026-11-08. Supersedes D-006.

**Superseded by.** D-013.

### D-008: Test platforms after the Node suite

**Question.** Where do the tests run now that they live in Node?

**Context.** D-004 tied the tests to a current browser because the suite ran
inside the app. PR #4 moved it to `node --test` with happy-dom, so a browser is
no longer needed for the tests.

**Options.** (a) Keep the browser requirement for tests. (b) Run the tests under
Node on every development machine and keep browser checks manual.

**Choice.** Option (b). The app still targets the browsers in D-004. `npm test`
runs under Node 22.6 or later on macOS, Windows 11 and Linux. Node 20 does not
expand the quoted glob, and Node 22.0 to 22.5 fail three debounce tests in the
mock timers; `node --test tests/` passes on Node 20. Interface behaviour is
checked manually in a browser. There are no GPU or hardware-specific tests.

**Reason.** The suite is now plain Node, and keeping a browser requirement would
make it needlessly hard to run in a container. The interface still needs a
browser because the suite does not drive one.

**Decided by.** Overseer, 2026-11-08. Supersedes the test-platform part of
D-004.

### D-009: happy-dom as a development dependency

**Question.** Which DOM environment should the Node tests use?

**Context.** The tests import browser modules that need `document`, `window`
and storage. PR #4 added `@happy-dom/global-registrator` and `tests/setup.js` to
provide them.

**Options.** (a) happy-dom. (b) jsdom. (c) No DOM library and skip the DOM
tests. (d) Playwright against a real browser.

**Choice.** Option (a): `@happy-dom/global-registrator` `^21.0.3`, pinned in
`package-lock.json`, development only. happy-dom needs Node 20 or later; the
`npm test` script needs Node 22.6 or later for glob support and the mock-timer
fix.

**Reason.** It is fast, works with ES modules, and registers the browser globals
that `tests/setup.js` needs. It is never shipped: the app has no runtime
dependencies and imports nothing from `node_modules/`. jsdom would also work;
happy-dom was the one chosen. Option (c) would weaken the suite, and option (d)
is too heavy for unit tests.

**Note.** `npm` is now the documented package manager. Older entries that name
`pnpm` refer to the same `package.json` scripts and still work.

**Decided by.** User, 2026-11-08, merged in PR #4. Recorded by the overseer.

### D-010: How `AGENTS.md` and `CLAUDE.md` fit together

**Question.** Both files set rules. Which applies?

**Context.** `AGENTS.md` covers the workflow, roles, planning files and git.
`CLAUDE.md`, merged in PR #4, covers the design philosophy and test rules. They
overlap on design and testing.

**Options.** (a) Merge one into the other. (b) Keep both and give each a clear
job.

**Choice.** Option (b). `AGENTS.md` governs how work is planned, reviewed and
committed. `CLAUDE.md` governs how the code is designed and tested. Where they
overlap, the more specific `CLAUDE.md` test-style rules apply, and the
implement/review loop in `AGENTS.md` still governs the process. Section 10 of
`AGENTS.md` points to `CLAUDE.md`.

**Reason.** Merging them would make both longer and mix process with design.
Keeping them separate lets each stay readable.

**Decided by.** Overseer, 2026-11-08. The user can merge them later if the split
becomes annoying.

**Superseded by.** D-012.

### D-011: happy-dom 21.0.3 has a high-severity advisory

**Question.** How should the development dependency be handled?

**Context.** `npm audit` reports GHSA-834v-8h66-3h79 (CVE-2026-33943) for
happy-dom 17.0.0 to 21.0.3: an unsanitised import alias can lead to host code
execution. Version 21.0.4 is available, and `npm audit fix` updates to it
within the current `^21.0.3` range. happy-dom is development only, is never
shipped, and the tests import local modules rather than untrusted HTML.

**Options.** (a) Run `npm audit fix`, take 21.0.4 and re-run the tests. (b)
Stay on 21.0.3 and accept the development-only risk. (c) Replace happy-dom
with jsdom.

**Recommendation.** Option (a). It is a patch bump inside the existing range,
so no API change is expected. Options (b) and (c) are more work for a
development-only tool.

**Choice.** Option (a). `npm audit fix` updated happy-dom from 21.0.3 to 21.0.4
in `package-lock.json`; `package.json` did not change. `npm audit` reports no
vulnerabilities and `npm test` still passes 159 tests.

**Reason.** It is a lockfile-only patch that clears the advisory without
changing the API or the dependencies the app ships.

**Decided by.** User, 2026-11-08.

### D-012: Retire `CLAUDE.md` into `AGENTS.md`

**Question.** Should the separate `CLAUDE.md` remain?

**Context.** `CLAUDE.md`, added in PR #4, held the design and testing rules. It
overlapped `AGENTS.md` sections 2 and 3, pointed at `info.txt`, and split the
policy across two files. The user asked for one policy file with the repo
specifics inside `AGENTS.md`.

**Options.** (a) Keep both files. (b) Merge `CLAUDE.md` into `AGENTS.md` and
delete it.

**Choice.** Option (b). `AGENTS.md` section 2 gained the missing deep-module
rules, and section 10 now holds the layering and code rules, known debt, test
layout and style, what else needs tests, and planned coverage.
`CLAUDE.md` is deleted and `README.md` points at `AGENTS.md`.

**Reason.** One policy file is easier to keep current, and `CLAUDE.md` no longer
has a separate audience or job.

**Decided by.** User, 2026-11-08. Supersedes D-010.

### D-013: Retire `info.txt`

**Question.** Should `info.txt` remain as a second architecture document?

**Context.** `info.txt` was a 30 KB detailed write-up. D-007 had brought it back
into the maintained set, but it had already drifted in several places and
duplicated `architecture.md`. The user said there is no point in keeping it.

**Options.** (a) Keep and maintain both maps. (b) Delete `info.txt` and keep
`architecture.md` as the only map.

**Choice.** Option (b). `info.txt` is deleted. `architecture.md` is the only
architecture document, and `AGENTS.md` section 10 holds the rules. The facts
from `info.txt` that are still useful are in `architecture.md`. The old file
remains in git history if it is ever needed.

**Reason.** Two maps drifted apart, and the detailed one was stale. One current
map is more useful than two that disagree.

**Decided by.** User, 2026-11-08. Supersedes D-007 and D-006.

### D-014: A missing passkey is rejected before `Service_Auth.login`

**Question.** Should part 2 of Phase 3 assert "Server misconfigured" for a
missing passkey?

**Context.** `doGet` verifies the request signature before routing. For
`login`, `verifyRequest` can only authorise when the signature matches a
configured passkey, so `Service_Auth.login` never runs for the role whose
passkey is missing.
Its "Server misconfigured" branch is unreachable through the public route.
Reaching it would need a direct call to the service, which breaks the
test-through-the-public-interface rule.

**Options.** (a) Assert `Unauthorized` through `doGet` and leave the branch as
defensive code. (b) Test `Service_Auth.login` directly. (c) Change production
code.

**Choice.** Option (a). Part 2 asserts `Unauthorized`. The branch stays as
defence in depth and is noted here.

**Reason.** The public interface is what clients see, and `Unauthorized` is the
secure outcome. Reshaping production code is out of scope for this phase.

**Decided by.** Overseer, 2026-11-08.

### D-015: Backend tests use a private `vm` harness

**Question.** How should the Apps Script backend be tested in Node?

**Context.** Phase 3 needed tests for the router, auth, locking, tags and
splits without a Google account or a deployed web app.

**Options.** (a) Call the service functions directly. (b) Drive a deployed web
app. (c) Load all `.gs` files into one `vm` with in-memory fakes and go through
`doGet`.

**Choice.** Option (c). `tests/backend/harness.js` loads every `.gs` file into
one script, exposes `request`/`requestRaw`/`login`/`sheets`/`cache`/`helpers`,
signs independently, and offers test-only clock, lock and one-shot write-fault
hooks. `tests/backend/fakes.js` models the Apps Script services.

**Reason.** It exercises the real router, auth and sheet code, keeps the tests
fast and offline, and makes the fake contract explicit. Direct service calls
would miss the routing and auth boundary; a deployed app would be slow and
need credentials.

**Assumptions.** The two-argument `Utilities.computeHmacSha256Signature` is
modelled as latin1 because the real default is undocumented and production
always passes `Charset.UTF_8`. The fake A1 parser handles single cells only,
which is all production uses. The fake lock ignores the timeout and has no
concurrency. Write faults are one-shot and match sheet plus method, with an
optional skip count.

**Decided by.** Overseer, 2026-11-08, within the approved phase.

### D-016: Drop backup and restore

**Question.** Should the proposed backup and restore phase go ahead?

**Context.** `origin/test` holds an unmerged backup and restore attempt from
before the current split, tag and security work. Phase 4 was only to decide
whether it was still wanted.

**Options.** (a) Plan and rebuild the feature. (b) Drop it and leave the stale
branch. (c) Drop it and delete the branch.

**Choice.** Option (b). No backup and restore work. The `origin/test` branch is
left in place, unused.

**Reason.** The user does not want the feature and is happy with the app as it
is. Deleting the branch is unnecessary when it is harmless to keep.

**Decided by.** User, 2026-11-08.

### D-017: Remove the split history `total` field

**Question.** How should B-005 be fixed?

**Context.** `getSplitHistory` returns `total` as every physical row, but
filters PENDING rows out of `data`. The only known client paginates on
`hasMore` and ignores `total`. A visible count would still be wrong for the
current row-based paging unless the whole sheet were read and repaginated.

**Options.** (a) Remove `total`. (b) Return a visible count. (c) Document it
as physical rows and leave it.

**Choice.** Option (a). `total` is removed from the response. `hasMore` stays
the pagination contract.

**Reason.** It is honest, needs no extra sheet scan, and no known client reads
it. This is a wire-shape change, approved with the Phase 4 plan.

**Decided by.** User, 2026-11-08.

### D-018: Move the planning files into `docs/` and restore `CLAUDE.md` as a pointer

**Question.** Where should the planning files live, and how do Claude-based
tools load `AGENTS.md`?

**Context.** The user adopted a shared `AGENTS.md` template (via
`AGENTS_SETUP.md`) used across their repositories. It keeps only `README.md`,
`AGENTS.md`, `CLAUDE.md` and `ARCHITECTURE.md` in the root, puts the other
planning files in `docs/`, and adds a `README.md` section to the rules. Claude
tools read `CLAUDE.md` rather than `AGENTS.md`, and D-012 had deleted
`CLAUDE.md`.

**Options.** (a) Keep the root layout and this repository's own copy of the
rules. (b) Adopt the template layout, merging in this repository's specifics.

**Choice.** Option (b). `rough_plan.md`, `plan.md`, `completed_plan.md`,
`decisions.md`, `bugs.md` and `edge_cases.md` moved to `docs/` with `git mv`,
and `architecture.md` became `ARCHITECTURE.md`. `CLAUDE.md` is back, holding
only `@AGENTS.md`; it carries no instructions of its own, so D-012's single
policy file still holds. `AGENTS.md` keeps every repository-specific rule
(the richer section 2, sections 10.1 to 10.5) and gains the template's
`README.md` and file-location rules. Older entries here and in
`docs/completed_plan.md` keep the old file names as history.

**Reason.** One layout and one set of rules across the user's repositories,
and the same instructions for every agent tool.

**Decided by.** User, 2026-11-09. Amends D-012 (`CLAUDE.md` returns as a
pointer only).

### D-019: The tag-suggestion key lives in Script Properties

**Question.** Where should the API key for the tag-suggestion provider be
stored, and which route reaches the provider?

**Context.** Phase 6 adds a "Suggest tags" flow to the transactions screen: for
selected rows missing a Trip/Event or Category it proposes values, which the
treasurer reviews before saving. The frontend is a static public site, the sheet
is the database, and the Apps Script backend runs as the sheet owner and is the
only code that can read the sheet. Requests are HMAC-signed JSONP GETs, and the
login design deliberately never transmits the passkey, only a signature. The key
is billable, so leaking it costs money as well as access.

**Options.**

1. **Apps Script Script Properties, provider called from the backend.** The key
   sits on Google's side, readable only by accounts with edit access to the
   script, and never in the repo, the sheet, the browser or a request URL. The
   cost is a one-time setup in the Apps Script editor and a re-authorisation for
   the external-request scope.
2. **Config sheet cells.** Easy to edit, but the sheet is shared, copied,
   downloaded and versioned, so the key would leak through sharing and history.
   The read path would also have to be kept out of `getAppData` forever.
3. **Browser storage, key entered in Settings.** No editor needed, but the key
   would have to reach Script Properties through the signed request URL, which
   is exactly what the login design avoids for the passkey. It would also be
   exposed to any XSS and copied to every device the treasurer uses.
4. **Key in the static frontend.** Public by definition, because the site is.
   Not an option.
5. **A separate proxy such as a Cloudflare Worker.** Adds an account, a
   deployment and a second place to keep secure, for no gain over option 1.

**Choice.** Option 1. Script Properties `AI_PROVIDER`, `AI_MODEL` and
`AI_API_KEY`, with `AI_BASE_URL` optional, read only by `Service_AI.gs` and
never returned. The action is admin-only. Anyone with the script URL and the
full-access passkey can use the feature on any device, exactly as tagging works
today, but nobody can read the key. There is one admin role, so this cannot be
limited to some editors without per-user accounts.

**Reason.** It is the only place that is server-side, out of git and out of the
sheet. The user confirmed this route and the admin-only scope on 2026-11-10.

**Decided by.** User, 2026-11-10.

### D-020: Providers are chosen through a registry, not a hardcoded vendor

**Question.** How should the app support DeepSeek today and other providers
later?

**Context.** The user wants DeepSeek first but does not want to be tied to it.
Most hosted inference APIs speak one of two wire formats, and Apps Script can
only call them through `UrlFetchApp`.

**Options.** (a) Hardcode DeepSeek. (b) A registry of provider settings plus a
small adapter per wire family. (c) Add a provider SDK or library.

**Choice.** Option (b). `AI_CONFIG.PROVIDERS` maps a name to
`{family, baseUrl, path}`. The `openai` family covers any OpenAI-compatible
chat-completions endpoint (DeepSeek, OpenAI, OpenRouter and self-hosted
gateways) and `anthropic` covers the Messages API. The model always comes from
`AI_MODEL`, and `AI_BASE_URL` may override the host. Adding an
OpenAI-compatible provider is one registry entry.

**Reason.** No new runtime dependency, the wire details stay inside
`Service_AI.gs`, and callers see the same interface whichever provider is
configured. A library would add a deployment dependency for two small request
shapes.

**Decided by.** Overseer, 2026-11-10, within the approved phase.

### D-021: Suggestions are reviewed, never auto-applied, and only fill gaps

**Question.** Should a returned suggestion be applied automatically, saved as a
pending edit, or held for approval?

**Context.** A wrong tag on a financial row is worse than a slower flow, and the
user described a review step: suggest, show the proposals, approve, then save
like normal tagging.

**Options.** (a) Apply on return. (b) Write into the existing pending changes so
the normal Save applies them. (c) A review panel that returns the accepted
rows, which then go through the pending-changes save.

**Choice.** Option (c), with two rules: a suggestion only fills a tag that is
empty, and no row is applied without a tick. Inline editing of a proposal is
out of scope for v1 and can be added later.

**Reason.** It gives the user the explicit approval they asked for, and reusing
the pending-changes save means the feature adds no second write path. Proposals
are never written anywhere until Apply, so a bad model reply costs nothing.

**Decided by.** User, 2026-11-10.

### D-022: Editable suggestions and manual selection for missing tags

**Question.** Should the review dialog let the editor change suggested tags and
fill in missing fields that the AI left blank, and how should rows with zero
AI suggestions and already-tagged fields behave?

**Context.** In v1 (D-021), inline editing in the review dialog was deferred,
unsuggested missing fields were hidden, and rows where the AI proposed neither
field were dropped. The user asked to edit any suggested tag, see "No tag" when
the AI did not suggest one, and select tags manually in the popup.

**Options.**

1. Keep `reconcileSuggestions` strict and add a review-row builder plus
   `TagSelector` editing in `TransactionsSuggestionsModal`: show all
   still-eligible requested rows (rows with zero AI suggestions start unticked
   with disabled ticks until a tag is chosen), show `"No tag"` for any
   unsuggested missing field, allow editing/clearing missing/suggested fields,
   and keep already-set (`kept`) tags read-only.
2. Allow editing already-set (`kept`) tags inside the review dialog too, or
   drop rows that received zero AI suggestions.

**Choice.** Option 1. Proposals and manual picks in the review dialog still only
fill tags that were blank on the row (never overwriting an already-set tag),
and nothing is applied without a tick. Rows with zero AI suggestions appear
unticked in the dialog and auto-tick once a tag is picked.

**Reason.** Preserves D-021's safety guarantee that AI review never overwrites an
existing tag while letting the user correct AI proposals and finish tagging all
selected rows in one pass. Confirmed by the user on 2026-11-17.

**Decided by.** User, 2026-11-17. Amends D-021.

### D-023: Shift and Ctrl/Cmd click selection semantics

**Question.** How should modifier clicks behave across every group of
checkboxes, and where should that behaviour live?

**Context.** All checkbox groups in the app currently toggle one box on a plain
click and keep the other selections. Some groups re-render their list after a
change, some update in place, some have a Select All box, and the AI review
dialog has disabled ticks. No group handles modifier keys. The user asked for
the normal behaviour of other apps and websites: Ctrl/Cmd+click selects
multiple, and Shift+click selects everything between the initial click and the
Shift click.

**Options.**

1. **One shared DOM binder per group, using the desktop file-manager model.**
   Plain and Ctrl/Cmd clicks keep the existing toggle and move the anchor.
   Shift+click applies the clicked box's new checked state to every enabled box
   from the anchor to the click, leaves selection outside the range alone, and
   does not move the anchor. The binder reads the current DOM order and skips
   disabled boxes. Groups opt in with `data-select-id`.
2. **Gmail model.** Shift+click always checks the range, never unchecks it.
   Simpler to describe, but a Shift click on an already selected box cannot
   remove a range, and it ignores the clicked box's state.
3. **Repeat the logic in each component.** No shared helper, but the anchor,
   modifier, disabled and ordering rules would drift between groups.
4. **Make a plain click select only that box.** This is what a file manager does
   for rows, but every current checkbox group is additive and existing bulk
   tagging and filtering depend on that. It would be a breaking behaviour change
   and would require changing existing tests.

**Choice.** Option 1, as a single deep module,
`bindCheckboxRange(container, { onRange })` in `src/shared/checkbox-range.js`.
Plain click stays additive, so Ctrl/Cmd already selects multiple without
clearing; the binder records the anchor. Shift+click applies the clicked state
to the range, so it can select or deselect. Selection outside the range is kept.
The anchor is a string id, not a DOM node, so it survives a re-render or sort. A
Select All checkbox has no `data-select-id`, is never part of a range, and
resets the anchor. Standalone toggles such as accessibility mode and "Show new
transactions only" are out of scope because a range has no meaning for them.

**Reason.** It matches the behaviour users know from desktop lists, supports
both selecting and deselecting a range, and does not change the existing
additive click that bulk tagging and filtering rely on. Keeping the rules in one
module means every group gets the same anchor, ordering and disabled handling,
and no group needs its own copy. The module binds to each list rather than to
`document`, so it does not add a new global event.

**Decided by.** Overseer, 2026-12-11, within the feature the user requested.

### D-024: Add CI tests and gate the org mirror on them

**Question.** Should the repository get an automated test workflow, what should
it run, and how should it relate to the workflow that mirrors `main` to
`UMHC/umhc-treasury`?

**Context.** The only workflow is `.github/workflows/sync.yml`, which runs on a
push to `main` and force-pushes `main` to `UMHC/umhc-treasury`, which hosts the
public site. It runs no checks, so a broken commit is published. D-002 said the
tests stay local and should be revisited if a test workflow were ever added.
The user asked for proper CI testing before the mirror push. The repository is
public, so standard GitHub-hosted runners are free.

**Options.**

1. **Keep tests local only.** No workflow, no cost, but a failing commit still
   reaches the public site and nothing checks pull requests.
2. **One `ci.yml` with a `verify` job and a dependent `sync` job.** Tests run on
   pull requests and on pushes to `main`; the mirror job declares
   `needs: verify` and only runs on a push to `main` from this repository.
3. **Gate `main` only.** Add checks before the mirror but not on pull requests.
   A broken commit can still merge; it just is not published.
4. **A separate `ci.yml` and `workflow_run` for the mirror.** Keeps the files
   apart, but `workflow_run` adds indirection and is harder to reason about.

**Choice.** Option 2, one `.github/workflows/ci.yml`, on `ubuntu-latest` with
Node 22 only. The `verify` job runs `npm ci`, `npm test` and
`npm run format:check`, with `permissions: contents: read`, a ten minute
timeout, and concurrency that cancels superseded pull-request runs but never a
deployment. The `sync` job keeps the existing force-push and
`secrets.DESTINATION_TOKEN`, runs only after `verify`, and only for
`push` events from `LucasHolik/umhc-treasurer`. Branch protection on `main`
requires the `Verify` check; it is enabled after the workflow lands, with
administrators still able to bypass in an emergency.

**Reason.** Pull requests are checked before they merge, and the deployment
cannot publish a revision that fails its own suite. One file with `needs:` is
simpler and more reliable than `workflow_run`. Public runners make a single
Ubuntu job free and fast (the suite takes about 1.4 s), and local runs on macOS
and Windows continue to cover the other platforms as D-008 says. A Windows or
macOS matrix would add wall-clock time without testing anything the suite does
differently.

**Applied.** Branch protection was enabled on `main` on 2026-12-11 through the
GitHub API: the required status check is `Verify` (GitHub Actions), `strict` is
false so a branch does not have to be up to date before merging, force pushes
and branch deletions are disabled, no review is required, and administrators
can still bypass in an emergency (`enforce_admins` false). Non-admin merges are
blocked until `Verify` passes.

**Decided by.** User, 2026-12-11.

### D-025: Pin Prettier and Node for CI

**Question.** How should CI and local machines run the same formatting tool and
Node version?

**Context.** `format` and `format:check` call `npx -y prettier@3`, which
downloads the latest 3.x on every run and therefore can change between runs
without a commit. There is no `.nvmrc`, and the tests need Node 22.6 or later
because earlier versions do not expand the quoted glob and Node 22.0 to 22.5
fail three debounce tests (D-008).

**Options.**

1. **Leave `npx -y prettier@3`.** No new dependency, but CI needs the network
   every run and a new Prettier minor could reformat the repository and break
   the check with no code change.
2. **Pin Prettier as a devDependency, add `.nvmrc` and `engines`.** One
   development-only dependency, reproducible runs, and the Node requirement is
   stated once.
3. **Vendor a formatter.** Unnecessary weight for a development tool.

**Choice.** Option 2. `prettier` `^3.10.2` is a `devDependency`; the scripts use
the local binary (`prettier --check .`); `npm run check` runs the tests and the
format check together; `.nvmrc` holds `22`; `engines.node` is `>=22.6`. CI
installs with `npm ci` and reads the Node version from `.nvmrc`.

**Reason.** The lockfile makes the CI run reproducible, removes a per-run
download, and means a Prettier patch cannot change the gate by surprise.
Prettier is development only and is not shipped with the static app. The
`check` script gives local and CI one command to run.

**Decided by.** User, 2026-12-11.

### D-026: Trip/Event sort values come from committed tag data

**Question.** When the Trip/Event tag table is sorted by Status or Type, should
a pending status, Type or rename change the sort order before it is saved?

**Context.** Status and Type are edited through the tag queue and rendered
from virtual maps that include pending operations. Sorting those virtual
values made a row jump on every status click. The user asked for the sort to
consider what the tag currently is, not what it is being turned into.

**Options.** (a) Sort by the virtual values and accept the movement. (b) Sort
by the committed values from the store, keeping the cells showing pending
values, and use the new values after the save reload. (c) Apply pending
changes only when the sort is chosen, so the order does not change until the
next sort.

**Choice.** Option (b). The Status and Type columns get their sort values from
`getCommittedTripSortValues(tagsData, tag, queue)` in `tags.logic.js`. It
resolves a pending Trip/Event rename back to the committed tag name, so a
rename also keeps the committed sort value until save. The cells continue to
render pending values.

**Reason.** It keeps the row stable while a change is being made and reflects
the saved state as soon as the data reloads. Sorting is not a commitment step,
so Option (c) would be surprising after a save.

**Decided by.** User, 2026-12-19 (request); implemented in Phase 10, part 1.

### D-027: Backup and restore live in the spreadsheet-bound Apps Script

**Question.** Should backup and restore be reinstated, and where should they
run?

**Context.** D-016 dropped backup and restore on 2026-11-08. The user has now
asked for a downloadable backup and a restore that can rebuild the database
from it, and agrees that restore should be owner-only. The static frontend
reaches the backend through signed JSONP GET requests. Restoring a whole file
over that route would need a large upload, chunking and a new public
destructive action. The Apps Script project is already bound to the
spreadsheet and shares its script lock.

**Options.**

1. **Add download and restore routes to the public JSONP API.** Convenient
   from the main app, but a large restore cannot be one request; chunking
   exposes partial states and adds a destructive public surface.
2. **Put both tools in the bound spreadsheet's Apps Script project.** A custom
   menu opens an Apps Script sidebar. The browser talks to the script with
   `google.script.run`, so no file or restore call crosses the public JSONP
   route. The owner must open the spreadsheet to use the tools.
3. **Deploy a separate owner-only Apps Script web app.** This also avoids
   JSONP, but adds a second deployment and access rule and loses the natural
   bound-script menu. It must share a script project with the backend to share
   its lock.

**Choice.** Option 2. Both **Download backup** and **Restore from backup** live
in the same spreadsheet-bound Apps Script project. No restore action is added
to `Code.gs` or any public action allow-list, and the static frontend is
unchanged. Owner-only access comes from keeping edit access to the
spreadsheet and its script with the owner; helpers continue to use the web
app. Anyone who can edit the script can change it, so a passkey-based check
would not improve that boundary.

**Reason.** This removes the JSONP upload problem, keeps the destructive
operation off the internet, and lets restore use the same script lock and
marker as the backend. It also gives the owner one place to download a backup,
validate a file and restore it.

**Supersedes.** D-016.

**Decided by.** User, 2026-12-25.

### D-028: The backup is a versioned JSON snapshot of the app's own data

**Question.** What should a backup contain, and in what format?

**Context.** The database is four Google Sheets in a spreadsheet. Some of the
values returned to the frontend are derived, split history contains temporary
PENDING rows, and Config contains plaintext passkeys. AI settings are Script
Properties, and sessions live in the script cache. A restore must recover
what the app actually stores, not the merged or sorted view on screen.

**Options.**

1. **Export the `getAppData` response.** Simple, but it omits headers, raw
   Split Transaction rows, blank-versus-default tag details and dates in
   their stored form. It is a view, not a faithful backup.
2. **Export raw app data as JSON, versioned and checked.** Includes the exact
   stored rows and order for Finances, Tags and Split Transactions, plus the
   opening balance, under a format name and version with a timestamp and
   checksum. Secrets, caches, Script Properties, PENDING rows and unrelated
   tabs are excluded.
3. **Export raw app data as TOML.** Readable, but TOML lacks null and is
   awkward for arrays of records and typed dates. It would add conversion
   rules for no benefit.

**Choice.** Option 2. A UTF-8 `.json` file has `format`
`umhc-treasurer-backup`, `version: 1`, `exportedAt` in ISO UTC,
`data: { finances, tags, splitTransactions, openingBalance }` and a SHA-256
`checksum` over the canonical format and data. Each sheet has an ordered
`headers` array and an array of rows. Values use JSON strings, finite numbers,
booleans and `null`; Date values use an explicit tagged encoding so they can
be revived, and unsupported cell values fail the export. Rows keep their
stored order. PENDING split rows are omitted from both export and restore.
The file limit is 25 MiB, with a clear error rather than truncation.

The file contains no passkeys, session data, cache entries, AI provider
settings or unrelated tabs. It is plaintext financial data and must be kept
somewhere other than only the Google Drive account it protects. Version 1
accepts only the current headers; any future schema change needs a new
version and an explicit migration.

**Reason.** A backup must round-trip the database rather than a screen. JSON
is native to Apps Script and the browser, represents blanks and dates
explicitly, and can be validated before restore. Excluding secrets prevents a
backup file from becoming a new credential leak.

**Decided by.** Overseer, 2026-12-25, within the approved direction.

### D-029: Restore is fail-closed, confirmed and rerunnable

**Question.** How should restore behave if writing several tabs fails partway
through?

**Context.** Apps Script cannot make a multi-sheet replacement atomic.
Calling the ordinary save helpers would change timestamps, re-sort rows, mint
new IDs and route the import through normal business logic. A rollback is
another sequence of writes that can itself fail. The app must never show a
half-restored database as valid.

**Options.**

1. **Clear and write with the existing helpers, then try to roll back on
   error.** This was the shape of the old prototype. A failed rollback leaves
   data visible and the restore cannot be retried deterministically.
2. **Stage the restore in temporary sheets and swap them.** This reduces the
   damaged window, but the rename and delete steps are still not atomic and
   add a second recovery protocol.
3. **Lock, mark restore in progress, replace in place, verify, then clear the
   mark.** Validation and confirmation happen before any write. The marker is
   cleared only after a read-back matches the backup. If anything fails, the
   marker stays; the app refuses normal data actions, and running the same
   restore again completes it.

**Choice.** Option 3. Restore runs inside the same script lock as the backend,
sets a persistent Script Properties marker before its first write and clears
it only after verification. It requires the exact confirmation phrase
`RESTORE`, writes only the three app data tabs and Config's opening balance,
leaves the passkeys and unrelated tabs alone, and uses raw writers that
sanitise formula-leading strings and preserve dates and blank values. A failed
restore is not automatically rolled back. While the marker is set, the public
API refuses data reads, writes, tag suggestions and login, because login
performs Config layout upkeep. Ping and logout remain available. A new restore
is still allowed so an interrupted restore can be repeated from the same file.

**Reason.** The failure mode is safe and honest: partial data is never shown
as normal data, and recovery is the same validated operation repeated. This is
simpler and more reliable than maintaining a second rollback path that shares
the same failure modes.

**Decided by.** Overseer, 2026-12-25, within the approved direction.

### D-030: Serialise `suggestTags` tag read and `login` with the script lock

**Question.** Phase 11, Part 3 requires checking the restore marker under the
same script lock as every protected action, including `login` and
`suggestTags`'s tag read (releasing the lock before the external AI call). That
conflicts with the existing test `"suggestTags takes no script lock"` in
`tests/backend/ai.test.js` (lines 672 to 688). Should we update that test to
reflect the new locking contract, or leave `suggestTags` unlocked?

**Context.** `tests/backend/ai.test.js:672-688` held the script lock with
`backend.helpers.holdScriptLock()` and called
`backend.request("suggestTags", ...)` without logging in beforehand, asserting
that the request succeeded while the lock was held. Phase 11, Part 3 (D-029)
requires serialising the restore-marker check under the script lock for `login`
(which performs Config layout upkeep) and for `suggestTags`'s tag read (while
still releasing the lock before calling `UrlFetchApp.fetch`).

**Options.**

1. Keep the locked marker check for `login` and `suggestTags`'s tag read, and
   update `tests/backend/ai.test.js:672-688` to verify both that `suggestTags`
   returns `"System is busy"` while the lock is held and that the script lock is
   released before calling `UrlFetchApp.fetch`.
2. Leave `suggestTags` (and/or `login`) outside the script lock, keeping the
   existing test untouched at the cost of a restore-marker race window.

**Choice.** Option 1. `login` and the short marker + tag-read step of
`suggestTags` run inside `Service_Lock.withScriptLock`; `suggestTags` releases
the lock before calling the AI provider. `tests/backend/ai.test.js` replaces
`"suggestTags takes no script lock"` accordingly, as documented in
`docs/plan.md` Phase 11, Part 3.

**Reason.** Closes the restore race window as required by D-029 while keeping
the Phase 6 guarantee that slow external AI provider calls never hold the
script lock or block saves.

**Decided by.** User, 2026-12-26.

### D-031: Detect committee year from Trip Type names (`N/N+1`), frontend-only

**Question.** How should the app determine which committee year a tag belongs to
(for example `25/26` or `26/27`), and how should the "Current year" quick toggle
know which committee year is current, without storing extra tag date fields in
Google Sheets?

**Context.** Tags have no date or year column in the `Tags` sheet, and the club
committee year does not start in January (it normally turns over around the
March AGM). Trip/Event names use mixed patterns (such as `"social 25/26"` and
`"Glenridding Oct 2025"`), whereas Trip Types already group trips by committee
year with an `N/N+1` marker (such as `25/26` or `26/27`). Adding a sheet column
or storing AGM dates in the backend would require Google Sheet schema changes,
Apps Script redeployment and backup-format updates (`Service_Backup.gs`).

**Options.**

1. **Read `N/N+1` from Trip Type names (with fallback to Trip/Event names),
   frontend-only, and pick the latest detected year for "Current year".** No
   sheet, backend or backup changes; no AGM date storage needed. A Trip Type's
   year comes from its own name; a Trip/Event inherits its committed Trip Type's
   year first, falling back to its own name if its Trip Type has no `N/N+1` or
   is unset; tags with no `N/N+1` appear under `No year`. "Current year" toggles
   to the highest detected `N/N+1` across tags.
2. **Parse month+year from Trip/Event names using a stored AGM month.** Works
   without Trip Type grouping, but requires storing and maintaining AGM month or
   dates (in `localStorage` or the backend) and adds month-parsing ambiguity.
3. **Infer committee year from transaction dates.** Works on undated tag names,
   but fails for planned tags with zero transactions and misclassifies trips
   with early deposits or late reimbursements across the handover boundary.
4. **Add a `Year` column to the `Tags` Google Sheet.** Explicit source of truth,
   but requires live sheet edits, Apps Script redeployment, backup v2 migration
   and manual entry on every new tag.

**Choice.** Option 1. Committee year detection is 100% frontend-only, parsed in
a pure core module (`src/core/committee-year.js`) from consecutive year pairs
(`N/N+1`, such as `25/26`, `2025/26`, `2025/2026`, `25-26`), normalised to
`YY/YY`. For a Trip/Event tag, its committed Trip Type name takes precedence so
children stay grouped with their Trip Type; if absent or undated, the
Trip/Event's own name is checked; otherwise it falls into `No year`. The
**Current year** quick button targets the latest detected `N/N+1` year, and an
in-app explanation in the Tags section documents these rules for the treasurer
and helpers.

**Reason.** It takes advantage of the existing Trip Type naming convention with
zero backend or data-model overhead, keeps early deposits and late refunds with
their trip's committee year, works for zero-transaction planned tags, and keeps
the parsing behind a pure module seam if explicit metadata is ever wanted later.

**Decided by.** User, 2026-12-26.

### D-032: Tags page status and committee-year filtering behaviour

**Question.** How should status and committee-year filters work across the Tags
page tabs (`Trip Types`, `Trip/Event Tags`, `Category Tags`), the Trip Type
drill-down (`TagsSubList`), Edit Mode and unsaved tag edits?

**Context.** Only Trip/Event tags carry a status (`Active`, `Completed`,
`Investment`, `Completed Investment`), while Trip Types aggregate their child
Trip/Events. Pending status and Trip Type changes live in a save queue until the
editor clicks Save Changes, and `D-026` already keeps sorting anchored to
committed values so rows do not jump mid-edit.

**Options.**

1. **Shared multi-select status and committee-year filters (plus Current year
   toggle), Trip Type roll-up recalculation, hide empty Trip Types when
   filtering (3A), and D-026 committed-value stability.**
   - Show the filter controls on `Trip Types` and `Trip/Event Tags` (hidden on
     `Category Tags`), sharing one filter state across both tabs and carrying it
     into the Trip Type drill-down (`TagsSubList`).
   - Status checkboxes (all four ticked by default) and multi-select committee
     year checkboxes (all ticked by default, plus **Current year** toggle and
     **Reset filters**), both using `bindCheckboxRange` (`D-023`).
   - On `Trip Types`, filter Trip/Events first and sum only matching trips into
     each Trip Type's Income, Expense, Net and Uses. Outside Edit Mode, hide
     Trip Types with `0` matching transactions whenever any filter is active
     (narrowed status, narrowed year, or timeframe other than `all_time`), while
     keeping the default unfiltered view identical to today (option 3A). In Edit
     Mode, never hide empty Trip Types and keep newly added tags visible so
     empty or brand-new tags can always be managed.
   - Evaluate filters against committed status and committed Trip Type (per
     `D-026`) so cycling a status or reassigning a Type before saving never
     makes a row vanish mid-edit.
2. **Always hide zero-transaction Trip Types outside Edit Mode (option 3B).**
   Cleaner when unused Trip Types exist, but changes the default unfiltered view
   and hides newly planned Trip Types even when no filter is applied.
3. **Single-select year dropdown and independent per-tab filters.** Simpler UI,
   but cannot combine two years (or a year plus `No year`) and loses context
   when switching between Trip Types and Trip/Event Tags.

**Choice.** Option 1. No separate "Hide completed" button is included; users
toggle the four status checkboxes directly and use **Current year** for quick
committee-year focus.

**Reason.** Recalculating Trip Types from matching trips keeps the Trip Types
summary and its drill-down totals consistent, option 3A preserves the existing
default view and tests while hiding empty Types whenever filtering is active,
multi-select checkboxes allow flexible combinations (such as current year plus
`No year`), and committed-value filtering prevents rows from disappearing while
unsaved edits are in progress.

**Decided by.** User, 2026-12-26.
