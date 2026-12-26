// tests/features/tags/tags.filtering.test.js
//
// End-to-end component tests for shared status and committee-year filtering
// across TagsComponent, TagsList and TagsSubList (Phase 12, Part 3).

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import store from "../../../src/core/state.js";
import ApiService from "../../../src/services/api.service.js";
import TagsComponent from "../../../src/features/tags/tags.component.js";
import TagsSubList from "../../../src/features/tags/tags.sublist.js";
import { TRIP_STATUSES } from "../../../src/core/trip-status.js";
import { NO_COMMITTEE_YEAR } from "../../../src/core/committee-year.js";

const originalMatchMedia = window.matchMedia;
const activeComponents = [];

const SAMPLE_TAGS = {
  "Trip/Event": [
    "Ben Nevis",
    "Snowdon",
    "Old Peak",
    "Social 26/27",
    "Gear Locker",
    "Random Walk",
  ],
  Category: ["Transport", "Accommodation", "Equipment"],
  Type: [
    "Trips 26/27",
    "Trips 25/26",
    "General Socials",
    "Planned 26/27",
    "Unused Undated",
  ],
  TripTypeMap: {
    "Ben Nevis": "Trips 26/27",
    Snowdon: "Trips 26/27",
    "Old Peak": "Trips 25/26",
    "Social 26/27": "General Socials",
    "Gear Locker": "General Socials",
  },
  TripStatusMap: {
    "Ben Nevis": "Active",
    Snowdon: "Completed",
    "Old Peak": "Completed",
    "Social 26/27": "Active",
    "Gear Locker": "Investment",
    "Random Walk": "Active",
  },
};

const SAMPLE_EXPENSES = [
  {
    ID: 1,
    Date: "2026-10-10",
    "Trip/Event": "Ben Nevis",
    Category: "Transport",
    Income: 120,
    Expense: 40,
  },
  {
    ID: 2,
    Date: "2026-10-11",
    "Trip/Event": "Ben Nevis",
    Category: "Accommodation",
    Income: 0,
    Expense: 30,
  },
  {
    ID: 3,
    Date: "2026-09-01",
    "Trip/Event": "Snowdon",
    Category: "Transport",
    Income: 200,
    Expense: 50,
  },
  {
    ID: 4,
    Date: "2025-11-15",
    "Trip/Event": "Old Peak",
    Category: "Accommodation",
    Income: 80,
    Expense: 20,
  },
  {
    ID: 5,
    Date: "2026-10-20",
    "Trip/Event": "Social 26/27",
    Category: "Transport",
    Income: 50,
    Expense: 10,
  },
  {
    ID: 6,
    Date: "2026-02-05",
    "Trip/Event": "Gear Locker",
    Category: "Equipment",
    Income: 0,
    Expense: 100,
  },
  {
    ID: 7,
    Date: "2026-03-01",
    "Trip/Event": "Random Walk",
    Category: "Transport",
    Income: 15,
    Expense: 5,
  },
];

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

const mountTags = ({
  tags = SAMPLE_TAGS,
  expenses = SAMPLE_EXPENSES,
  isMobile = false,
  canEdit = true,
} = {}) => {
  setViewportMobile(isMobile);
  store.setState("currentUser", {
    canEdit,
    role: canEdit ? "admin" : "viewer",
  });
  store.setState("tags", tags);
  store.setState("expenses", expenses);

  const root = document.createElement("div");
  document.body.appendChild(root);

  const component = new TagsComponent(root);
  activeComponents.push(component);
  return { root, component };
};

const openTab = (root, tabId) => {
  const btn = root.querySelector(`.tab-btn[data-tab="${tabId}"]`);
  assert.ok(btn, `missing tab button for ${tabId}`);
  btn.click();
};

const tableRows = (root, selector = "#tags-table-container tbody tr") =>
  Array.from(root.querySelectorAll(selector));

const rowNames = (root, selector = "#tags-table-container tbody tr") =>
  tableRows(root, selector).map((row) => row.children[0].textContent.trim());

const rowFor = (root, name, selector = "#tags-table-container tbody tr") =>
  tableRows(root, selector).find(
    (row) => row.children[0].textContent.trim() === name,
  );

