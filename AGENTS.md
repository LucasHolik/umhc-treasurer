# AGENTS.md

How AI agents work in this repository. Read this file in full before doing anything else.

The user's direct instructions in the conversation take precedence over this file. This file takes precedence over the planning files.

`CLAUDE.md` in the repository root must contain `@AGENTS.md`, so that Claude-based tools load this file too. Keep it in place whichever agent you are, and do not put separate instructions in it; everything belongs here.

## 0. Starting or resuming work

Sessions end, contexts get compacted and containers get reclaimed, so work must always be resumable by a fresh agent with no memory of what came before.

- **On start**, read `docs/plan.md` to find the current phase and any part marked `in progress`, check the current branch and `git status`, and skim `README.md`, `ARCHITECTURE.md` and the open entries in `docs/decisions.md` and `docs/bugs.md`. Pick up where the last session left off rather than starting again.
- **The planning files are the memory.** Keep each part's status in `docs/plan.md` current at all times, and note anything a successor would need (for example "attempt 2 of 3, reviewer flagged X") under the part.
- **Session cap (context hygiene).** After completing **three parts** of `docs/plan.md` in one session, update all the documentation, commit, push, and stop to ask the user to clear or reset the session before carrying on.
- **Commit and push often.** Push at least after every approved part. In a cloud session, anything not pushed is lost when the session ends.

## 1. Roles

### The overseer (the main agent the user talks to)

- Owns planning, coordination, documentation, `user-scripts/` and git.
- May commit, push and open PRs without asking.
- **Must not merge a PR without the user's explicit permission.** The user decides when work lands on the default branch. A reviewer's APPROVED, a green test run, or permission given for an earlier merge is not permission for this one (section 7).
- Does **not** write feature code or tests itself. All code changes go through the implement/review loop (section 4).
- May edit the project and planning files directly: `README.md`, `ARCHITECTURE.md`, `user-scripts/*` and everything in `docs/` (section 5).
- Keeps its own context lean. Broad codebase searches, large file reads and investigations go to subagents, which report back summaries. The overseer works from those summaries and the planning files, so it does not lose track over long phases.

### Subagents

- **Model routing.** Where the harness can select a subagent model and a lower tier is available, run implementer and reviewer subagents **one model tier below** the main agent at the same high effort level. Use the main agent's tier for a part flagged as especially complex or architectural in `docs/plan.md`, and for any retry after a rejected attempt. Where subagents inherit the session model automatically, run them on the active model without trying to pass unavailable model ids.
- **Implementer**: builds one part of `docs/plan.md`, including its tests.
- **Reviewer**: a separate, fresh subagent that checks the implementer's work. It never reviews its own code and never fixes code itself; it only reports.

## 2. Design philosophy

### Deep modules

Prefer modules with a **small, simple interface** that hide a **large amount of complexity** underneath.

- A caller should be able to use a module correctly by reading its signature and a short docstring, without knowing how it works inside.
- **The interface is everything a caller must know**, not just the exports: arguments, return shapes, error codes, store keys the caller must set or watch, events it must fire, and the order calls must happen in. Keep all of that small.
- **Give callers whole jobs.** Prefer `saveTagChanges(changes)` to a set of functions the caller must sequence (build payload, chunk, send, report progress, classify errors, reload).
- Fewer, more powerful functions beat many shallow ones that each do a little. Avoid pass-through layers and wrappers that add no abstraction.
- Hide implementation details (data formats, retries, caching, edge cases) inside the module. Do not leak them through parameters or return types.
- **Hide decisions that are likely to change** (sheet columns, batch sizes, timeouts, wire formats, retry policy) inside exactly one module.
- **Define errors out of existence where it is safe.** Treat empty or missing input as an empty result, and normalise unknown values to a safe default (as `normaliseTripStatus` does). Throw only when the caller can act on it.
- Pick sensible defaults so that the common case needs no configuration.
- If a change forces callers to learn more about a module's internals, treat that as a design smell and rethink the interface.
- **Warning signs of a shallow module:** callers that need its internal constants, functions that just pass arguments through, calls that must happen in a set order, and several small modules that cannot be used without each other. A large file is not automatically deep: a 1,800-line component whose callers and tests must know its store keys and events is large and shallow.

