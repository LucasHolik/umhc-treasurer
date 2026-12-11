// tests/shared/checkbox-range.test.js
//
// Tests for the shared Shift+click range binder: anchors, DOM order, disabled
// boxes, Select All boxes and listener cleanup.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { bindCheckboxRange } from "../../src/shared/checkbox-range.js";

let activeBinders = [];
let activeContainers = [];

/**
 * Builds a group of checkboxes in one container.
 * @param {Array<{ id?: string, checked?: boolean, disabled?: boolean }>} spec
 * @returns {HTMLElement}
 */
const createGroup = (spec) => {
  const container = document.createElement("div");
  spec.forEach((entry) => {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    if (entry.id !== undefined) checkbox.dataset.selectId = entry.id;
    checkbox.checked = Boolean(entry.checked);
    checkbox.disabled = Boolean(entry.disabled);
    container.appendChild(checkbox);
  });
  document.body.appendChild(container);
  activeContainers.push(container);
  return container;
};

/**
 * Binds a range handler and records its calls.
 * @param {HTMLElement} container
 */
const mountGroup = (container) => {
  const calls = [];
  const binder = bindCheckboxRange(container, {
    onRange: (ids, checked) => calls.push({ ids, checked }),
  });
  activeBinders.push(binder);
  return { calls, binder };
};

const groupCheckboxes = (container) =>
  Array.from(container.querySelectorAll('input[type="checkbox"]'));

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
  activeBinders.forEach((binder) => binder.destroy());
  activeBinders = [];
  activeContainers.forEach((container) => container.remove());
  activeContainers = [];
  document.body.innerHTML = "";
});

test("plain, Ctrl and Cmd clicks only move the anchor and never call onRange", () => {
  const container = createGroup([
    { id: "a" },
    { id: "b" },
    { id: "c" },
    { id: "d" },
  ]);
  const { calls } = mountGroup(container);
  const [a, b, c, d] = groupCheckboxes(container);

  clickCheckbox(a);
  assert.equal(calls.length, 0);

  clickCheckbox(c, { ctrlKey: true });
  assert.equal(calls.length, 0);

  clickCheckbox(d, { shiftKey: true });
  assert.deepEqual(calls, [{ ids: ["c", "d"], checked: true }]);

  clickCheckbox(a, { metaKey: true });
  assert.equal(calls.length, 1);

  clickCheckbox(b, { shiftKey: true });
  assert.deepEqual(calls.at(-1), { ids: ["a", "b"], checked: true });
});

test("Shift+click calls onRange with the inclusive range in DOM order", () => {
  const container = createGroup([
    { id: "a" },
    { id: "b" },
    { id: "c" },
    { id: "d" },
  ]);
  const { calls } = mountGroup(container);
  const [a, , c] = groupCheckboxes(container);

  clickCheckbox(c);
  clickCheckbox(a, { shiftKey: true });

  assert.deepEqual(calls, [{ ids: ["a", "b", "c"], checked: true }]);

  clickCheckbox(a);
  clickCheckbox(c, { shiftKey: true });

  assert.deepEqual(calls.at(-1), { ids: ["a", "b", "c"], checked: false });
});

test("Shift+click applies the clicked box's new state, so a checked box unchecks the range", () => {
  const container = createGroup([{ id: "a" }, { id: "b" }, { id: "c" }]);
  const { calls } = mountGroup(container);
  const [a, b, c] = groupCheckboxes(container);

  clickCheckbox(a);
  clickCheckbox(c, { shiftKey: true });

  assert.deepEqual(calls.at(-1), { ids: ["a", "b", "c"], checked: true });

  a.checked = true;
  b.checked = true;
  c.checked = true;
  clickCheckbox(c, { shiftKey: true });

  assert.deepEqual(calls.at(-1), { ids: ["a", "b", "c"], checked: false });
});

test("the anchor stays at the first click across repeated Shift clicks", () => {
  const container = createGroup([
    { id: "a" },
    { id: "b" },
    { id: "c" },
    { id: "d" },
  ]);
  const { calls } = mountGroup(container);
  const [a, b, c, d] = groupCheckboxes(container);

  clickCheckbox(a);
  clickCheckbox(c, { shiftKey: true });
  clickCheckbox(d, { shiftKey: true });
  clickCheckbox(b, { shiftKey: true });

  assert.deepEqual(
    calls.map((call) => call.ids),
    [
      ["a", "b", "c"],
      ["a", "b", "c", "d"],
      ["a", "b"],
    ],
  );
});

test("Shift+click without an anchor or with an anchor no longer in the DOM behaves like a plain click", () => {
  const container = createGroup([
    { id: "a" },
    { id: "b" },
    { id: "c" },
    { id: "d" },
  ]);
  const { calls } = mountGroup(container);
  const [, b, , d] = groupCheckboxes(container);

  clickCheckbox(b, { shiftKey: true });
  assert.equal(calls.length, 0);

  clickCheckbox(d, { shiftKey: true });
  assert.deepEqual(calls, [{ ids: ["b", "c", "d"], checked: true }]);

  const removedContainer = createGroup([
    { id: "a" },
    { id: "b" },
    { id: "c" },
    { id: "d" },
  ]);
  const removedGroup = mountGroup(removedContainer);
  const [removedA, removedB, removedC, removedD] =
    groupCheckboxes(removedContainer);

  clickCheckbox(removedA);
  removedA.remove();

  clickCheckbox(removedC, { shiftKey: true });
  assert.equal(removedGroup.calls.length, 0);

  clickCheckbox(removedD, { shiftKey: true });
  assert.deepEqual(removedGroup.calls, [{ ids: ["c", "d"], checked: true }]);
  assert.equal(removedB.checked, false);
});

