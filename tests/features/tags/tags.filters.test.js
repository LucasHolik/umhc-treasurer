// tests/features/tags/tags.filters.test.js
//
// Tests for TagsFilters: status and committee-year checkbox groups, Shift+click
// range selection (D-023) and anchor survival across re-renders (E-092),
// Current year toggle, Reset filters, the explanation modal, mobile disclosure
// layout and clean teardown in destroy().

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import TagsFilters, {
  buildTagFilterSummaryItems,
} from "../../../src/features/tags/tags.filters.js";
import {
  TRIP_STATUSES,
  getTripStatusStyle,
} from "../../../src/core/trip-status.js";
import { NO_COMMITTEE_YEAR } from "../../../src/core/committee-year.js";

const originalMatchMedia = window.matchMedia;
const activeInstances = [];

const setViewportMobile = (isMobile) => {
  window.matchMedia = (query) => ({
    matches: isMobile,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() {
      return false;
    },
  });
};

const mountFilters = (state = {}, callbacks = {}) => {
  const isMobile = Boolean(state.isMobile);
  setViewportMobile(isMobile);

  const calls = {
    status: [],
    years: [],
    currentYear: 0,
    reset: 0,
  };

  const root = document.createElement("div");
  document.body.appendChild(root);

  const instance = new TagsFilters(root, {
    onStatusChange: (statuses) => {
      calls.status.push(statuses);
      if (callbacks.onStatusChange) callbacks.onStatusChange(statuses);
    },
    onYearsChange: (years) => {
      calls.years.push(years);
      if (callbacks.onYearsChange) callbacks.onYearsChange(years);
    },
    onCurrentYearToggle: () => {
      calls.currentYear += 1;
      if (callbacks.onCurrentYearToggle) callbacks.onCurrentYearToggle();
    },
    onReset: () => {
      calls.reset += 1;
      if (callbacks.onReset) callbacks.onReset();
    },
  });
  activeInstances.push(instance);

  instance.render({
    statuses: [...TRIP_STATUSES],
    years: null,
    availableYears: ["26/27", "25/26", "24/25", NO_COMMITTEE_YEAR],
    currentYear: "26/27",
    isFilterActive: false,
    isMobile,
    ...state,
  });

  return { root, instance, calls };
};

const groupBoxes = (root, group) =>
  Array.from(
    root.querySelectorAll(
      `[data-filter-group="${group}"] input[type="checkbox"][data-select-id]`,
    ),
  );

const groupBox = (root, group, selectId) =>
  groupBoxes(root, group).find((box) => box.dataset.selectId === selectId);

const clickCheckbox = (checkbox, modifiers = {}) => {
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    ...modifiers,
  });
  checkbox.dispatchEvent(event);
  return event;
};

const currentYearButton = (root) =>
  root.querySelector('button[data-action="current-year"]');

const resetButton = (root) =>
  root.querySelector('button[data-action="reset-filters"]');

const helpButton = (root) => root.querySelector('button[data-action="help"]');

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  activeInstances.forEach((instance) => instance.destroy());
  activeInstances.length = 0;
  window.matchMedia = originalMatchMedia;
  document.querySelectorAll(".modal-overlay").forEach((el) => el.remove());
  document.body.innerHTML = "";
});

test("renders all four status checkboxes and committee-year checkboxes with checked state", () => {
  const { root } = mountFilters({
    statuses: ["Active", "Investment"],
    years: ["26/27", NO_COMMITTEE_YEAR],
    availableYears: ["26/27", "25/26", NO_COMMITTEE_YEAR],
    currentYear: "26/27",
    isFilterActive: true,
  });

  const statusBoxes = groupBoxes(root, "status");
  assert.deepEqual(
    statusBoxes.map((box) => box.dataset.selectId),
    [...TRIP_STATUSES],
  );
  assert.deepEqual(
    statusBoxes.map((box) => box.checked),
    [true, false, true, false],
  );

  // Each status renders its shared icon from src/core/trip-status.js.
  TRIP_STATUSES.forEach((status) => {
    const pill = groupBox(root, "status", status).closest(".tags-filter-pill");
    assert.ok(pill);
    const icon = pill.querySelector(".tags-filter-status-icon");
    assert.equal(icon.textContent, getTripStatusStyle(status).icon);
  });

  const yearBoxes = groupBoxes(root, "year");
  assert.deepEqual(
    yearBoxes.map((box) => box.dataset.selectId),
    ["26/27", "25/26", NO_COMMITTEE_YEAR],
  );
  assert.deepEqual(
    yearBoxes.map((box) => box.checked),
    [true, false, true],
  );

  const yearLabels = yearBoxes.map(
    (box) =>
      box.closest(".tags-filter-pill").querySelector(".tags-filter-pill__label")
        .textContent,
  );
  assert.deepEqual(yearLabels, ["26/27", "25/26", "No year"]);
});

