// src/core/committee-year.js
//
// Committee-year parsing, sorting and formatting helpers. Pure module:
// no DOM, no store, no API.
//
// Club committee years run across consecutive calendar years (N/N+1),
// normally written as YY/YY (for example "25/26" or "26/27").

export const NO_COMMITTEE_YEAR = "__no_year__";

const DIGIT_CHAIN_REGEX = /\d+(?:[/-]\d+)+/g;
const CANONICAL_YEAR_REGEX = /^(\d{2})\/(\d{2})$/;

// Two-digit start years >= 70 map to 1970..1999 and 00..69 map to 2000..2069,
// so "26/27" sorts newer than "25/26", "00/01" and "99/00".
const CENTURY_PIVOT = 70;

function parseConsecutivePair(first, second) {
  const len1 = first.length;
  const len2 = second.length;

  const validShape =
    (len1 === 2 && len2 === 2) ||
    (len1 === 4 && len2 === 2) ||
    (len1 === 4 && len2 === 4);
  if (!validShape) return null;

  const start = Number(first);
  const end = Number(second);

  if (len1 === 4 && len2 === 4) {
    if (end !== start + 1) return null;
  } else if (end !== (start + 1) % 100) {
    return null;
  }

  const startShort = String(start % 100).padStart(2, "0");
  const endShort = String((start + 1) % 100).padStart(2, "0");
  return `${startShort}/${endShort}`;
}

function toSortableStartYear(value) {
  if (typeof value !== "string") return null;
  const match = CANONICAL_YEAR_REGEX.exec(value);
  if (!match) return null;

  const start = Number(match[1]);
  const end = Number(match[2]);
  if (end !== (start + 1) % 100) return null;

  return start >= CENTURY_PIVOT ? 1900 + start : 2000 + start;
}

/**
 * Extracts a consecutive committee-year pair (N/N+1) from a tag name and
 * normalises it to "YY/YY".
 *
 * Supports YY/YY, YYYY/YY, YYYY/YYYY, YY-YY, YYYY-YY and YYYY-YYYY, handles
 * century wrap (99/00), rejects non-consecutive pairs, 3-part dates and longer
 * digit runs, and picks the last valid match if more than one appears.
 *
 * @param {*} name - Tag name to inspect.
 * @returns {string|null} Normalised "YY/YY" string, or null if none is found.
 */
export function extractCommitteeYear(name) {
  if (typeof name !== "string" || name.trim() === "") return null;

  let lastMatch = null;
  DIGIT_CHAIN_REGEX.lastIndex = 0;

  let match;
  while ((match = DIGIT_CHAIN_REGEX.exec(name)) !== null) {
    const parts = match[0].split(/[/-]/);
    if (parts.length !== 2) continue;
    const parsed = parseConsecutivePair(parts[0], parts[1]);
    if (parsed !== null) {
      lastMatch = parsed;
    }
  }

  return lastMatch;
}

/**
 * Deterministic comparator sorting committee years newest-first, with
 * NO_COMMITTEE_YEAR always sorted last.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareCommitteeYears(a, b) {
  if (a === b) return 0;
  if (a === NO_COMMITTEE_YEAR) return 1;
  if (b === NO_COMMITTEE_YEAR) return -1;

  const yearA = toSortableStartYear(a);
  const yearB = toSortableStartYear(b);

  if (yearA !== null && yearB !== null) {
    return yearB - yearA;
  }
  if (yearA !== null) return -1;
  if (yearB !== null) return 1;

  return String(a).localeCompare(String(b));
}

/**
 * Returns the newest valid "YY/YY" committee year from an iterable of year
 * values (ignoring NO_COMMITTEE_YEAR and invalid entries), or null if none
 * exist.
 *
 * @param {Iterable<*>} years
 * @returns {string|null}
 */
export function getLatestCommitteeYear(years) {
  if (
    !years ||
    typeof years === "string" ||
    typeof years[Symbol.iterator] !== "function"
  ) {
    return null;
  }

  let latest = null;
  let latestStart = -Infinity;

  for (const year of years) {
    if (year === NO_COMMITTEE_YEAR) continue;
    const start = toSortableStartYear(year);
    if (start !== null && start > latestStart) {
      latestStart = start;
      latest = year;
    }
  }

  return latest;
}

/**
 * Formats a committee-year value for display.
 *
 * @param {*} year
 * @returns {string}
 */
export function formatCommitteeYearLabel(year) {
  if (year === NO_COMMITTEE_YEAR || !year) return "No year";
  return String(year);
}