const filterBoxes = (root, group) =>
  Array.from(
    root.querySelectorAll(
      `[data-filter-group="${group}"] input[type="checkbox"][data-select-id]`,
    ),
  );

const filterBox = (root, group, selectId) =>
  filterBoxes(root, group).find((box) => box.dataset.selectId === selectId);

const clickCheckbox = (checkbox, modifiers = {}) => {
  assert.ok(checkbox, "checkbox should exist");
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

const chooseType = (root, tag, typeName) => {
  const row = rowFor(root, tag);
  assert.ok(row, `missing row for ${tag}`);
  const cell = row.children[2];
  const trigger = cell.querySelector(".tag-pill, .add-tag-placeholder");
  assert.ok(trigger, `missing Type control for ${tag}`);
  trigger.click();

  const item = Array.from(document.querySelectorAll(".tag-selector-item")).find(
    (option) => option.textContent.trim() === typeName,
  );
  assert.ok(item, `missing Type option ${typeName}`);
  item.click();
};

const reloadTagsOnSave = (savedTags) => {
  const handler = () => store.setState("tags", savedTags);
  document.addEventListener("dataUploaded", handler);
  return () => document.removeEventListener("dataUploaded", handler);
};

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  activeComponents.forEach((component) => component.destroy());
  activeComponents.length = 0;

  window.matchMedia = originalMatchMedia;
  store.setState("expenses", []);
  store.setState("tags", {
    "Trip/Event": [],
    Category: [],
    Type: [],
    TripTypeMap: {},
    TripStatusMap: {},
  });
  store.setState("currentUser", null);
  store.setState("savingTags", false);
  store.setState("isTagging", false);
  store.setState("taggingSource", null);
  document.querySelectorAll(".modal-overlay").forEach((el) => el.remove());
  document.body.innerHTML = "";
});

test("default unfiltered view shows all statuses, all years, and 0-transaction Trip Types (3A)", () => {
  const { root } = mountTags();

  // Trip Types tab is active by default and displays the filter bar.
  assert.ok(root.querySelector(".tags-filters-slot"));
  assert.deepEqual(
    filterBoxes(root, "status").map((box) => [
      box.dataset.selectId,
      box.checked,
    ]),
    TRIP_STATUSES.map((status) => [status, true]),
  );
  assert.deepEqual(
    filterBoxes(root, "year").map((box) => [box.dataset.selectId, box.checked]),
    [
      ["26/27", true],
      ["25/26", true],
      [NO_COMMITTEE_YEAR, true],
    ],
  );
  assert.equal(resetButton(root), null);
  assert.equal(currentYearButton(root).textContent, "Current year (26/27)");
  assert.equal(currentYearButton(root).getAttribute("aria-pressed"), "false");

  // All Trip Types including 0-transaction Planned 26/27 and Unused Undated are shown.
  assert.deepEqual(rowNames(root), [
    "General Socials",
    "Planned 26/27",
    "Trips 25/26",
    "Trips 26/27",
    "Unused Undated",
  ]);
  const trips26Row = rowFor(root, "Trips 26/27");
  assert.equal(trips26Row.children[1].textContent.trim(), "320.00");
  assert.equal(trips26Row.children[2].textContent.trim(), "120.00");
  assert.equal(trips26Row.children[3].textContent.trim(), "200.00");
  assert.equal(trips26Row.children[4].textContent.trim(), "3");

  // Trip/Event Tags tab shows every trip across all statuses and years.
  openTab(root, "Trip/Event");
  assert.ok(root.querySelector(".tags-filters-slot"));
  assert.deepEqual(rowNames(root), [
    "Ben Nevis",
    "Gear Locker",
    "Old Peak",
    "Random Walk",
    "Snowdon",
    "Social 26/27",
  ]);
});