test("years: null checks every available year and empty availableYears shows a muted hint", () => {
  const { root, instance } = mountFilters({
    years: null,
    availableYears: ["26/27", "25/26", NO_COMMITTEE_YEAR],
  });

  assert.deepEqual(
    groupBoxes(root, "year").map((box) => box.checked),
    [true, true, true],
  );

  instance.render({
    statuses: [...TRIP_STATUSES],
    years: null,
    availableYears: [],
    currentYear: null,
    isFilterActive: false,
    isMobile: false,
  });

  assert.equal(groupBoxes(root, "year").length, 0);
  const emptyHint = root.querySelector(".tags-filter-empty");
  assert.ok(emptyHint);
  assert.match(emptyHint.textContent, /no committee years/i);
});

test("plain click and Shift+click range selection work on the Status group", () => {
  const { root, calls } = mountFilters({
    statuses: [...TRIP_STATUSES],
  });

  // Plain click unticks Active and sets it as the anchor.
  clickCheckbox(groupBox(root, "status", "Active"));
  assert.equal(calls.status.length, 1);
  assert.deepEqual(calls.status[0], [
    "Completed",
    "Investment",
    "Completed Investment",
  ]);

  // Shift+click on Investment (currently checked -> toggles to unchecked)
  // unticks the inclusive range Active..Investment in a single callback.
  const event = clickCheckbox(groupBox(root, "status", "Investment"), {
    shiftKey: true,
  });
  assert.equal(event.defaultPrevented, false);
  assert.equal(calls.status.length, 2);
  assert.deepEqual(calls.status[1], ["Completed Investment"]);
  assert.deepEqual(
    groupBoxes(root, "status").map((box) => box.checked),
    [false, false, false, true],
  );
});

test("plain click and Shift+click range selection work on the Committee Year group", () => {
  const { root, calls } = mountFilters({
    years: [],
    availableYears: ["26/27", "25/26", "24/25", NO_COMMITTEE_YEAR],
    currentYear: "26/27",
    isFilterActive: true,
  });

  // Plain click checks 24/25 and sets it as anchor.
  clickCheckbox(groupBox(root, "year", "24/25"));
  assert.equal(calls.years.length, 1);
  assert.deepEqual(calls.years[0], ["24/25"]);

  // Reverse Shift+click to 26/27 checks 26/27, 25/26, 24/25 in DOM order.
  clickCheckbox(groupBox(root, "year", "26/27"), { shiftKey: true });
  assert.equal(calls.years.length, 2);
  assert.deepEqual(calls.years[1], ["26/27", "25/26", "24/25"]);

  // Shift+click to No year checks the final box too -> collapses to null (all years).
  clickCheckbox(groupBox(root, "year", NO_COMMITTEE_YEAR), { shiftKey: true });
  assert.equal(calls.years.length, 3);
  assert.equal(calls.years[2], null);
});

test("unticking every committee year emits an explicit empty array", () => {
  const { root, calls } = mountFilters({
    years: ["26/27"],
    availableYears: ["26/27", "25/26"],
    currentYear: "26/27",
    isFilterActive: true,
  });

  clickCheckbox(groupBox(root, "year", "26/27"));
  assert.deepEqual(calls.years, [[]]);
});

