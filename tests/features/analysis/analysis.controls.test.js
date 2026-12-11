// tests/features/analysis/analysis.controls.test.js
//
// Tests for Shift+click range selection in the trip-type expansion list. The
// full AnalysisControls class is mounted (it has no store or API dependency)
// and its public renderTripTypeExpansionList method fills the list.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import AnalysisControls from "../../../src/features/analysis/analysis.controls.js";

const activeControls = [];

const mountControls = () => {
  const calls = [];
  const toggles = [];
  const element = document.createElement("div");
  document.body.appendChild(element);

  const controls = new AnalysisControls(element, {
    onTripTypeExpansionToggle: (type, checked) =>
      toggles.push({ type, checked }),
    onTripTypeExpansionRange: (types, checked) =>
      calls.push({ types, checked }),
  });
  activeControls.push(controls);
  return { element, controls, calls, toggles };
};

const listBoxes = (element) =>
  Array.from(
    element.querySelectorAll(
      '#trip-type-expansion-list input[type="checkbox"][data-select-id]',
    ),
  );

const listBox = (element, type) =>
  listBoxes(element).find((box) => box.dataset.selectId === type);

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
  activeControls.forEach((controls) => controls.destroy());
  activeControls.length = 0;
  document.body.innerHTML = "";
});

test("every trip-type expansion input opts into range selection", () => {
  const { element, controls } = mountControls();
  controls.renderTripTypeExpansionList(
    ["Training", "Expedition", "Social"],
    new Set(["Expedition"]),
    () => {},
  );

  assert.deepEqual(
    listBoxes(element).map((box) => box.dataset.selectId),
    ["Expedition", "Social", "Training"],
  );
  assert.equal(
    element.querySelectorAll(
      '#trip-type-expansion-list input[type="checkbox"]:not([data-select-id])',
    ).length,
    0,
  );
});

test("Shift+click reports the inclusive expansion range and leaves the single toggle alone", () => {
  const { element, controls, calls, toggles } = mountControls();
  controls.renderTripTypeExpansionList(
    ["Training", "Expedition", "Social"],
    new Set(),
    (type, checked) => toggles.push({ type, checked }),
  );

  clickCheckbox(listBox(element, "Social"));
  assert.equal(calls.length, 0);
  // A plain click still reaches the unchanged single-toggle callback.
  assert.deepEqual(toggles, [{ type: "Social", checked: true }]);

  clickCheckbox(listBox(element, "Training"), { shiftKey: true });

  assert.deepEqual(calls, [{ types: ["Social", "Training"], checked: true }]);
});

test("a Shift+click on a checked box reports an unchecked range", () => {
  const { element, controls, calls } = mountControls();
  controls.renderTripTypeExpansionList(
    ["Training", "Expedition", "Social"],
    new Set(["Expedition", "Social", "Training"]),
    () => {},
  );

  clickCheckbox(listBox(element, "Social"));
  clickCheckbox(listBox(element, "Training"), { shiftKey: true });

  assert.deepEqual(calls, [{ types: ["Social", "Training"], checked: false }]);
});

test("destroy() removes the expansion range listener", () => {
  const { element, controls, calls } = mountControls();
  controls.renderTripTypeExpansionList(
    ["Training", "Expedition", "Social"],
    new Set(),
    () => {},
  );

  controls.destroy();

  clickCheckbox(listBox(element, "Social"));
  clickCheckbox(listBox(element, "Training"), { shiftKey: true });

  assert.equal(calls.length, 0);
});
