// tests/core/committee-year.test.js

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NO_COMMITTEE_YEAR,
  extractCommitteeYear,
  compareCommitteeYears,
  getLatestCommitteeYear,
  formatCommitteeYearLabel,
} from "../../src/core/committee-year.js";

test("extractCommitteeYear parses supported consecutive year formats", () => {
  assert.equal(extractCommitteeYear("26/27"), "26/27");
  assert.equal(extractCommitteeYear("social 25/26"), "25/26");
  assert.equal(extractCommitteeYear("Trips 2025/26"), "25/26");
  assert.equal(extractCommitteeYear("Socials 2025/2026"), "25/26");
  assert.equal(extractCommitteeYear("social 25-26"), "25/26");
  assert.equal(extractCommitteeYear("Trips 2025-26"), "25/26");
  assert.equal(extractCommitteeYear("Socials 2025-2026"), "25/26");
  assert.equal(extractCommitteeYear("Weekend (24/25) Autumn"), "24/25");
  assert.equal(extractCommitteeYear("2000/01"), "00/01");
  assert.equal(extractCommitteeYear("2009-2010"), "09/10");
});

test("extractCommitteeYear handles century wrap 99/00", () => {
  assert.equal(extractCommitteeYear("Trips 99/00"), "99/00");
  assert.equal(extractCommitteeYear("Trips 99-00"), "99/00");
  assert.equal(extractCommitteeYear("Trips 1999/00"), "99/00");
  assert.equal(extractCommitteeYear("Trips 1999/2000"), "99/00");
  assert.equal(extractCommitteeYear("Trips 1999-2000"), "99/00");
});

test("extractCommitteeYear picks the last valid match", () => {
  assert.equal(extractCommitteeYear("Trips 24/25 moved to 25/26"), "25/26");
  assert.equal(extractCommitteeYear("2023-2024 / 2025/26"), "25/26");
  assert.equal(extractCommitteeYear("Trips 25/26 (old 25/27)"), "25/26");
  assert.equal(extractCommitteeYear("Trips 25/26 on 11/12/2025"), "25/26");
});

test("extractCommitteeYear rejects non-consecutive pairs, dates, long runs and bad input", () => {
  // Non-consecutive or wrong-order pairs
  assert.equal(extractCommitteeYear("Trips 25/27"), null);
  assert.equal(extractCommitteeYear("Trips 25/25"), null);
  assert.equal(extractCommitteeYear("Trips 26/25"), null);
  assert.equal(extractCommitteeYear("Trips 10/20"), null);
  assert.equal(extractCommitteeYear("Trips 1999/1900"), null);
  assert.equal(extractCommitteeYear("Trips 25/2026"), null);

  // 3-part dates
  assert.equal(extractCommitteeYear("Walk 11/12/2025"), null);
  assert.equal(extractCommitteeYear("Walk 2025-11-12"), null);
  assert.equal(extractCommitteeYear("Walk 2025/11/12"), null);
  assert.equal(extractCommitteeYear("Walk 11-12-2025"), null);

  // Longer digit runs
  assert.equal(extractCommitteeYear("Ref 125/260"), null);
  assert.equal(extractCommitteeYear("Ref 125/26"), null);
  assert.equal(extractCommitteeYear("Ref 25/260"), null);
  assert.equal(extractCommitteeYear("Ref 2025/260"), null);

  // Plain text, blanks and non-strings
  assert.equal(extractCommitteeYear("Glenridding Oct 2025"), null);
  assert.equal(extractCommitteeYear(""), null);
  assert.equal(extractCommitteeYear("   "), null);
  assert.equal(extractCommitteeYear(null), null);
  assert.equal(extractCommitteeYear(undefined), null);
  assert.equal(extractCommitteeYear(2526), null);
  assert.equal(extractCommitteeYear({}), null);
});

test("compareCommitteeYears sorts newest-first with NO_COMMITTEE_YEAR last", () => {
  const input = [
    NO_COMMITTEE_YEAR,
    "99/00",
    "24/25",
    "00/01",
    "26/27",
    "25/26",
  ];
  assert.deepEqual([...input].sort(compareCommitteeYears), [
    "26/27",
    "25/26",
    "24/25",
    "00/01",
    "99/00",
    NO_COMMITTEE_YEAR,
  ]);
  assert.equal(compareCommitteeYears("25/26", "25/26"), 0);
  assert.equal(compareCommitteeYears(NO_COMMITTEE_YEAR, NO_COMMITTEE_YEAR), 0);
  assert.ok(compareCommitteeYears("99/00", NO_COMMITTEE_YEAR) < 0);
  assert.ok(compareCommitteeYears(NO_COMMITTEE_YEAR, "26/27") > 0);
});

test("getLatestCommitteeYear finds newest valid YY/YY year and ignores invalid entries", () => {
  assert.equal(
    getLatestCommitteeYear(["24/25", "26/27", "25/26", NO_COMMITTEE_YEAR]),
    "26/27",
  );
  assert.equal(getLatestCommitteeYear(new Set(["99/00", "00/01"])), "00/01");
  assert.equal(getLatestCommitteeYear(["99/00", "25/26"]), "25/26");
  assert.equal(
    getLatestCommitteeYear([NO_COMMITTEE_YEAR, "25/27", "bad", null, 42]),
    null,
  );
  assert.equal(getLatestCommitteeYear([]), null);
  assert.equal(getLatestCommitteeYear(null), null);
  assert.equal(getLatestCommitteeYear("25/26"), null);
});

test("formatCommitteeYearLabel formats NO_COMMITTEE_YEAR and year strings", () => {
  assert.equal(formatCommitteeYearLabel(NO_COMMITTEE_YEAR), "No year");
  assert.equal(formatCommitteeYearLabel("25/26"), "25/26");
  assert.equal(formatCommitteeYearLabel("99/00"), "99/00");
  assert.equal(formatCommitteeYearLabel(null), "No year");
});
