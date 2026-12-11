// tests/features/transactions/transactions.filters.test.js
//
// Tests for Shift+click range selection in the ledger filter lists: visible
// ranges, the "(No Tag)" entry, Select All handling, search filtering and
// binder lifetime across list re-renders.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import TransactionsFilters from "../../../src/features/transactions/transactions.filters.js";

const activeFilters = [];

const TAGS = {
  "Trip/Event": ["Winter Trip", "Summer Trip"],
  Category: ["Food", "Fuel", "Transport"],
};

const createElement = () => {
  const element = document.createElement("div");

  const tripSearch = document.createElement("input");
  tripSearch.id = "transactions-trip-search";
  const catSearch = document.createElement("input");
  catSearch.id = "transactions-cat-search";

  const tripContainer = document.createElement("div");
  tripContainer.id = "trip-selector-container";
  const catContainer = document.createElement("div");
  catContainer.id = "category-selector-container";

  element.append(catSearch, catContainer, tripSearch, tripContainer);
  document.body.appendChild(element);
  return element;
};

const mountFilters = () => {
  const calls = [];
  const element = createElement();
  const filters = new TransactionsFilters(element, {
    onFilterRange: (type, ids, checked) => calls.push({ type, ids, checked }),
  });
  filters.renderTagLists(TAGS, new Set(), new Set(), "", "");
  activeFilters.push(filters);
  return { element, filters, calls };
};

const container = (element, id) => element.querySelector(`#${id}`);

const tagBoxes = (element, id) =>
  Array.from(
    container(element, id).querySelectorAll(
      'input[type="checkbox"][data-select-id]',
    ),
  );

const tagBox = (element, id, selectId) =>
  tagBoxes(element, id).find((box) => box.dataset.selectId === selectId);

const selectAllBox = (element, id) =>
  container(element, id).querySelector(
    'input[type="checkbox"]:not([data-select-id])',
  );

/**
 * Dispatches a click. The browser toggles the checkbox as the click's default
 * action; no change event is dispatched, so only the range binder sees it.
 * @param {HTMLInputElement} checkbox
 * @param {MouseEventInit} modifiers
 * @returns {MouseEvent}
 */
const clickCheckbox = (checkbox, modifiers = {}) => {
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    ...modifiers,
  });
  checkbox.dispatchEvent(event);
  return event;
};

afterEach(() => {
  activeFilters.forEach((filters) => filters.destroy());
  activeFilters.length = 0;
  document.body.innerHTML = "";
});

test("only the tag and (No Tag) checkboxes opt into range selection", () => {
  const { element } = mountFilters();

  assert.deepEqual(
    tagBoxes(element, "category-selector-container").map(
      (box) => box.dataset.selectId,
    ),
    ["__NO_TAG__", "Food", "Fuel", "Transport"],
  );
  assert.deepEqual(
    tagBoxes(element, "trip-selector-container").map(
      (box) => box.dataset.selectId,
    ),
    ["__NO_TAG__", "Summer Trip", "Winter Trip"],
  );

  const catSelectAll = selectAllBox(element, "category-selector-container");
  const tripSelectAll = selectAllBox(element, "trip-selector-container");
  assert.ok(catSelectAll);
  assert.ok(tripSelectAll);
  assert.equal(catSelectAll.dataset.selectId, undefined);
  assert.equal(tripSelectAll.dataset.selectId, undefined);
});

test("Shift+click reports the inclusive Category range in DOM order", () => {
  const { element, calls } = mountFilters();

  clickCheckbox(tagBox(element, "category-selector-container", "Food"));
  const event = clickCheckbox(
    tagBox(element, "category-selector-container", "Transport"),
    { shiftKey: true },
  );

  assert.equal(event.defaultPrevented, false);
  assert.deepEqual(calls, [
    {
      type: "Category",
      ids: ["Food", "Fuel", "Transport"],
      checked: true,
    },
  ]);
});

test("(No Tag) can be part of a Category range", () => {
  const { element, calls } = mountFilters();

  clickCheckbox(tagBox(element, "category-selector-container", "__NO_TAG__"));
  clickCheckbox(tagBox(element, "category-selector-container", "Food"), {
    shiftKey: true,
  });

  assert.deepEqual(calls, [
    {
      type: "Category",
      ids: ["__NO_TAG__", "Food"],
      checked: true,
    },
  ]);
});

test("Shift+click reports the inclusive Trip/Event range in DOM order", () => {
  const { element, calls } = mountFilters();

  // Anchor on the later tag and Shift+click the earlier one: the range is still
  // reported in DOM order, not click order.
  clickCheckbox(tagBox(element, "trip-selector-container", "Winter Trip"));
  clickCheckbox(tagBox(element, "trip-selector-container", "Summer Trip"), {
    shiftKey: true,
  });

  assert.deepEqual(calls, [
    {
      type: "Trip/Event",
      ids: ["Summer Trip", "Winter Trip"],
      checked: true,
    },
  ]);
});

test("Select All is excluded from ranges and resets the anchor", () => {
  const { element, calls } = mountFilters();

  clickCheckbox(tagBox(element, "category-selector-container", "Food"));
  clickCheckbox(selectAllBox(element, "category-selector-container"));

  // The anchor is gone, so the Shift+click behaves like a plain click.
  clickCheckbox(tagBox(element, "category-selector-container", "Transport"), {
    shiftKey: true,
  });
  assert.equal(calls.length, 0);

  // A new anchor works and Select All never appears in the ids.
  tagBox(element, "category-selector-container", "Transport").checked = false;
  clickCheckbox(tagBox(element, "category-selector-container", "Food"));
  clickCheckbox(tagBox(element, "category-selector-container", "Transport"), {
    shiftKey: true,
  });

  assert.deepEqual(calls.at(-1), {
    type: "Category",
    ids: ["Food", "Fuel", "Transport"],
    checked: true,
  });
});

test("a search-filtered list ranges over the visible tags only", () => {
  const { element, filters, calls } = mountFilters();

  filters.renderTagLists(TAGS, new Set(), new Set(), "f", "");

  assert.deepEqual(
    tagBoxes(element, "category-selector-container").map(
      (box) => box.dataset.selectId,
    ),
    ["__NO_TAG__", "Food", "Fuel"],
  );

  clickCheckbox(tagBox(element, "category-selector-container", "Food"));
  clickCheckbox(tagBox(element, "category-selector-container", "Fuel"), {
    shiftKey: true,
  });

  assert.deepEqual(calls, [
    {
      type: "Category",
      ids: ["Food", "Fuel"],
      checked: true,
    },
  ]);
});

test("the binder survives re-rendering the list contents", () => {
  const { element, filters, calls } = mountFilters();

  clickCheckbox(tagBox(element, "category-selector-container", "Food"));

  // Rendering again replaces the checkboxes but keeps the container.
  filters.renderTagLists(TAGS, new Set(), new Set(), "", "");

  const transport = tagBox(element, "category-selector-container", "Transport");
  clickCheckbox(transport, { shiftKey: true });

  assert.deepEqual(calls, [
    {
      type: "Category",
      ids: ["Food", "Fuel", "Transport"],
      checked: true,
    },
  ]);
});

test("destroy() removes the range listeners", () => {
  const { element, filters, calls } = mountFilters();

  filters.destroy();

  clickCheckbox(tagBox(element, "category-selector-container", "Food"));
  clickCheckbox(tagBox(element, "category-selector-container", "Transport"), {
    shiftKey: true,
  });

  assert.equal(calls.length, 0);
});