test("filtering by status checkboxes updates Trip Types totals, hides 0-use Types, persists across tabs, and supports Shift+click", () => {
  const { root } = mountTags();

  // Untick Completed: Snowdon and Old Peak are excluded.
  clickCheckbox(filterBox(root, "status", "Completed"));

  assert.ok(resetButton(root));
  // Trips 25/26 (only had Completed Old Peak), Planned 26/27 (0 uses) and Unused Undated (0 uses) are hidden.
  assert.deepEqual(rowNames(root), ["General Socials", "Trips 26/27"]);

  // Trips 26/27 now rolls up only Ben Nevis (Income 120.00, Expense 70.00, Net 50.00, 2 uses).
  const trips26Row = rowFor(root, "Trips 26/27");
  assert.equal(trips26Row.children[1].textContent.trim(), "120.00");
  assert.equal(trips26Row.children[2].textContent.trim(), "70.00");
  assert.equal(trips26Row.children[3].textContent.trim(), "50.00");
  assert.equal(trips26Row.children[4].textContent.trim(), "2");

  // Switching to Trip/Event Tags keeps the exact same filter active.
  openTab(root, "Trip/Event");
  assert.equal(filterBox(root, "status", "Completed").checked, false);
  assert.deepEqual(rowNames(root), [
    "Ben Nevis",
    "Gear Locker",
    "Random Walk",
    "Social 26/27",
  ]);

  // Anchor survived the re-render and tab switch: Shift+click Completed Investment unticks Completed..Completed Investment.
  clickCheckbox(filterBox(root, "status", "Completed Investment"), {
    shiftKey: true,
  });
  assert.deepEqual(
    filterBoxes(root, "status").map((box) => box.checked),
    [true, false, false, false],
  );
  // Only Active trips remain (Gear Locker is Investment, so it is hidden now).
  assert.deepEqual(rowNames(root), [
    "Ben Nevis",
    "Random Walk",
    "Social 26/27",
  ]);

  // Reset filters restores all statuses and brings back 0-use Trip Types.
  resetButton(root).click();
  assert.equal(resetButton(root), null);
  assert.deepEqual(rowNames(root), [
    "Ben Nevis",
    "Gear Locker",
    "Old Peak",
    "Random Walk",
    "Snowdon",
    "Social 26/27",
  ]);

  openTab(root, "Type");
  assert.deepEqual(rowNames(root), [
    "General Socials",
    "Planned 26/27",
    "Trips 25/26",
    "Trips 26/27",
    "Unused Undated",
  ]);
});

test("filtering by committee-year checkboxes and Current year toggle narrows both tabs with Trip/Event fallback", () => {
  const { root } = mountTags();

  // Click Current year (26/27): narrows to 26/27 only.
  currentYearButton(root).click();
  assert.equal(currentYearButton(root).getAttribute("aria-pressed"), "true");

  // General Socials stays visible because child "Social 26/27" falls back to 26/27,
  // and its totals exclude undated "Gear Locker".
  assert.deepEqual(rowNames(root), ["General Socials", "Trips 26/27"]);
  const socialsRow = rowFor(root, "General Socials");
  assert.equal(socialsRow.children[1].textContent.trim(), "50.00");
  assert.equal(socialsRow.children[2].textContent.trim(), "10.00");
  assert.equal(socialsRow.children[3].textContent.trim(), "40.00");
  assert.equal(socialsRow.children[4].textContent.trim(), "1");

  openTab(root, "Trip/Event");
  assert.deepEqual(rowNames(root), ["Ben Nevis", "Snowdon", "Social 26/27"]);

  // Multi-select: also tick "No year" alongside 26/27.
  clickCheckbox(filterBox(root, "year", NO_COMMITTEE_YEAR));
  assert.equal(currentYearButton(root).getAttribute("aria-pressed"), "false");
  assert.deepEqual(rowNames(root), [
    "Ben Nevis",
    "Gear Locker",
    "Random Walk",
    "Snowdon",
    "Social 26/27",
  ]);

  // Untick 26/27 so only "No year" is selected.
  clickCheckbox(filterBox(root, "year", "26/27"));
  assert.deepEqual(rowNames(root), ["Gear Locker", "Random Walk"]);

  // Unticking the last year leaves an explicit empty selection showing SortableTable's empty row.
  clickCheckbox(filterBox(root, "year", NO_COMMITTEE_YEAR));
  assert.deepEqual(rowNames(root), ["No data available"]);

  // Clicking Current year selects 26/27; clicking it a second time resets to all years
  // while preserving any status filter.
  clickCheckbox(filterBox(root, "status", "Completed"));
  currentYearButton(root).click();
  assert.equal(currentYearButton(root).getAttribute("aria-pressed"), "true");
  assert.deepEqual(rowNames(root), ["Ben Nevis", "Social 26/27"]);

  currentYearButton(root).click();
  assert.equal(currentYearButton(root).getAttribute("aria-pressed"), "false");
  assert.equal(filterBox(root, "status", "Completed").checked, false);
  assert.deepEqual(rowNames(root), [
    "Ben Nevis",
    "Gear Locker",
    "Random Walk",
    "Social 26/27",
  ]);
});