test("range anchors survive re-renders in the same layout mode (E-092)", () => {
  const state = {
    statuses: [...TRIP_STATUSES],
    years: null,
    availableYears: ["26/27", "25/26", "24/25", NO_COMMITTEE_YEAR],
    currentYear: "26/27",
    isFilterActive: false,
    isMobile: false,
  };

  let instanceRef;
  const { root, instance, calls } = mountFilters(state, {
    onStatusChange: (nextStatuses) => {
      state.statuses = nextStatuses;
      state.isFilterActive = true;
      instanceRef.render(state);
    },
    onYearsChange: (nextYears) => {
      state.years = nextYears;
      state.isFilterActive = nextYears !== null;
      instanceRef.render(state);
    },
  });
  instanceRef = instance;

  // Click Active -> triggers synchronous render() -> Shift+click Investment.
  clickCheckbox(groupBox(root, "status", "Active"));
  clickCheckbox(groupBox(root, "status", "Investment"), { shiftKey: true });
  assert.deepEqual(calls.status.at(-1), ["Completed Investment"]);

  // Click 26/27 -> triggers synchronous render() -> Shift+click 24/25.
  clickCheckbox(groupBox(root, "year", "26/27"));
  clickCheckbox(groupBox(root, "year", "24/25"), { shiftKey: true });
  assert.deepEqual(calls.years.at(-1), [NO_COMMITTEE_YEAR]);
});

test("Current year button shows label, aria-pressed, fires callback, and disables when no year exists", () => {
  const { root, instance, calls } = mountFilters({
    years: null,
    availableYears: ["26/27", "25/26"],
    currentYear: "26/27",
  });

  let btn = currentYearButton(root);
  assert.ok(btn);
  assert.equal(btn.textContent, "Current year (26/27)");
  assert.equal(btn.disabled, false);
  assert.equal(btn.getAttribute("aria-pressed"), "false");
  assert.equal(btn.classList.contains("is-active"), false);

  btn.click();
  assert.equal(calls.currentYear, 1);

  // Active when years matches [currentYear] only.
  instance.render({
    statuses: [...TRIP_STATUSES],
    years: ["26/27"],
    availableYears: ["26/27", "25/26"],
    currentYear: "26/27",
    isFilterActive: true,
    isMobile: false,
  });

  btn = currentYearButton(root);
  assert.equal(btn.getAttribute("aria-pressed"), "true");
  assert.equal(btn.classList.contains("is-active"), true);

  // Not pressed when additional years are selected alongside currentYear.
  instance.render({
    statuses: [...TRIP_STATUSES],
    years: ["26/27", NO_COMMITTEE_YEAR],
    availableYears: ["26/27", "25/26", NO_COMMITTEE_YEAR],
    currentYear: "26/27",
    isFilterActive: true,
    isMobile: false,
  });
  assert.equal(currentYearButton(root).getAttribute("aria-pressed"), "false");

  // Disabled with explanatory title when no N/N+1 year is detected.
  instance.render({
    statuses: [...TRIP_STATUSES],
    years: null,
    availableYears: [NO_COMMITTEE_YEAR],
    currentYear: null,
    isFilterActive: false,
    isMobile: false,
  });

  btn = currentYearButton(root);
  assert.equal(btn.textContent, "Current year");
  assert.equal(btn.disabled, true);
  assert.equal(btn.getAttribute("aria-pressed"), "false");
  assert.match(btn.title, /committee year/i);

  btn.click();
  assert.equal(calls.currentYear, 1);
});

test("Reset filters button is hidden by default and triggers onReset when active", () => {
  const { root, instance, calls } = mountFilters({
    isFilterActive: false,
  });

  assert.equal(resetButton(root), null);

  instance.render({
    statuses: ["Active"],
    years: ["26/27"],
    availableYears: ["26/27", "25/26"],
    currentYear: "26/27",
    isFilterActive: true,
    isMobile: false,
  });

  const btn = resetButton(root);
  assert.ok(btn);
  assert.equal(btn.disabled, false);

  // Set an anchor, click Reset, then Shift+click another box: it behaves as a
  // plain click because Reset cleared the range anchor.
  clickCheckbox(groupBox(root, "status", "Active"));
  btn.click();
  assert.equal(calls.reset, 1);

  instance.render({
    statuses: [...TRIP_STATUSES],
    years: null,
    availableYears: ["26/27", "25/26"],
    currentYear: "26/27",
    isFilterActive: false,
    isMobile: false,
  });
  clickCheckbox(groupBox(root, "status", "Investment"), { shiftKey: true });
  assert.deepEqual(calls.status.at(-1), [
    "Active",
    "Completed",
    "Completed Investment",
  ]);
});

