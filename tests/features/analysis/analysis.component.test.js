// tests/features/analysis/analysis.component.test.js
//
// Tests for the analysis component's range wiring: a Type range fans out to
// every visible trip of every type in the range, and a trip-type expansion
// range updates state, re-renders the list and generates the chart once.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import store from "../../../src/core/state.js";
import AnalysisComponent from "../../../src/features/analysis/analysis.component.js";

const activeComponents = [];

const TAGS = {
  Type: ["Expedition", "Training"],
  "Trip/Event": ["Alps", "Chamonix", "Snowdon"],
  Category: ["Food", "Fuel", "Transport"],
  TripTypeMap: {
    Alps: "Expedition",
    Chamonix: "Expedition",
    Snowdon: "Training",
  },
  TripStatusMap: {
    Alps: "Active",
    Chamonix: "Active",
    Snowdon: "Active",
  },
};

const mountAnalysis = () => {
  store.setState("tags", TAGS);
  store.setState("expenses", []);
  store.setState("openingBalance", 0);

  const root = document.createElement("div");
  document.body.appendChild(root);

  const component = new AnalysisComponent(root);
  activeComponents.push(component);
  return { root, component };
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

const typeBox = (root, typeName) =>
  Array.from(
    root.querySelectorAll(
      '#type-selector-container input[type="checkbox"][data-select-id]',
    ),
  ).find((box) => box.dataset.selectId === typeName);

const expansionBoxes = (root) =>
  Array.from(
    root.querySelectorAll(
      '#trip-type-expansion-list input[type="checkbox"][data-select-id]',
    ),
  );

afterEach(() => {
  for (const component of activeComponents) {
    component.destroy();
  }
  activeComponents.length = 0;

  store.setState("expenses", []);
  store.setState("tags", {
    "Trip/Event": [],
    Category: [],
    Type: [],
    TripTypeMap: {},
    TripStatusMap: {},
  });
  store.setState("openingBalance", 0);
  store.setState("error", null);

  document.body.innerHTML = "";
});

test("Shift-click in the Type filter list selects every visible trip of every type in the range", (t) => {
  const { root, component } = mountAnalysis();

  // One trip of Expedition is already selected, so its type is indeterminate.
  component.state.selectedTrips.add("Chamonix");
  component.updateTagSelectors();
  assert.equal(typeBox(root, "Expedition").indeterminate, true);
  assert.equal(typeBox(root, "Training").checked, false);

  t.mock.method(component, "generateChart", () => {});

  clickCheckbox(typeBox(root, "Expedition"));
  clickCheckbox(typeBox(root, "Training"), { shiftKey: true });

  assert.deepEqual([...component.state.selectedTrips].sort(), [
    "Alps",
    "Chamonix",
    "Snowdon",
  ]);

  // The re-render recomputes both type states from the trip selection.
  for (const box of [typeBox(root, "Expedition"), typeBox(root, "Training")]) {
    assert.equal(box.checked, true);
    assert.equal(box.indeterminate, false);
  }
});

test("handleTagFilterRange fans a Type range out once and refreshes once", (t) => {
  const { component } = mountAnalysis();

  const generateChart = t.mock.method(component, "generateChart", () => {});
  const updateTagSelectors = t.mock.method(component, "updateTagSelectors");

  component.handleTagFilterRange("Type", ["Expedition", "Training"], true);

  assert.deepEqual([...component.state.selectedTrips].sort(), [
    "Alps",
    "Chamonix",
    "Snowdon",
  ]);
  assert.equal(generateChart.mock.callCount(), 1);
  assert.equal(updateTagSelectors.mock.callCount(), 1);
});

test("handleTagFilterRange updates the matching selection set for Category and Trip/Event", (t) => {
  const { component } = mountAnalysis();
  t.mock.method(component, "generateChart", () => {});

  component.handleTagFilterRange("Category", ["Food", "Fuel"], true);
  assert.deepEqual([...component.state.selectedCategories].sort(), [
    "Food",
    "Fuel",
  ]);
  assert.equal(component.state.selectedTrips.size, 0);

  component.handleTagFilterRange("Trip/Event", ["Alps"], true);
  assert.deepEqual([...component.state.selectedTrips], ["Alps"]);
  assert.deepEqual([...component.state.selectedCategories].sort(), [
    "Food",
    "Fuel",
  ]);

  component.handleTagFilterRange("Category", ["Food"], false);
  assert.deepEqual([...component.state.selectedCategories], ["Fuel"]);
});

test("handleTripTypeExpansionRange updates the whole range, re-renders the list and generates the chart once", (t) => {
  const { root, component } = mountAnalysis();

  component.state.primaryGroup = "tripType";
  component.updateControls();
  assert.equal(expansionBoxes(root).length, 2);

  const generateChart = t.mock.method(component, "generateChart", () => {});

  component.handleTripTypeExpansionRange(["Expedition", "Training"], true);

  assert.deepEqual([...component.state.expandedTripTypes].sort(), [
    "Expedition",
    "Training",
  ]);
  assert.equal(generateChart.mock.callCount(), 1);
  assert.deepEqual(
    expansionBoxes(root).map((box) => box.checked),
    [true, true],
  );

  component.handleTripTypeExpansionRange(["Expedition", "Training"], false);

  assert.equal(component.state.expandedTripTypes.size, 0);
  assert.equal(generateChart.mock.callCount(), 2);
  assert.deepEqual(
    expansionBoxes(root).map((box) => box.checked),
    [false, false],
  );
});
