# Plan

Detailed plan for the current phase only. The grand plan is in
[`rough_plan.md`](rough_plan.md).

## Phase 10: Trip/Event tag sort stability

### Part 1: Sort trip tags by their committed status and type

**Complexity:** standard

**Goal.** Sorting the Trip/Event table by Status or Type must use the value
the tag has on the server, not a pending value from the edit queue. Cycling a
status or assigning a Type then updates the cell without moving the row. Once
the change is saved and the store reloads, the new value becomes the sort
value.

**Changes.** In `src/features/tags/tags.list.js`, give the Status and Type
columns sort values taken from the committed `tagsData` maps
(`TripStatusMap` and `TripTypeMap`) rather than from the virtual maps that
include the pending queue. Keep rendering the cells from the virtual maps, so
the user still sees the pending change immediately. A small pure helper in
`tags.logic.js` is acceptable if it makes the sort keys easier to test.
No changes are expected outside the tags feature.

**Tests.** Add a test that sorts the Trip/Event table by Status, changes one
tag's status through the status control, and asserts that the row order does
not change while the cell shows the pending status. Cover the Type column the
same way: sorting by Type and assigning a pending Type leaves the row in
place. Also show that once the saved tags data changes, the sort reflects the
new committed value. The test must fail without the fix.

**Acceptance criteria.** A pending status or Type change never changes the
order of the Trip/Event table under a Status or Type sort; the pending value
is still displayed; saved data and its sort order still follow the store; the
full suite and format check pass; no existing test is modified.

**Existing tests affected.** None.

**Status.** done
