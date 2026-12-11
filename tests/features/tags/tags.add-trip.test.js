// tests/features/tags/tags.add-trip.test.js
//
// Tests for Shift+click range selection in the Add Trip/Event type filter.
// The component is mounted against the store and its public methods are used
// to check the filtered trips, the table rows and the binder lifetime.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import store from "../../../src/core/state.js";
import TagsAddTrip from "../../../src/features/tags/tags.add-trip.js";

const NO_TYPE = TagsAddTrip.NO_TYPE;

const TAGS = {
  Type: ["Training", "Expedition", "Social"],
  "Trip/Event": ["Alps", "Beach", "Ceilidh", "Snowdon"],
  Category: [],
  TripTypeMap: {
    Alps: "Expedition",
    Ceilidh: "Social",
    Snowdon: "Training",
  },
  TripStatusMap: {},
};

const activeAddTrips = [];

const mountAddTrip = () => {
  store.setState("tags", TAGS);

  const element = document.createElement("div");
  document.body.appendChild(element);

  const addTrip = new TagsAddTrip(element, {});
  activeAddTrips.push(addTrip);
  addTrip.init("Type");

  return { element, addTrip };
};

const clickCheckbox = (checkbox, modifiers = {}) => {
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    ...modifiers,
  });
  checkbox.dispatchEvent(event);
  return event;
};

const listBoxes = (element) =>
  Array.from(
    element.querySelectorAll(
      '#type-filter-list input[type="checkbox"][data-select-id]',
    ),
  );

const listBox = (element, selectId) =>
  listBoxes(element).find((box) => box.dataset.selectId === selectId);

const selectAllBox = (element) =>
  element.querySelector(
    '#type-filter-list input[type="checkbox"]:not([data-select-id])',
  );

const tableRows = (element) =>
  Array.from(element.querySelectorAll("#add-trip-table-container tbody tr"));

const filteredTrips = (addTrip) =>
  addTrip.getFilteredData().map((row) => row.trip);

afterEach(() => {
  activeAddTrips.forEach((addTrip) => addTrip.destroy());
  activeAddTrips.length = 0;

  store.setState("tags", {
    "Trip/Event": [],
    Category: [],
    Type: [],
    TripTypeMap: {},
    TripStatusMap: {},
  });

  document.body.innerHTML = "";
});

test("the type and (No Type) checkboxes opt into range selection, but Select All Visible does not", () => {
  const { element } = mountAddTrip();

  assert.deepEqual(
    listBoxes(element).map((box) => box.dataset.selectId),
    [NO_TYPE, "Expedition", "Social", "Training"],
  );
  assert.equal(selectAllBox(element).dataset.selectId, undefined);
});

test("Shift-click applies the inclusive type range including (No Type) and updates the table once", (t) => {
  const { element, addTrip } = mountAddTrip();

  clickCheckbox(listBox(element, NO_TYPE));
  assert.deepEqual(filteredTrips(addTrip), ["Beach"]);

  const renderFilters = t.mock.method(addTrip, "renderFilters");
  const update = t.mock.method(addTrip.tableComponent, "update");

  const shiftEvent = clickCheckbox(listBox(element, "Training"), {
    shiftKey: true,
  });

  assert.equal(shiftEvent.defaultPrevented, false);
  assert.deepEqual(
    [...addTrip.typeFilterSet].sort(),
    [NO_TYPE, "Expedition", "Social", "Training"].sort(),
  );
  assert.equal(renderFilters.mock.callCount(), 1);
  assert.equal(update.mock.callCount(), 1);

  // (No Type) is part of the range, so the untagged trip is still listed.
  assert.deepEqual(filteredTrips(addTrip), [
    "Alps",
    "Beach",
    "Ceilidh",
    "Snowdon",
  ]);
  assert.equal(tableRows(element).length, 4);
  assert.ok(listBoxes(element).every((box) => box.checked));
});

test("Select All Visible is excluded from a range and resets the anchor", () => {
  const { element, addTrip } = mountAddTrip();

  clickCheckbox(listBox(element, "Expedition"));
  assert.deepEqual(filteredTrips(addTrip), ["Alps"]);

  clickCheckbox(selectAllBox(element));
  assert.deepEqual([...addTrip.typeFilterSet].sort(), [
    "Expedition",
    "Social",
    "Training",
  ]);

  // With the anchor gone the Shift+click behaves like a plain click on
  // Training, so Expedition and Social stay selected.
  const shiftEvent = clickCheckbox(listBox(element, "Training"), {
    shiftKey: true,
  });

  assert.equal(shiftEvent.defaultPrevented, false);
  assert.deepEqual([...addTrip.typeFilterSet].sort(), ["Expedition", "Social"]);
  assert.deepEqual(filteredTrips(addTrip), ["Alps", "Ceilidh"]);
  assert.equal(listBox(element, "Training").checked, false);
  assert.equal(listBox(element, "Expedition").checked, true);
});

test("a Shift-click after the filter list is re-rendered still uses the same anchor", () => {
  const { element, addTrip } = mountAddTrip();

  clickCheckbox(listBox(element, "Expedition"));

  // Rendering the filters again replaces the checkboxes but keeps the list
  // container the binder is attached to.
  addTrip.renderFilters();

  clickCheckbox(listBox(element, "Training"), { shiftKey: true });

  assert.deepEqual([...addTrip.typeFilterSet].sort(), [
    "Expedition",
    "Social",
    "Training",
  ]);
  assert.deepEqual(filteredTrips(addTrip), ["Alps", "Ceilidh", "Snowdon"]);
  assert.equal(listBox(element, "Social").checked, true);
});

test("Ctrl and Cmd click toggle one type without ranging", () => {
  const { element, addTrip } = mountAddTrip();

  clickCheckbox(listBox(element, "Expedition"));
  clickCheckbox(listBox(element, "Social"), { ctrlKey: true });

  assert.deepEqual([...addTrip.typeFilterSet].sort(), ["Expedition", "Social"]);
  assert.deepEqual(filteredTrips(addTrip), ["Alps", "Ceilidh"]);

  clickCheckbox(listBox(element, "Expedition"), { metaKey: true });

  assert.deepEqual([...addTrip.typeFilterSet], ["Social"]);
  assert.deepEqual(filteredTrips(addTrip), ["Ceilidh"]);
});

test("destroy() removes the range listener and the table component", () => {
  const { element, addTrip } = mountAddTrip();

  clickCheckbox(listBox(element, "Expedition"));
  addTrip.destroy();

  assert.equal(addTrip.tableComponent, null);

  // Without the binder the Shift+click is a plain click on Training only, so
  // Social is not swept into the range.
  clickCheckbox(listBox(element, "Training"), { shiftKey: true });

  assert.deepEqual([...addTrip.typeFilterSet].sort(), [
    "Expedition",
    "Training",
  ]);
  assert.deepEqual(filteredTrips(addTrip), ["Alps", "Snowdon"]);
});
