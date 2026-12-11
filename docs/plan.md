# Plan

Detailed plan for the current phase only. The grand plan is in
[`rough_plan.md`](rough_plan.md).

## Phase 8: CI testing and gated deployment

**Baseline (2026-12-11, macOS local, Node 26.12.1).** `npm test` passes 506
tests and `npm run format:check` is clean, both on `main` before the phase
started. The user approved the CI design on 2026-12-11 (D-024, D-025).

The goal is that the mirror to `UMHC/umhc-treasury` can only run after the test
suite and the formatting check pass on the exact commit, and that pull requests
get the same checks before they can merge. The site is public, so standard
GitHub-hosted runners cost nothing.

### Part 1: Pin the local toolchain

**Complexity.** standard.

**Goal.** CI runs exactly the commands and tool versions that run locally, with
no per-run download of an unpinned formatter and one documented Node version.

**Changes.**

- `package.json`:
  - Add `prettier` `^3.10.2` to `devDependencies` (development only, never
    shipped).
  - `format`: `prettier --write .` and `format:check`: `prettier --check .`,
    using the local binary instead of `npx -y prettier@3`.
  - Add `check`: `npm test && npm run format:check`, so local and CI run the
    same sequence.
  - Add `engines`: `{ "node": ">=22.6" }`, matching D-008.
- `package-lock.json`: update through npm so the lockfile pins Prettier.
- `.nvmrc`: `22`.
- `user-scripts/`: no change needed; the scripts call the same npm scripts.

**Tests.** No new unit test: this part changes tooling, not application
behaviour. The checks are the commands themselves.

**Acceptance criteria.** `npm ci` succeeds from a clean `node_modules`;
`npm test` still passes 506 tests; `npm run format:check` passes using the local
binary; `npm run check` runs both; `npm ls prettier` shows 3.10.x; the lockfile
contains Prettier; `engines` and `.nvmrc` agree with D-008; no dependency other
than Prettier was added, and nothing under `src/` changed.

**Existing tests affected.** None.

**Status.** done. Approved by the reviewer on 2026-12-11 after the lockfile
root `engines` entry was regenerated; a clean `npm ci`, 506 tests,
`format:check` and `npm run check` pass locally.

### Part 2: Add the CI workflow and gate the mirror

**Complexity.** standard.

**Goal.** Pull requests and pushes to `main` run the checks, and the org mirror
cannot run unless they pass.

**Changes.**

- Add `.github/workflows/ci.yml`:
  - Triggers: `pull_request` and `push` to `main`.
  - Workflow-level `permissions: contents: read`.
  - Concurrency group per workflow and ref, `cancel-in-progress` only for pull
    requests, so a suppressed run is cancelled but a deployment never is.
  - Job `verify` on `ubuntu-latest`: `actions/checkout@v4`,
    `actions/setup-node@v4` using `node-version-file: .nvmrc` with npm cache,
    then `npm ci`, `npm test`, `npm run format:check`. `timeout-minutes: 10`.
  - Job `sync` on `ubuntu-latest`, `needs: verify`, and `if:` limited to
    `github.event_name == 'push'` and
    `github.repository == 'LucasHolik/umhc-treasurer'`. It keeps the existing
    force-push to `UMHC/umhc-treasury` with `secrets.DESTINATION_TOKEN`,
    `fetch-depth: 0` and `persist-credentials: false`.
- Delete `.github/workflows/sync.yml`; its job moves into `ci.yml`.
- No secret is exposed to `verify`, and no `pull_request_target` trigger is
  used.

**Tests.** CI YAML cannot be unit tested without adding a YAML parser
dependency, so the checks are: the file parses as YAML; a structural check that
`sync` has `needs: verify`, that `verify` has no secret references, and that
the triggers and permissions are as above; and the real test, which is the
workflow run on the pull request after it is pushed, plus a failing run on a
branch proving `sync` does not run. The reviewer checks the structure; the
overseer checks the GitHub run and records the result.

**Acceptance criteria.** YAML parses; triggers, permissions and concurrency are
as above; `sync` cannot run without `verify` and cannot run on a pull request or
a fork; `.github/workflows/sync.yml` is gone; the force-push behaviour and
`DESTINATION_TOKEN` usage are unchanged; no secret is referenced in `verify`.

**Existing tests affected.** None.

**Status.** done. Approved by the reviewer on 2026-12-11: YAML parses, the
structure and security conditions hold, and Prettier, the suite and the
deployment behaviour are unchanged. The reviewer also flagged that
`ARCHITECTURE.md` still described the old workflow; that is corrected in this
part's documentation update. After the first green run, GitHub annotated that
`actions/checkout@v4` and `actions/setup-node@v4` target the deprecated Node 20
runtime, so both were moved to their current v7 majors and re-reviewed; the v7
definitions still provide every input used.

### Phase-level steps (overseer, after both parts are approved)

- Done: `AGENTS.md` section 3 and section 10 describe the workflow, the
  `Verify` job, the mirror gate and the end of `[skip ci]`.
- Done: `ARCHITECTURE.md` (tests and deployment) and `README.md` (development
  commands) are updated. `user-scripts/` needed no change because the npm
  scripts it calls are unchanged.
- Done: branch protection on `main` requires the `Verify` check, with `strict`
  false and administrators able to bypass; the exact settings are recorded in
  D-024.
- Done: pull request #25 is open. Its `Verify` check passed in 14 seconds and
  the `sync` job was skipped for the pull request, as designed. Awaiting the
  user's permission to merge.