test("search typing filters rows without rebuilding TagsFilters or dropping its anchor", () => {
  const { root } = mountTags();
  openTab(root, "Trip/Event");

  const filterRootBefore = root.querySelector(".tags-filters");
  assert.ok(filterRootBefore);

  // Set a status anchor on Active (unticks Active).
  clickCheckbox(filterBox(root, "status", "Active"));

  // Type in search: only renderActiveTable runs; filter DOM node is identical.
  const searchInput = root.querySelector("#search-tag");
  searchInput.value = "Snow";
  searchInput.dispatchEvent(new Event("input", { bubbles: true }));

  assert.strictEqual(root.querySelector(".tags-filters"), filterRootBefore);
  assert.deepEqual(rowNames(root), ["Snowdon"]);

  // Clear search and Shift+click Completed: original anchor on Active still works.
  searchInput.value = "";
  searchInput.dispatchEvent(new Event("input", { bubbles: true }));
  clickCheckbox(filterBox(root, "status", "Completed"), { shiftKey: true });
  assert.deepEqual(
    filterBoxes(root, "status").map((box) => box.checked),
    [false, false, true, true],
  );
  assert.deepEqual(rowNames(root), ["Gear Locker"]);
});

test("clicking a Trip Type opens TagsSubList matching the filtered totals with a summary banner and preserves filters on Back", async () => {
  const { root } = mountTags();

  // Filter to Current year (26/27) and untick Completed.
  currentYearButton(root).click();
  clickCheckbox(filterBox(root, "status", "Completed"));

  // Open help modal first to verify navigating to sublist tears it down cleanly.
  helpButton(root).click();
  await flushAsync();
  assert.ok(document.querySelector(".modal-overlay"));

  const trips26Row = rowFor(root, "Trips 26/27");
  assert.equal(trips26Row.children[1].textContent.trim(), "120.00");
  assert.equal(trips26Row.children[2].textContent.trim(), "70.00");
  assert.equal(trips26Row.children[4].textContent.trim(), "2");

  // Click Trip Type row to drill down.
  trips26Row.click();

  // Help modal was cleaned up on leaving the list view.
  assert.equal(document.querySelector(".modal-overlay"), null);

  // Sub-list shows only Ben Nevis (Snowdon is Completed and excluded), matching the Trip Type totals.
  assert.deepEqual(rowNames(root, "#sublist-table-container tbody tr"), [
    "Ben Nevis",
  ]);
  const benRow = rowFor(root, "Ben Nevis", "#sublist-table-container tbody tr");
  assert.equal(benRow.children[2].textContent.trim(), "120.00");
  assert.equal(benRow.children[3].textContent.trim(), "70.00");
  assert.equal(benRow.children[4].textContent.trim(), "50.00");
  assert.equal(benRow.children[5].textContent.trim(), "2");

  // Read-only active filter summary banner is displayed under the header.
  const banner = root.querySelector(".tags-sublist-filter-summary");
  assert.ok(banner);
  const bannerItems = Array.from(
    banner.querySelectorAll(".mobile-summary-row__item"),
  ).map((el) => el.textContent);
  assert.deepEqual(bannerItems, ["Current year: 26/27", "3 of 4 statuses"]);

  // Clicking Back returns to Trip Types with filters preserved.
  root.querySelector("#back-sublist-btn").click();
  assert.equal(currentYearButton(root).getAttribute("aria-pressed"), "true");
  assert.equal(filterBox(root, "status", "Completed").checked, false);
  assert.deepEqual(rowNames(root), ["General Socials", "Trips 26/27"]);

  // When unfiltered, drilling into a Trip Type omits the active filter banner and shows all its trips.
  resetButton(root).click();
  rowFor(root, "Trips 26/27").click();
  assert.equal(root.querySelector(".tags-sublist-filter-summary"), null);
  assert.deepEqual(rowNames(root, "#sublist-table-container tbody tr"), [
    "Ben Nevis",
    "Snowdon",
  ]);
});