test("clicking the help button opens the explanation modal with all key rules", async () => {
  const { root } = mountFilters();

  const btn = helpButton(root);
  assert.ok(btn);
  assert.equal(
    btn.getAttribute("aria-label"),
    "How tag filtering and committee years work",
  );

  btn.click();
  await flushAsync();

  const overlay = document.querySelector(".modal-overlay");
  assert.ok(overlay, "help modal overlay should be mounted");

  const text = overlay.textContent;
  assert.match(text, /How tag filtering works/i);
  assert.match(text, /N\/N\+1/);
  assert.match(text, /Trip Type/i);
  assert.match(text, /No year/i);
  assert.match(text, /Current year/i);
  assert.match(text, /Edit Mode/i);
  assert.match(text, /Save Changes/i);

  // Clicking help again while open does not stack a second modal.
  btn.click();
  await flushAsync();
  assert.equal(document.querySelectorAll(".modal-overlay").length, 1);

  overlay.querySelector(".modal-btn-confirm").click();
  await flushAsync();
});

test("mobile layout renders MobileDisclosureComponent with summary pills and toggles cleanly", () => {
  const { root, instance, calls } = mountFilters({
    statuses: [...TRIP_STATUSES],
    years: null,
    availableYears: ["26/27", "25/26", NO_COMMITTEE_YEAR],
    currentYear: "26/27",
    isFilterActive: false,
    isMobile: true,
  });

  const disclosure = root.querySelector(".mobile-disclosure");
  assert.ok(disclosure);
  assert.equal(disclosure.dataset.collapseMode, "mobile");
  assert.equal(disclosure.dataset.expanded, "false");

  // Default compact summary shows "All statuses & years".
  assert.match(
    root.querySelector(".mobile-summary-row").textContent,
    /All statuses & years/,
  );

  // Current year button is placed in the always-visible header actions.
  const headerCurrentYearBtn = root.querySelector(
    '.mobile-disclosure__actions button[data-action="current-year"]',
  );
  assert.ok(headerCurrentYearBtn);
  headerCurrentYearBtn.click();
  assert.equal(calls.currentYear, 1);

  // Toggling the disclosure expands and collapses it cleanly.
  const toggleBtn = root.querySelector(".mobile-disclosure__toggle");
  toggleBtn.click();
  assert.equal(disclosure.dataset.expanded, "true");
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");

  // Re-rendering with narrowed filters preserves expanded state and updates summary chips.
  instance.render({
    statuses: ["Active", "Investment"],
    years: ["26/27"],
    availableYears: ["26/27", "25/26", NO_COMMITTEE_YEAR],
    currentYear: "26/27",
    isFilterActive: true,
    isMobile: true,
  });

  assert.equal(disclosure.dataset.expanded, "true");
  const summaryTexts = Array.from(
    root.querySelectorAll(".mobile-summary-row__item"),
  ).map((el) => el.textContent);
  assert.deepEqual(summaryTexts, ["Current year: 26/27", "Active, Investment"]);
  assert.ok(resetButton(root));

  toggleBtn.click();
  assert.equal(disclosure.dataset.expanded, "false");
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");
});

test("switching between desktop and mobile rebuilds the shell without leaking range listeners", () => {
  const { root, instance, calls } = mountFilters({
    statuses: [...TRIP_STATUSES],
    isMobile: false,
  });

  // Set anchor on desktop.
  clickCheckbox(groupBox(root, "status", "Active"));
  assert.equal(calls.status.length, 1);

  // Switch to mobile: rebuilds containers and range binders cleanly.
  setViewportMobile(true);
  instance.render({
    statuses: [...TRIP_STATUSES],
    years: null,
    availableYears: ["26/27", "25/26"],
    currentYear: "26/27",
    isFilterActive: false,
    isMobile: true,
  });

  assert.ok(root.querySelector(".mobile-disclosure"));

  // Range selection still works cleanly on the new mobile container.
  clickCheckbox(groupBox(root, "status", "Active"));
  clickCheckbox(groupBox(root, "status", "Investment"), { shiftKey: true });
  assert.deepEqual(calls.status.at(-1), ["Completed Investment"]);
});