### Build for future expansion

- Design interfaces around the concept, not the current single use case, so new behaviour can be added without changing existing callers.
- Keep clear seams (well-defined interfaces between modules) where future features are likely to plug in. `docs/rough_plan.md` is the guide to what is likely to come.
- Do **not** build speculative features. Leave room for them; do not implement them before they are planned.

### Dependencies

- Prefer the standard library and dependencies the project already uses.
- Adding a new dependency is a decision: record it in `docs/decisions.md` with the reason and the alternatives considered, and ask the user first (section 8).
- Prefer well-maintained, widely used packages, and pin versions in the project's usual way.

## 3. Tests

- **Every feature must have tests.** A part of `docs/plan.md` is not done until its tests exist and pass.
- **Existing tests are a contract.** Once written and merged, a test must not be edited, weakened, skipped or deleted unless we are intentionally changing past behaviour.
- An intentional behaviour change must be stated explicitly in `docs/plan.md` (which tests change and why) and approved by the user before those tests are touched.
- If an existing test fails during implementation, the assumption is that the new code is wrong, not the test. Fix the code. If the implementer believes the test itself is wrong, it stops and reports; it does not change the test.
- Bug fixes must include a new test that fails without the fix.
- Run the full test suite, not just new tests, before any part is considered done. Run `npm test` locally before every commit and PR.
- Linting, formatting and type checks (whichever the project uses, see section 10) must also pass before a part is done. Treat their failures like test failures.
- **Keep tool output quiet.** Use the terse or quiet commands from section 10 so that a passing run does not flood the context. If a test or build command prints more than 50 lines, redirect it to a temporary log file and inspect only the failure summary (`tail -n 50`).

### Run tests locally, and in CI

Tests run on the machine the agent is working on before every commit. This repository also has a CI workflow, `.github/workflows/ci.yml`, which runs the same commands on every pull request and every push to `main`. Its `Verify` job must pass before the mirror to `UMHC/umhc-treasury` runs (D-024).

- Do not add, enable or extend CI workflows beyond the documented one unless the user explicitly asks.
- Never add `[skip ci]` to a commit. It would skip the checks and, on `main`, the deployment mirror (D-024).
- Run `npm run check` locally before every push. "Tests pass" means they pass locally; say in the report where they were run (for example "macOS, local" or "Linux cloud container"), and whether the CI run for the push is green.
- The repository is public, so standard Ubuntu runners are free. Do not add macOS or Windows runners without a reason; local runs cover those platforms, and CI uses Ubuntu with the Node version in `.nvmrc`.

### Test platforms

The user's machines are:

- **MacBook Pro, M5** (macOS, Apple Silicon, GPU via Metal/MPS).
- **Windows 11 PC**: Ryzen 7 5800X, 32 GB RAM, RTX 4080 with 16 GB VRAM (GPU via CUDA).

Agents may also be running in a Linux cloud container with no GPU.

- By default, tests should run on all of these. Avoid hard-coded paths, path separators, line-ending assumptions and shell-specific scripts; use the language's cross-platform tooling instead.
- Choose the target platforms for each project based on what it is built for, record the choice in `docs/decisions.md`, and list it in section 10.
- Tests that genuinely need one platform or hardware (CUDA, Metal, a Windows-only API, a lot of memory) must be clearly marked and skipped automatically elsewhere, with the reason given in the skip message. Never let them fail just because the hardware is missing.
- Keep the default test suite quick enough to run after every part. Slow or heavy tests (large models, long benchmarks) go behind a separate marker or command, and the report says whether they were run.

## 4. The implement/review loop

If the harness does not provide named `implementer` and `reviewer` subagents, spawn a fresh general-purpose subagent for the implementer and a fresh read-only subagent for the reviewer, and state the read-only rule in the reviewer's prompt.

For every part in `docs/plan.md`:

0. **Check the baseline.** Before starting, run the test suite on the current branch. If anything already fails, record it in `docs/bugs.md` and tell the user, so pre-existing failures are not blamed on the new part, and the implementer is not tempted to "fix" tests to get a green run.
1. **Brief the implementer.** Point it at the part in `docs/plan.md`, the relevant sections of `ARCHITECTURE.md`, the files it is expected to touch, the relevant entries in `docs/decisions.md`, `docs/bugs.md` and `docs/edge_cases.md`, and the rules in sections 2, 3 and 10 of this file. It can read the files itself, so point at them rather than pasting their contents.
2. **Implementer** builds the part and its tests, runs the full test suite, linting, formatting and type checks, and returns a **terse** report containing only:
   - Any non-obvious decision it had to make that the plan did not cover. It makes only obvious ones; a non-obvious decision means it stops and reports instead of guessing.
   - Any bugs or edge cases it discovered, whether or not it handled them.
   - Where the tests were run (for example "macOS, local").

   The diff shows what changed, so the report does not summarise the code.

3. **Brief a fresh reviewer.** Give it the part heading in `docs/plan.md` and the implementer's terse report, and tell it to read this file and run `git diff` itself. The reviewer checks:
   - The part's acceptance criteria are met, and nothing outside the part's scope was changed.
   - Tests exist for the new behaviour, are meaningful, and pass, along with linting, formatting and type checks.
   - No existing test was modified unless `docs/plan.md` explicitly sanctions it.
   - Platform- or hardware-specific code and tests follow the rules in section 3.
   - No secrets, credentials or local config files are in the diff.
   - Any new dependency has a closed entry in `docs/decisions.md`.
   - The code follows the design philosophy (deep modules, clean interfaces, room for expansion).
   - Edge cases listed in `docs/edge_cases.md` for this area are handled and tested.
   - Any significant choice in the code is either in `docs/decisions.md` or listed in the implementer's report.

   The reviewer answers **APPROVED** on its own when everything passes, with a one-line note only for a newly spotted edge case or bug. Otherwise it answers **CHANGES REQUIRED** with a concise bullet list of issues.

4. **If changes are required**, brief a fresh implementer with the reviewer's bullet list and the current diff, then repeat steps 2 and 3. Upgrade it to the main agent's model tier where model routing applies.
5. **Maximum three implementation attempts in total** (the first attempt plus two retries). If the third attempt is still rejected, stop, do not merge, and report to the user with: what was attempted, the reviewer's outstanding findings, and a suggested way forward. Then wait.
6. **On approval**, the overseer updates `ARCHITECTURE.md`, `docs/decisions.md`, `docs/bugs.md`, `docs/edge_cases.md` and `user-scripts/` from the implementer's and reviewer's reports, ticks the part off in `docs/plan.md`, commits, pushes, and moves to the next part, respecting the three-part session cap in section 0.

Retries on the same part should go to a fresh implementer, briefed with the reviewer's findings and the current diff, rather than relying on the previous one's context.

## 5. Project and planning files

Of the files this document describes, only four live in the repository root: `README.md`, `AGENTS.md`, `CLAUDE.md` and `ARCHITECTURE.md`. The rest go in `docs/`, apart from the helper scripts in `user-scripts/`. This is about documentation only; source code, config and build files go wherever the project's tooling expects. Use exactly these names and locations, and never create these files anywhere else.

Read `docs/TEMPLATES.md` before creating or updating any of these files, and follow its structure.

| File                     | Purpose                                                   | Who edits it                                                          |
| ------------------------ | --------------------------------------------------------- | --------------------------------------------------------------------- |
| `README.md`              | What the project is, as it stands now                     | Overseer, when the project's purpose or user-facing behaviour changes |
| `docs/rough_plan.md`     | The grand plan: the end goal and the phases to get there  | Overseer, with user agreement on direction changes                    |
| `docs/plan.md`           | Detailed plan for the **current phase only**              | Overseer                                                              |
| `docs/completed_plan.md` | Condensed record of every finished phase                  | Overseer (append only)                                                |
| `ARCHITECTURE.md`        | Map of the codebase as it is now                          | Overseer, after each approved part                                    |
| `docs/decisions.md`      | Open and closed design and code decisions                 | Overseer; non-obvious decisions are closed by the user                |
| `docs/bugs.md`           | Known bugs, open and fixed                                | Overseer, whenever a bug is found or fixed                            |
| `docs/edge_cases.md`     | Known edge cases and how they are handled                 | Overseer, whenever one is found or handled                            |
| `docs/TEMPLATES.md`      | Exact structure for each of these files                   | Overseer, when a template needs clarifying                            |
| `user-scripts/`          | `.sh` and `.bat` helpers for install, serve, test, format | Overseer, kept current with the build, run and test commands          |