test("disabled boxes are omitted from a range and cannot be an anchor or a target", () => {
  const container = createGroup([
    { id: "a" },
    { id: "b", disabled: true },
    { id: "c" },
    { id: "d" },
  ]);
  const { calls } = mountGroup(container);
  const [a, , , d] = groupCheckboxes(container);

  clickCheckbox(a);
  clickCheckbox(d, { shiftKey: true });

  assert.deepEqual(calls, [{ ids: ["a", "c", "d"], checked: true }]);

  const targetContainer = createGroup([
    { id: "a" },
    { id: "b", disabled: true },
    { id: "c" },
    { id: "d" },
  ]);
  const targetGroup = mountGroup(targetContainer);
  const [, disabledB, targetC, targetD] = groupCheckboxes(targetContainer);

  clickCheckbox(disabledB, { shiftKey: true });
  assert.equal(targetGroup.calls.length, 0);

  clickCheckbox(targetC, { shiftKey: true });
  assert.equal(targetGroup.calls.length, 0);

  clickCheckbox(targetD, { shiftKey: true });
  assert.deepEqual(targetGroup.calls, [{ ids: ["c", "d"], checked: true }]);
});

test("a checkbox without data-select-id resets the anchor and is ignored", () => {
  const container = createGroup([{ id: "a" }, {}, { id: "b" }, { id: "c" }]);
  const { calls } = mountGroup(container);
  const [a, selectAll, b, c] = groupCheckboxes(container);

  clickCheckbox(a);
  clickCheckbox(selectAll);

  assert.equal(calls.length, 0);
  assert.equal(selectAll.checked, true);

  // No anchor, so this behaves like a plain click and sets the anchor.
  clickCheckbox(b, { shiftKey: true });
  assert.equal(calls.length, 0);

  clickCheckbox(c, { shiftKey: true });
  assert.deepEqual(calls, [{ ids: ["b", "c"], checked: true }]);

  clickCheckbox(a);
  const shiftSelectAll = clickCheckbox(selectAll, { shiftKey: true });

  assert.equal(shiftSelectAll.defaultPrevented, false);
  assert.equal(calls.length, 1);

  clickCheckbox(b, { shiftKey: true });
  assert.equal(calls.length, 1);

  a.checked = true;
  b.checked = true;
  c.checked = true;
  clickCheckbox(c, { shiftKey: true });
  assert.deepEqual(calls.at(-1), { ids: ["b", "c"], checked: false });
});

test("resetAnchor() clears the anchor and destroy() removes the listener", () => {
  const container = createGroup([{ id: "a" }, { id: "b" }, { id: "c" }]);
  const { calls, binder } = mountGroup(container);
  const [a, b, c] = groupCheckboxes(container);

  clickCheckbox(a);
  binder.resetAnchor();
  clickCheckbox(c, { shiftKey: true });

  assert.equal(calls.length, 0);

  clickCheckbox(b, { shiftKey: true });
  assert.deepEqual(calls, [{ ids: ["b", "c"], checked: true }]);

  binder.destroy();
  clickCheckbox(a, { shiftKey: true });

  assert.equal(calls.length, 1);
});

test("a Shift+click does not cancel the native click and leaves the clicked box checked", async () => {
  const container = createGroup([{ id: "a" }, { id: "b" }]);
  mountGroup(container);
  const [a, b] = groupCheckboxes(container);

  clickCheckbox(a);
  const event = clickCheckbox(b, { shiftKey: true });

  assert.equal(event.defaultPrevented, false);
  assert.equal(b.checked, true);

  // One macrotask later nothing has restored the pre-click state.
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(b.checked, true);
});

test("the clicked box is checked immediately after a Shift+click", () => {
  const container = createGroup([{ id: "a" }, { id: "b" }, { id: "c" }]);
  mountGroup(container);
  const [a, b, c] = groupCheckboxes(container);

  clickCheckbox(a);
  clickCheckbox(c, { shiftKey: true });

  // No microtask is awaited: the native toggle has already applied.
  assert.equal(c.checked, true);

  a.checked = true;
  b.checked = true;
  c.checked = true;
  clickCheckbox(c, { shiftKey: true });

  assert.equal(c.checked, false);
});

test("clicking the first box then Shift+clicking the third selects all three and checks the third", () => {
  const container = createGroup([{ id: "a" }, { id: "b" }, { id: "c" }]);
  const { calls } = mountGroup(container);
  const [a, b, c] = groupCheckboxes(container);

  clickCheckbox(a);
  const event = clickCheckbox(c, { shiftKey: true });

  assert.equal(event.defaultPrevented, false);
  assert.deepEqual(calls, [{ ids: ["a", "b", "c"], checked: true }]);
  assert.equal(c.checked, true);
});
