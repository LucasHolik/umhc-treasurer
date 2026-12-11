// tests/features/analysis/analysis.filters.test.js
//
// Tests for Shift+click range selection in the analysis filter lists
// (Category, Trip/Event and the derived Type list), Select All handling and
// binder lifetime when render() rebuilds the selector containers.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import AnalysisFilters from "../../../src/features/analysis/analysis.filters.js";

const activeFilters = [];

const TAGS = {
  Type: ["Expedition", "Training"],
  "Trip/Event": ["Alps", "Chamonix", "Snowdon"],
  Category: ["Food", "Fuel", "Transport"],
};

const TYPE_STATUS = {
  Expedition: "unchecked",
  Training: "unchecked",
};

const mountFilters = () => {
  const calls = [];
  const element = document.createElement("div");
  document.body.appendChild(element);

  const filters = new AnalysisFilters(element, {
    onFilterRange: (type, ids, checked) => calls.push({ type, ids, checked }),
  });
  filters.renderTagLists(TAGS, new Set(), new Set(), TYPE_STATUS, "", "", "");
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

test("only the tag checkboxes opt into range selection in every list", () => {
  const { element } = mountFilters();

  assert.deepEqual(
    tagBoxes(element, "category-selector-container").map(
      (box) => box.dataset.selectId,
    ),
    ["Food", "Fuel", "Transport"],
  );
  assert.deepEqual(
    tagBoxes(element, "trip-selector-container").map(
      (box) => box.dataset.selectId,
    ),
    ["Alps", "Chamonix", "Snowdon"],
  );
  assert.deepEqual(
    tagBoxes(element, "type-selector-container").map(
      (box) => box.dataset.selectId,
    ),
    ["Expedition", "Training"],
  );

  for (const id of [
    "category-selector-container",
    "trip-selector-container",
    "type-selector-container",
  ]) {
    const selectAll = selectAllBox(element, id);
    assert.ok(selectAll);
    assert.equal(selectAll.dataset.selectId, undefined);
  }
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

test("Shift+click reports the inclusive Trip/Event range in DOM order", () => {
  const { element, calls } = mountFilters();

  clickCheckbox(tagBox(element, "trip-selector-container", "Snowdon"));
  clickCheckbox(tagBox(element, "trip-selector-container", "Alps"), {
    shiftKey: true,
  });

  assert.deepEqual(calls, [
    {
      type: "Trip/Event",
      ids: ["Alps", "Chamonix", "Snowdon"],
      checked: true,
    },
  ]);
});

test("Shift+click reports the inclusive range from the derived Type list", () => {
  const { element, calls } = mountFilters();

  clickCheckbox(tagBox(element, "type-selector-container", "Expedition"));
  clickCheckbox(tagBox(element, "type-selector-container", "Training"), {
    shiftKey: true,
  });

  assert.deepEqual(calls, [
    {
      type: "Type",
      ids: ["Expedition", "Training"],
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

test("render() destroys the old binders and binds the new containers", () => {
  const { element, filters, calls } = mountFilters();

  clickCheckbox(tagBox(element, "type-selector-container", "Expedition"));

  // render() replaces every selector container and creates a new disclosure.
  filters.render();
  filters.renderTagLists(TAGS, new Set(), new Set(), TYPE_STATUS, "", "", "");

  // The old anchor must not carry over to the new binder.
  clickCheckbox(tagBox(element, "type-selector-container", "Training"), {
    shiftKey: true,
  });
  assert.equal(calls.length, 0);

  // A fresh anchor on the new list works, so the binders were recreated.
  tagBox(element, "type-selector-container", "Training").checked = false;
  clickCheckbox(tagBox(element, "type-selector-container", "Expedition"));
  clickCheckbox(tagBox(element, "type-selector-container", "Training"), {
    shiftKey: true,
  });
  assert.deepEqual(calls.at(-1), {
    type: "Type",
    ids: ["Expedition", "Training"],
    checked: true,
  });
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