test("Category Tags hides the filter panel and stays unaffected by active status/year filters", async () => {
  const { root } = mountTags();

  // Activate filters and open the help modal on Trip Types.
  currentYearButton(root).click();
  clickCheckbox(filterBox(root, "status", "Active"));
  helpButton(root).click();
  await flushAsync();
  assert.ok(document.querySelector(".modal-overlay"));

  // Switch to Category Tags: filter panel is omitted and help modal is cleaned up.
  openTab(root, "Category");
  assert.equal(root.querySelector(".tags-filters-slot"), null);
  assert.equal(root.querySelector(".tags-filters"), null);
  assert.equal(document.querySelector(".modal-overlay"), null);
  assert.deepEqual(rowNames(root), ["Accommodation", "Equipment", "Transport"]);

  // Switching back to Trip Types restores the filter bar with the shared filters still active.
  openTab(root, "Type");
  assert.ok(root.querySelector(".tags-filters-slot"));
  assert.equal(currentYearButton(root).getAttribute("aria-pressed"), "true");
  assert.equal(filterBox(root, "status", "Active").checked, false);
});

test("Edit Mode keeps 0-transaction Trip Types and newly added tags visible even while filters are active", async () => {
  const { root, component } = mountTags();

  // Filter to Current year (26/27): Planned 26/27 (0 uses) is hidden outside Edit Mode.
  currentYearButton(root).click();
  assert.deepEqual(rowNames(root), ["General Socials", "Trips 26/27"]);

  // Enter Edit Mode: 0-use Trip Type in the selected year (Planned 26/27) becomes visible.
  root.querySelector("#edit-tags-btn").click();
  assert.deepEqual(rowNames(root), ["Planned 26/27", "Trips 26/27"]);

  // Adding a brand-new Trip Type from another year keeps it visible immediately.
  await component.handleTagAdd("Type", "Archive 24/25");
  assert.deepEqual(rowNames(root), [
    "Archive 24/25",
    "Planned 26/27",
    "Trips 26/27",
  ]);

  // On Trip/Event Tags in Edit Mode, adding a brand-new trip stays visible under narrowed status/year filters.
  openTab(root, "Trip/Event");
  clickCheckbox(filterBox(root, "status", "Active"));
  await component.handleTagAdd("Trip/Event", "Brand New Trip");
  assert.deepEqual(rowNames(root), ["Brand New Trip", "Snowdon"]);
});

test("timeframe filter hides 0-use Trip Types outside Edit Mode without showing Reset filters for status/year", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-11-01T12:00:00Z"),
  });
  const { root } = mountTags();

  const timeframeSelect = root.querySelector("#tag-timeframe-select");
  timeframeSelect.value = "past_year";
  timeframeSelect.dispatchEvent(new Event("change", { bubbles: true }));

  // Status and year filters are still default, so Reset filters button stays hidden.
  assert.equal(resetButton(root), null);
  // Planned 26/27 and Unused Undated (0 uses) are hidden under timeframe !== all_time (3A).
  assert.equal(rowNames(root).includes("Planned 26/27"), false);
  assert.equal(rowNames(root).includes("Unused Undated"), false);
  assert.equal(rowNames(root).includes("Trips 26/27"), true);

  // Entering Edit Mode reveals 0-use Trip Types again.
  root.querySelector("#edit-tags-btn").click();
  assert.equal(rowNames(root).includes("Planned 26/27"), true);
  assert.equal(rowNames(root).includes("Unused Undated"), true);
});