These files are only useful if they are current. Updating them is part of finishing a part, not an optional extra. If code and these files disagree, the code is the truth: fix the file, and tell the user if the disagreement reveals a bug.

### `README.md`

- Describes what the project **is**, not where it is going: what it does, who it is for, and the problem it solves, in a few short paragraphs.
- Covers the current state: the main features that work today, how to install and use it, and any important limitations.
- Written for a human or agent arriving with no context. Stays short and links to `ARCHITECTURE.md` and the other files for detail.
- There is exactly one README, in the root, for humans and agents alike. Do not create a second one in `docs/` or elsewhere; agent-specific information belongs in `AGENTS.md` and `ARCHITECTURE.md`. (`google-apps-script/README.md` is the backend deployment guide, not a second project README.)
- The difference from `docs/rough_plan.md`: the README says what exists; the rough plan says what is planned and how to get there.

### `docs/rough_plan.md`

- States the desired end goal in a few sentences.
- Breaks the route to that goal into **phases**, each with a one-paragraph description and a rough definition of done.
- Stays high level. No implementation detail.

### `docs/plan.md`

- Covers one phase from `docs/rough_plan.md` at a time.
- Splits the phase into numbered **parts**. Each part should be small enough that a subagent can build it in one go without mistakes, but large enough that the phase is not drowned in tiny steps. A good rule of thumb: one coherent change, reviewable as a single diff.
- Each part must be detailed enough to implement from directly, and includes:
  - **Complexity**: `standard` or `high`. A `high` part uses the main agent's model tier (section 1).
  - **Goal**: what this part achieves.
  - **Changes**: files and modules to create or modify, and the interfaces (function signatures, types) to add or change.
  - **Tests**: what must be tested, including edge cases.
  - **Acceptance criteria**: how the reviewer decides it is done.
  - **Existing tests affected**: normally "none". Anything else needs user approval (section 3).
  - **Status**: `todo`, `in progress`, `done`.

### `docs/completed_plan.md`

- When every part of the phase in `docs/plan.md` is done and merged, condense the phase into a short summary and append it here: what was built, key decisions and why, and anything deferred.
- Then clear `docs/plan.md` ready for the next phase.
- Never rewrite earlier entries.

### `ARCHITECTURE.md`

- A quick-orientation map for agents and humans: the main modules, what each is responsible for, its public interface, how modules depend on each other, and where data flows.
- Describes the code **as it is**, not as it is planned to be.
- Kept short enough to read in a couple of minutes. Link to files rather than duplicating code.
- Updated as part of every approved part that changes structure or interfaces.

### `docs/decisions.md`

- Two sections: **Open** (not yet decided) and **Closed** (decided).
- Each entry has: an ID (`D-001`), the question, the context, the options considered with their trade-offs, and, once closed, the choice, the reason, who decided and the date.
- **If the best option is not obvious, ask the user.** Record it as open, set out the options and a recommendation, and do not build anything that depends on it until the user has decided.
- Obvious decisions may be made by the overseer, but still record any that shape the design (interfaces, data formats, dependencies, structure) so the reasoning is not lost.
- A closed decision is only reopened deliberately: add a new entry that supersedes the old one and links to it, rather than rewriting history.

### `docs/bugs.md`

- Two sections: **Open** and **Fixed**.
- Each entry has: an ID (`B-001`), a description, steps to reproduce, severity (`low`, `medium`, `high`, `critical`), where it lives in the code, and its status.
- When a bug is fixed, move it to **Fixed** with the name of the regression test that covers it (section 3).
- Bugs found outside the current part's scope are recorded here, not fixed on the spot. The overseer decides whether to schedule them into `docs/plan.md`; `high` or `critical` bugs are raised with the user straight away.