test("destroy() cleans up range binders, mobile disclosure and any open help modal", async () => {
  const { root, instance, calls } = mountFilters({
    isMobile: true,
  });

  const statusBoxA = groupBox(root, "status", "Active");
  const statusBoxB = groupBox(root, "status", "Investment");

  helpButton(root).click();
  await flushAsync();
  assert.ok(document.querySelector(".modal-overlay"));

  instance.destroy();

  // Open help modal is closed and removed, and mount element is cleared.
  assert.equal(document.querySelector(".modal-overlay"), null);
  assert.equal(root.childNodes.length, 0);

  // Firing events on previously rendered checkboxes triggers no callbacks.
  clickCheckbox(statusBoxA);
  clickCheckbox(statusBoxB, { shiftKey: true });
  assert.equal(calls.status.length, 0);

  // Calling destroy() a second time is safe.
  assert.doesNotThrow(() => instance.destroy());
});

test("buildTagFilterSummaryItems formats default, narrowed and empty selections", () => {
  assert.deepEqual(
    buildTagFilterSummaryItems({
      statuses: TRIP_STATUSES,
      years: null,
      availableYears: ["26/27", "25/26"],
      currentYear: "26/27",
    }),
    [{ label: "All statuses & years", tone: "muted" }],
  );

  assert.deepEqual(
    buildTagFilterSummaryItems({
      statuses: TRIP_STATUSES,
      years: null,
      availableYears: ["26/27", "25/26"],
      currentYear: "26/27",
      includeDefault: false,
    }),
    [],
  );

  assert.deepEqual(
    buildTagFilterSummaryItems({
      statuses: ["Active", "Completed", "Investment"],
      years: ["25/26", NO_COMMITTEE_YEAR],
      availableYears: ["26/27", "25/26", NO_COMMITTEE_YEAR],
      currentYear: "26/27",
    }),
    [{ label: "Years: 25/26, No year" }, { label: "3 of 4 statuses" }],
  );

  assert.deepEqual(
    buildTagFilterSummaryItems({
      statuses: [],
      years: [],
      availableYears: ["26/27"],
      currentYear: "26/27",
    }),
    [{ label: "No years selected" }, { label: "No statuses selected" }],
  );
});

test("Current year and Reset filters buttons include shared secondary-btn class alongside tags-filter-btn classes", () => {
  const { root, instance } = mountFilters({
    statuses: ["Active"],
    years: null,
    availableYears: ["26/27", "25/26"],
    currentYear: "26/27",
    isFilterActive: true,
    isMobile: false,
  });

  const cyBtn = currentYearButton(root);
  assert.ok(cyBtn);
  assert.equal(cyBtn.classList.contains("secondary-btn"), true);
  assert.equal(cyBtn.classList.contains("tags-filter-btn"), true);
  assert.equal(cyBtn.classList.contains("tags-filter-btn--current-year"), true);
  assert.equal(cyBtn.classList.contains("is-active"), false);

  const resetBtn = resetButton(root);
  assert.ok(resetBtn);
  assert.equal(resetBtn.classList.contains("secondary-btn"), true);
  assert.equal(resetBtn.classList.contains("tags-filter-btn"), true);
  assert.equal(resetBtn.classList.contains("tags-filter-btn--reset"), true);

  instance.render({
    statuses: [...TRIP_STATUSES],
    years: ["26/27"],
    availableYears: ["26/27", "25/26"],
    currentYear: "26/27",
    isFilterActive: true,
    isMobile: false,
  });

  const activeCyBtn = currentYearButton(root);
  assert.equal(activeCyBtn.classList.contains("secondary-btn"), true);
  assert.equal(activeCyBtn.classList.contains("tags-filter-btn"), true);
  assert.equal(
    activeCyBtn.classList.contains("tags-filter-btn--current-year"),
    true,
  );
  assert.equal(activeCyBtn.classList.contains("is-active"), true);
});