test("D-026 stability: cycling status leaves row visible until Save reloads committed tags", async (t) => {
  const { root, component } = mountTags();
  openTab(root, "Trip/Event");

  // Untick Completed: Ben Nevis (Active) is visible, Snowdon (Completed) is hidden.
  clickCheckbox(filterBox(root, "status", "Completed"));
  assert.equal(Boolean(rowFor(root, "Ben Nevis")), true);
  assert.equal(Boolean(rowFor(root, "Snowdon")), false);

  // Cycle Ben Nevis from Active -> Completed before saving.
  rowFor(root, "Ben Nevis").querySelector(".status-toggle-btn").click();

  // Row stays visible under committed status Active, while displaying the pending Completed icon.
  const pendingRow = rowFor(root, "Ben Nevis");
  assert.ok(pendingRow);
  const pendingBtn = pendingRow.querySelector(".status-toggle-btn");
  assert.equal(pendingBtn.dataset.status, "Completed");
  assert.equal(pendingBtn.textContent, "✅");

  // Trip Types tab also keeps Ben Nevis's committed contribution until Save.
  openTab(root, "Type");
  assert.equal(Boolean(rowFor(root, "Trips 26/27")), true);
  assert.equal(
    rowFor(root, "Trips 26/27").children[1].textContent.trim(),
    "120.00",
  );

  // Save and reload with Ben Nevis now committed as Completed.
  openTab(root, "Trip/Event");
  const savedTags = store.getState("tags");
  savedTags.TripStatusMap["Ben Nevis"] = "Completed";
  const removeReload = reloadTagsOnSave(savedTags);
  t.mock.method(ApiService, "processTagOperations", async () => ({
    success: true,
  }));
  try {
    await component.handleSave();
  } finally {
    removeReload();
  }

  // After Save reload, Ben Nevis is filtered out of Trip/Event Tags and Trips 26/27 has 0 matching uses so it hides.
  assert.equal(Boolean(rowFor(root, "Ben Nevis")), false);
  openTab(root, "Type");
  assert.equal(Boolean(rowFor(root, "Trips 26/27")), false);
});

test("D-026 stability: reassigning Trip Type to another year leaves row visible until Save reloads committed tags", async (t) => {
  const { root, component } = mountTags();
  openTab(root, "Trip/Event");

  // Filter to Current year (26/27): Ben Nevis (Trips 26/27) is visible.
  currentYearButton(root).click();
  assert.deepEqual(rowNames(root), ["Ben Nevis", "Snowdon", "Social 26/27"]);

  // Reassign Ben Nevis to Trips 25/26 before saving.
  chooseType(root, "Ben Nevis", "Trips 25/26");

  // Row stays visible under committed year 26/27 while displaying the pending Trips 25/26 pill.
  const pendingRow = rowFor(root, "Ben Nevis");
  assert.ok(pendingRow);
  assert.equal(
    pendingRow.children[2].querySelector(".tag-text").textContent,
    "Trips 25/26",
  );

  // Save and reload with Ben Nevis now committed under Trips 25/26.
  const savedTags = store.getState("tags");
  savedTags.TripTypeMap["Ben Nevis"] = "Trips 25/26";
  const removeReload = reloadTagsOnSave(savedTags);
  t.mock.method(ApiService, "processTagOperations", async () => ({
    success: true,
  }));
  try {
    await component.handleSave();
  } finally {
    removeReload();
  }

  // After Save reload, Ben Nevis is filtered out of 26/27.
  assert.deepEqual(rowNames(root), ["Snowdon", "Social 26/27"]);
});