### `docs/edge_cases.md`

- Grouped by module or feature.
- Each entry has: an ID (`E-001`), the situation, the expected behaviour, and its status: `handled` (with the test that covers it), `not handled`, or `needs decision` (with a link to the open entry in `docs/decisions.md`).
- Planning a part in `docs/plan.md` should start by checking this file for the area being changed, and the part's tests should cover the relevant entries.

### `docs/TEMPLATES.md`

- Holds the exact structure of each planning file and of `ARCHITECTURE.md` and the README.
- Read it before creating or updating one of them; do not invent a different shape.
- Kept brief. It is a reference, not a second copy of the instructions in this file.

## 6. Phase lifecycle

1. **Plan the phase.** Run the full test suite once as a phase baseline, recording any pre-existing failures in `docs/bugs.md`, then break the next phase of `docs/rough_plan.md` into parts in `docs/plan.md`, flagging any especially complex part as `high` for model routing.
2. **Build it**: run the implement/review loop (section 4) for each part, in order.
3. **Retire it**: condense the phase into `docs/completed_plan.md`, clear `docs/plan.md`, and update `README.md` if what the project does has changed.
4. **Re-check the grand plan**: before planning the next phase, compare `docs/rough_plan.md` against the actual codebase and `ARCHITECTURE.md`. Update it where it has drifted (completed phases, changed assumptions, new knowledge). Tell the user about any change to direction or scope; minor wording or status updates need no approval. At the same time, review `docs/decisions.md`, `docs/bugs.md` and `docs/edge_cases.md`: close out anything resolved, and decide with the user whether open bugs or decisions belong in the next phase.
5. Go back to step 1.

If any of these files do not exist yet, create them. In a new repository, ask the user for the end goal before writing `docs/rough_plan.md`.

## 7. Git workflow

- Never commit directly to the default branch. Work on a branch per phase (or per part, for larger parts).
- Commit after each approved part, with a message that names the phase and part, e.g. `Phase 2, part 3: add retry logic to fetch client`. Add `[skip ci]` where section 3 says to.
- Open a PR when a phase (or a self-contained group of parts) is complete. The PR description summarises the parts, links to the plan, and says where the tests were run.
- **Never merge a PR without the user's explicit permission.** Merging is the user's decision, not the agent's. When a PR is ready, report that it is ready and ask; merge only that PR, only after a clear yes, and only once. Nothing else counts as permission: not a reviewer's APPROVED, not a passing test run, not the user having asked for the PR to be opened, and not permission given for an earlier PR. If the user's answer is unclear, ask again rather than assuming.
- A PR is ready to ask about only when the full test suite, formatting and type checks pass locally and every part has been approved by a reviewer. Those checks are what makes a PR ready, not permission to merge it. Do not wait for, or trigger, CI unless the user has asked for it.
- Never force-push to the default branch or rewrite shared history.

### Secrets

- Never commit API keys, tokens, passwords, `.env` files, private keys or other credentials, even temporarily or in tests.
- Use environment variables or the project's config mechanism for secrets, with a committed example file (such as `.env.example`) containing placeholder values only.
- Make sure `.gitignore` covers local secret and config files.
- If a secret is ever committed, stop and tell the user straight away. Removing it in a later commit is not enough, because it stays in the history and must be revoked.

## 8. When to stop and ask the user

- The implement/review loop has failed three times on a part.
- The best option for a decision is not obvious (record it as open in `docs/decisions.md` first).
- A `high` or `critical` bug has been found.
- An existing test would need to change.
- The work would change the direction or scope of `docs/rough_plan.md`.
- A decision involves a new external dependency, a breaking interface change, data loss, or anything hard to reverse.
- Requirements are ambiguous in a way that the plan files and codebase cannot resolve.
- A PR is ready to merge: ask for permission to merge it, and wait (section 7).

## 9. Communication

- Use British English in all code comments, documentation and messages. Do not use em dashes.
- Report outcomes honestly: if tests fail or a step was skipped, say so.

### Reporting back to the user

Every report to the user, at the end of a part, a phase or a session, uses this shape:

- **Done**: what was completed, briefly, with links to PRs or commits.
- **Not done, and why**: anything planned that was not finished, skipped or only partly done, with the reason (blocked, failed review three times, waiting on a decision, out of scope, and so on).
- **Needs your input**: open decisions, behaviour changes needing approval, and new `high` or `critical` bugs. Leave this out if there is nothing.

Keep it short. The detail lives in the planning files; the report should point to them rather than repeat them.

## 10. Project specifics

- **What it is**: A browser app for the UMHC treasurer: dashboard, transactions, tags, analysis and Excel import for the club's accounts. The frontend is static, the API is Google Apps Script and the database is a Google Sheet. The full description lives in `README.md`.
- **Language and framework**: Vanilla JavaScript (ES modules), no framework and no build step; plain CSS. Backend: Google Apps Script (V8). No TypeScript. Tests: Node's built-in test runner with happy-dom, development only.
- **Target platforms**: Web. Current Chrome, Edge, Firefox and Safari on desktop, and Chrome on Android and Safari on iOS (about Safari 14.1 and later). Tests run under Node 22.6 or later on macOS (Apple Silicon), Windows 11 and Linux; interface checks are manual in a browser. No GPU or hardware-specific tests (D-008).
- **Install dependencies**: `npm install` (development only: `@happy-dom/global-registrator` and `prettier`; the app has no runtime dependencies). CI uses `npm ci`. `user-scripts/install.sh` or `install.bat` does the same.
- **Run tests**: `npm test` (the full suite, no browser or backend; it prints only the summary, so no extra quiet flag is needed). `npm run test:watch` re-runs on change. `npm run check` runs the tests and the format check together, as CI does. `user-scripts/test.sh` or `test.bat` runs the tests too.
- **Run slow or hardware-specific tests**: None. The suite takes about a second.
- **Lint and format**: `npm run format:check` to check, `npm run format` to write (Prettier 3, pinned as a development dependency and run from the local binary). There is no linter. `user-scripts/format.sh` or `format.bat` writes the formatting.
- **Type check**: None. Plain JavaScript with JSDoc comments only.
- **Build or run**: There is no build step. Serve the repository root over HTTP, for example `python3 -m http.server`, then open `http://localhost:8000`. `user-scripts/serve.sh` or `serve.bat` does this. `npm start` only prints a message. `file://` will not work because of ES modules, and a plain HTTP address on the local network will not work because `crypto.subtle` needs a secure context (HTTPS or localhost).
- **User scripts**: `user-scripts/install.sh` and `install.bat` run `npm install`; `serve.sh` and `serve.bat` serve the root at `http://localhost:8000`; `test.sh` and `test.bat` run `npm test`; `format.sh` and `format.bat` run `npm run format`. Keep both platforms in step when a command changes.
- **Anything unusual**: Google Apps Script changes need the changed `.gs` files pasted into the editor and the web app redeployed; the app needs a script URL and passkey to log in, but the tests do not. Requests are JSONP and signed with HMAC-SHA256. Tests and their dependencies are development only: nothing in `src/` imports `tests/` or `node_modules/`. The `npm test` script needs Node 22.6 or later: Node 20 does not expand the quoted glob, and Node 22.0 to 22.5 fail three debounce tests in the mock timers. With `node --test tests/`, the suite itself also passes on Node 20. CI is `.github/workflows/ci.yml` (D-024): the `Verify` job runs `npm ci`, `npm test` and `npm run format:check` on Ubuntu with the Node version from `.nvmrc` for every pull request and every push to `main`; the `sync` job then force-pushes `main` to `UMHC/umhc-treasury` only if `Verify` passed, and only for a push to `main` from `LucasHolik/umhc-treasurer`. Branch protection on `main` requires the `Verify` check. Never use `[skip ci]`, because it would skip both the checks and the mirror. `src/lib/` is vendored and not formatted; generated `.archify/` output is not formatted either (D-005).

### 10.1 Layering and code rules

Dependencies point one way: `core` <- `services` <- `features`, and
`shared` <- `features`.