test("mobile disclosure controls carry shared button classes and preserve filter group hooks", () => {
  const { root, instance } = mountFilters({
    statuses: ["Active"],
    years: ["26/27"],
    availableYears: ["26/27", "25/26", NO_COMMITTEE_YEAR],
    currentYear: "26/27",
    isFilterActive: true,
    isMobile: true,
  });

  const disclosure = root.querySelector(".tags-filters-disclosure");
  assert.ok(disclosure);
  assert.equal(disclosure.classList.contains("mobile-disclosure"), true);
  assert.ok(disclosure.querySelector(".mobile-disclosure__header"));
  assert.ok(disclosure.querySelector(".mobile-disclosure__toggle"));
  assert.ok(
    disclosure.querySelector(
      ".mobile-disclosure__actions.tags-filters-disclosure__actions",
    ),
  );

  // Header Current year quick action carries shared secondary-btn + filter button classes.
  const headerCurrentYearBtn = disclosure.querySelector(
    '.mobile-disclosure__actions button[data-action="current-year"]',
  );
  assert.ok(headerCurrentYearBtn);
  assert.equal(headerCurrentYearBtn.classList.contains("secondary-btn"), true);
  assert.equal(
    headerCurrentYearBtn.classList.contains("tags-filter-btn"),
    true,
  );
  assert.equal(
    headerCurrentYearBtn.classList.contains("tags-filter-btn--current-year"),
    true,
  );
  assert.equal(headerCurrentYearBtn.classList.contains("is-active"), true);

  // Mobile footer Reset filters carries shared secondary-btn + filter button classes.
  const footerResetBtn = disclosure.querySelector(
    '.tags-filters-mobile-footer button[data-action="reset-filters"]',
  );
  assert.ok(footerResetBtn);
  assert.equal(footerResetBtn.classList.contains("secondary-btn"), true);
  assert.equal(footerResetBtn.classList.contains("tags-filter-btn"), true);
  assert.equal(
    footerResetBtn.classList.contains("tags-filter-btn--reset"),
    true,
  );

  // Help icon button keeps its circular icon class without inheriting secondary-btn padding.
  const footerHelpBtn = disclosure.querySelector(
    '.tags-filters-mobile-footer button[data-action="help"]',
  );
  assert.ok(footerHelpBtn);
  assert.equal(footerHelpBtn.classList.contains("tags-filter-help-btn"), true);
  assert.equal(footerHelpBtn.classList.contains("secondary-btn"), false);

  // Status and committee-year inset groups keep their hooks and checked classes on mobile.
  assert.ok(
    disclosure.querySelector(
      '.tags-filter-options[data-filter-group="status"]',
    ),
  );
  assert.ok(
    disclosure.querySelector('.tags-filter-options[data-filter-group="year"]'),
  );
  assert.equal(
    groupBox(root, "status", "Active")
      .closest(".tags-filter-pill")
      .classList.contains("tags-filter-pill--checked"),
    true,
  );
  assert.equal(
    groupBox(root, "status", "Completed")
      .closest(".tags-filter-pill")
      .classList.contains("tags-filter-pill--checked"),
    false,
  );

  // Re-rendering with all years clears is-active while keeping shared button classes.
  instance.render({
    statuses: ["Active"],
    years: null,
    availableYears: ["26/27", "25/26", NO_COMMITTEE_YEAR],
    currentYear: "26/27",
    isFilterActive: true,
    isMobile: true,
  });

  const inactiveCyBtn = disclosure.querySelector(
    '.mobile-disclosure__actions button[data-action="current-year"]',
  );
  assert.equal(inactiveCyBtn.classList.contains("secondary-btn"), true);
  assert.equal(inactiveCyBtn.classList.contains("tags-filter-btn"), true);
  assert.equal(inactiveCyBtn.classList.contains("is-active"), false);
});