test("mobile viewport renders filter disclosure, preserves expanded state across search, and filters cards and sublist", () => {
  const { root } = mountTags({ isMobile: true });

  const disclosure = root.querySelector(".mobile-disclosure");
  assert.ok(disclosure);
  assert.equal(disclosure.dataset.expanded, "false");

  // Expand the disclosure and untick Completed.
  root.querySelector(".mobile-disclosure__toggle").click();
  assert.equal(disclosure.dataset.expanded, "true");
  clickCheckbox(filterBox(root, "status", "Completed"));

  // Disclosure stays expanded after filter re-render and updates summary chips.
  assert.equal(
    root.querySelector(".mobile-disclosure").dataset.expanded,
    "true",
  );
  const mobileCardTitles = () =>
    Array.from(
      root.querySelectorAll(
        ".tag-mobile-card__title, .mobile-data-card__title",
      ),
    ).map((el) => el.textContent.trim());
  assert.deepEqual(mobileCardTitles(), ["Trips 26/27", "General Socials"]);

  // Always-visible Current year header button narrows further.
  root
    .querySelector(
      '.mobile-disclosure__actions button[data-action="current-year"]',
    )
    .click();
  assert.equal(
    root.querySelector(".mobile-disclosure").dataset.expanded,
    "true",
  );

  // Typing in mobile search filters cards without collapsing the disclosure.
  const mobileSearch = root.querySelector("#search-tag-mobile");
  mobileSearch.value = "Trips";
  mobileSearch.dispatchEvent(new Event("input", { bubbles: true }));
  assert.deepEqual(mobileCardTitles(), ["Trips 26/27"]);
  assert.equal(
    root.querySelector(".mobile-disclosure").dataset.expanded,
    "true",
  );

  // Tapping the Trip Type card opens TagsSubList mobile cards with active filter banner.
  root.querySelector(".tag-mobile-card").click();
  const banner = root.querySelector(".tags-sublist-filter-summary");
  assert.ok(banner);
  assert.deepEqual(
    Array.from(
      root.querySelectorAll(
        "#sublist-mobile-container .mobile-data-card__title",
      ),
    ).map((el) => el.textContent.trim()),
    ["Ben Nevis"],
  );

  // Back returns to list; switching mobile view select to Category hides filters.
  root.querySelector("#back-sublist-btn").click();
  const mobileSelect = root.querySelector("#tag-view-select");
  mobileSelect.value = "Category";
  mobileSelect.dispatchEvent(new Event("change", { bubbles: true }));
  assert.equal(root.querySelector(".tags-filters-slot"), null);
  assert.deepEqual(mobileCardTitles(), [
    "Transport",
    "Accommodation",
    "Equipment",
  ]);
});

test("TagsSubList remains backwards-compatible with 4-argument calls without filterContext", () => {
  setViewportMobile(false);
  const root = document.createElement("div");
  document.body.appendChild(root);
  const subList = new TagsSubList(root, {});
  activeComponents.push(subList);

  const stats = {
    "Trip/Event": {
      "Ben Nevis": { count: 2, income: 120, expense: 70 },
      Snowdon: { count: 1, income: 200, expense: 50 },
    },
  };
  subList.render(
    "Trips 26/27",
    stats,
    { "Ben Nevis": "Trips 26/27", Snowdon: "Trips 26/27" },
    { "Ben Nevis": "Active", Snowdon: "Completed" },
  );

  assert.equal(root.querySelector(".tags-sublist-filter-summary"), null);
  assert.deepEqual(rowNames(root, "#sublist-table-container tbody tr"), [
    "Ben Nevis",
    "Snowdon",
  ]);
});

test("TagsComponent.destroy() cleanly tears down TagsFilters and any open help modal", async () => {
  const { root, component } = mountTags({ isMobile: true });

  root.querySelector(".mobile-disclosure__toggle").click();
  helpButton(root).click();
  await flushAsync();
  assert.ok(document.querySelector(".modal-overlay"));

  component.destroy();
  assert.equal(document.querySelector(".modal-overlay"), null);
  assert.doesNotThrow(() => component.destroy());
});

test("desktop TagsList renders Tabs -> Filters -> Search -> Table with .tags-filters-slot before .tags-search-row", () => {
  const { root } = mountTags({ isMobile: false });

  const assertDesktopOrder = () => {
    const section = root.querySelector(".tags-section");
    assert.ok(section);
    const tabs = section.querySelector(".tags-tabs-container");
    const filtersSlot = section.querySelector(".tags-filters-slot");
    const searchRow = section.querySelector(".tags-search-row");
    const tableContainer = section.querySelector(".tags-container");

    assert.ok(tabs);
    assert.ok(filtersSlot);
    assert.ok(searchRow);
    assert.ok(tableContainer);

    const children = Array.from(section.children);
    assert.ok(
      children.indexOf(tabs) < children.indexOf(filtersSlot),
      "Tabs should appear before Filters",
    );
    assert.ok(
      children.indexOf(filtersSlot) < children.indexOf(searchRow),
      "Filters should appear before Search",
    );
    assert.ok(
      children.indexOf(searchRow) < children.indexOf(tableContainer),
      "Search should appear before Table",
    );
  };

  assertDesktopOrder();

  openTab(root, "Trip/Event");
  assertDesktopOrder();
});