- `src/core/` and `*.logic.js` files are pure: no store, no API, no DOM, no storage. Take inputs, return outputs.
- `src/services/` and `src/core/` never import from `src/features/`.
- Components are thin. They render state and turn user actions into a single call on a service or logic module. Batching, retries, error classification and data shaping do not belong in components.
- Modules talk through the store or explicit callbacks. Do not add new global `document` events.
- Backend: `Code.gs` routes only, `Service_Sheet.gs` is the only file that touches `SpreadsheetApp`, and `Service_Lock.gs` is the only file that touches `LockService`.

Apply SOLID where it pays:

- **Single responsibility:** one module per concept (tagging, splitting, reconciliation, Excel import), not one per function. Never split a deep module into shallow pieces just to satisfy the rule.
- **Open/closed:** new features arrive as new files. Prefer extending through data (status tables, column maps, config objects) over growing `if`/`switch` chains.
- **Liskov substitution:** anything that stands in for a real dependency, including test fakes, must honour the same contract: same return shapes, same error codes (`TIMEOUT`, `NETWORK`, `BUSY`), same edge-case behaviour.
- **Interface segregation:** export only what callers need. Pure helpers may be exported for tests; say so in a comment next to the export.
- **Dependency inversion (the one that matters most):** logic depends on what it is given, not on fixed instances. Pass the store, API, clock or storage in (constructor or argument), with the real one as the default, so tests can substitute fakes.

### 10.2 Known debt

The code does not fully follow these rules yet. Do not rewrite everything at
once: when you change one of these areas, move it towards the rules, with
tests in place first.

- `src/features/transactions/transactions.component.js` holds business logic (building update payloads, batching saves, classifying errors). Similar batching is repeated in the bulk tagging and upload code.
- `src/features/analysis/analysis.logic.js` imports the store and calls `setState("error", ...)`, so it is not pure.
- `src/services/transaction.service.js` imports `sortData` from `src/features/transactions/transactions.logic.js` (wrong direction).
- Components coordinate reloads through the global `dataUploaded` event.
- Most components import the store and `ApiService` directly instead of receiving them.
- Backend: `Code.gs` holds `getAppData`, the action allow-lists and the sheet sanitisation helpers, so it does more than route.
- Backend: `Service_Tags.gs` and `Service_Split.gs` call `SpreadsheetApp` directly instead of going through `Service_Sheet.gs`.

### 10.3 Test layout and style

- `tests/` mirrors `src/`: `src/core/utils.js` is tested in `tests/core/utils.test.js`.
- `tests/setup.js` is preloaded for every file and provides a browser-like global environment (happy-dom), so browser modules import cleanly.
- Shared helpers live in `tests/helpers/`.
- Use `node:test` and `node:assert/strict`. One test file per module. Name each test after the behaviour it checks.
- Test through the public interface. If a test needs a private detail, the interface is probably too shallow.
- Keep tests independent. Restore anything shared that a test changes (store keys, globals, storage); use a test-only store key.
- When code is expected to log, mock it with `t.mock.method(console, ...)` and assert the call, so a passing run prints nothing.
- Give `assert.throws` the expected error (a regex or class), so an unrelated error cannot make the test pass.
- Never wait on real time. Use `t.mock.timers` for timeouts and debounces, and pass dates in rather than relying on today's date where possible.
- At boundaries (API transport, storage, clock, spreadsheet), prefer small in-memory fakes that honour the real contract over call-by-call mocks.

### 10.4 What else needs tests

- **Every new logic or service module** comes with tests.
- **Before refactoring code without tests,** add characterisation tests that pin down its current behaviour, then refactor.
- **Money and data integrity get the edge cases:** comma strings, blanks, negatives, manual rows, splits, renames, partial failures and timeouts.

### 10.5 Coverage and remaining work

- Frontend: `tests/` mirrors `src/` and covers the logic modules.
- Backend: `tests/backend/` loads the `.gs` files into a Node `vm` with
  in-memory fakes. It covers the router and roles, auth, sanitisation,
  locking, tag batches, splits and the opening balance.
- Still planned: `api.service.js` and `auth.service.js` against fakes,
  client/server signing contract tests, and a few Playwright journeys.
