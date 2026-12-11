# Plan

Detailed plan for the current phase only. The grand plan is in
[`rough_plan.md`](rough_plan.md).

## Phase 9: Fix the `ws` advisory (B-015)

**Baseline (2026-12-11, macOS local, Node 26.12.1).** `main` is at `fe2f400`;
506 tests pass and `npm run format:check` is clean. `npm audit` reports one
high severity advisory in `ws` 8.22.0, a development-only transitive dependency
of happy-dom, recorded as B-015.

### Part 1: Raise `ws` to the patched version

**Complexity.** standard.

**Goal.** Clear B-015 by moving the development-only transitive `ws` from
8.22.0 to 8.23.2, without changing happy-dom or adding an override.

**Changes.**

- `package-lock.json` only. Run `npm update ws`, which resolves within
  happy-dom's existing `ws: ^8.21.0` range. `package.json` must not change:
  `ws` is not a direct dependency and the happy-dom version stays 21.0.4.

**Tests.** No new test: this is a dependency bump, not application behaviour.
The checks are `npm audit` (zero vulnerabilities), `npm ls ws` (8.23.2), the
full suite (506 tests) and `npm run format:check`.

**Acceptance criteria.** The lockfile diff changes only the `ws` entry
(version, resolved URL and integrity hash); nothing else in the lockfile
changes; `package.json` is untouched; `npm audit` reports no vulnerabilities;
`npm ls ws` shows 8.23.2; `npm test` passes 506 tests; `npm run format:check`
is clean.

**Existing tests affected.** None.

**Status.** done. Approved by the reviewer on 2026-12-11. `ws` resolves to
8.23.2, `npm audit` reports zero vulnerabilities, 506 tests pass and
`format:check` is clean (macOS, local, Node 26.12.1).

### Phase-level steps (overseer)

- Mark B-015 fixed in `docs/bugs.md`, naming `npm audit` as the check.
- Retire the phase, commit, push, open the pull request, and ask before
  merging.