test("TagsSubList renders its active-filter summary banner cleanly with label and chips on desktop and mobile", () => {
  const assertBanner = (root, expectedChips) => {
    const banner = root.querySelector(".tags-sublist-filter-summary");
    assert.ok(banner, "summary banner should render when filters are active");
    assert.equal(banner.classList.contains("mobile-summary-row"), true);

    const label = banner.querySelector(".mobile-summary-row__label");
    assert.ok(label, "summary banner should include the Active filters label");
    assert.equal(label.textContent.trim(), "Active filters:");

    const chips = Array.from(
      banner.querySelectorAll(".mobile-summary-row__item"),
    ).map((chip) => chip.textContent.trim());
    assert.deepEqual(chips, expectedChips);
  };

  // Desktop drill-down with narrowed year and status filters.
  const desktop = mountTags({ isMobile: false });
  currentYearButton(desktop.root).click();
  clickCheckbox(filterBox(desktop.root, "status", "Completed"));
  rowFor(desktop.root, "Trips 26/27").click();
  assertBanner(desktop.root, ["Current year: 26/27", "3 of 4 statuses"]);

  // Clean up desktop instance before mounting mobile viewport.
  desktop.component.destroy();
  desktop.root.remove();

  // Mobile drill-down with shared disclosure button classes and active summary chips.
  const mobile = mountTags({ isMobile: true });
  const disclosure = mobile.root.querySelector(".tags-filters-disclosure");
  assert.ok(disclosure);
  const mobileCurrentYearBtn = disclosure.querySelector(
    '.mobile-disclosure__actions button[data-action="current-year"]',
  );
  assert.ok(mobileCurrentYearBtn);
  assert.equal(mobileCurrentYearBtn.classList.contains("secondary-btn"), true);
  assert.equal(
    mobileCurrentYearBtn.classList.contains("tags-filter-btn"),
    true,
  );

  disclosure.querySelector(".mobile-disclosure__toggle").click();
  mobileCurrentYearBtn.click();
  clickCheckbox(filterBox(mobile.root, "status", "Completed"));

  const mobileResetBtn = disclosure.querySelector(
    '.tags-filters-mobile-footer button[data-action="reset-filters"]',
  );
  assert.ok(mobileResetBtn);
  assert.equal(mobileResetBtn.classList.contains("secondary-btn"), true);
  assert.equal(
    mobileResetBtn.classList.contains("tags-filter-btn--reset"),
    true,
  );

  const mobileHelpBtn = disclosure.querySelector(
    '.tags-filters-mobile-footer button[data-action="help"]',
  );
  assert.ok(mobileHelpBtn);
  assert.equal(mobileHelpBtn.classList.contains("tags-filter-help-btn"), true);

  const trips26Card = Array.from(
    mobile.root.querySelectorAll(".tag-mobile-card"),
  ).find((card) => card.textContent.includes("Trips 26/27"));
  assert.ok(trips26Card, "Trips 26/27 mobile card should be visible");
  trips26Card.click();

  assertBanner(mobile.root, ["Current year: 26/27", "3 of 4 statuses"]);

  // Resetting filters omits the summary banner on the next drill-down.
  mobile.root.querySelector("#back-sublist-btn").click();
  resetButton(mobile.root).click();
  const unfilteredCard = Array.from(
    mobile.root.querySelectorAll(".tag-mobile-card"),
  ).find((card) => card.textContent.includes("Trips 26/27"));
  assert.ok(unfilteredCard);
  unfilteredCard.click();
  assert.equal(mobile.root.querySelector(".tags-sublist-filter-summary"), null);
});
