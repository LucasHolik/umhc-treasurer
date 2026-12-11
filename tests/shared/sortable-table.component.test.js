// tests/shared/sortable-table.component.test.js
//
// Tests for the shared table's selection behaviour: Shift ranges, modifier
// clicks, Select All, pruning and string row ids.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import SortableTable from "../../src/shared/sortable-table.component.js";

const activeTables = [];

const ROWS = [
  { row: 2, name: "Beta" },
  { row: 1, name: "Alpha" },
  { row: 3, name: "Gamma" },
];

/**
 * Mounts a table with selection enabled and records selection changes.
 * @param {Array<object>} [data]
 * @param {object} [config]
 */
const mountTable = (data = ROWS, config = {}) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const selectionChanges = [];
  const table = new SortableTable(container, {
    columns: [
      { key: "name", label: "Name", type: "text" },
      { key: "row", label: "Row", type: "number" },
    ],
    enableSelection: true,
    rowIdField: "row",
    onSelectionChange: (ids) => selectionChanges.push(ids),
    ...config,
  });
  table.update(data);
  activeTables.push(table);
  return { container, table, selectionChanges };
};

const rowCheckboxes = (container) =>
  Array.from(
    container.querySelectorAll('tbody input[type="checkbox"][data-select-id]'),
  );

const rowCheckboxById = (container, rowId) =>
  container.querySelector(
    `tbody input[type="checkbox"][data-select-id="${rowId}"]`,
  );

const headerCheckbox = (container) =>
  container.querySelector('thead input[type="checkbox"]');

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
  activeTables.forEach((table) => table.destroy());
  activeTables.length = 0;
  document.body.innerHTML = "";
});

test("Shift-click across sorted rows selects the visible range and fires onSelectionChange once", async () => {
  const { container, table, selectionChanges } = mountTable(ROWS, {
    initialSortField: "name",
    initialSortAsc: true,
  });

  assert.deepEqual(
    rowCheckboxes(container).map((checkbox) => checkbox.dataset.selectId),
    ["1", "2", "3"],
  );

  clickCheckbox(rowCheckboxById(container, "1"));

  // Sort descending, so the anchor row moves to the end of the visible list.
  const headers = container.querySelectorAll("thead th");
  headers[1].click();
  assert.deepEqual(
    rowCheckboxes(container).map((checkbox) => checkbox.dataset.selectId),
    ["3", "2", "1"],
  );

  let renders = 0;
  const originalRender = table.render.bind(table);
  table.render = () => {
    renders += 1;
    originalRender();
  };

  selectionChanges.length = 0;
  clickCheckbox(rowCheckboxById(container, "3"), { shiftKey: true });

  assert.equal(selectionChanges.length, 1);
  assert.deepEqual(table.getSelectedRows().sort(), ["1", "2", "3"]);
  assert.equal(renders, 0);

  await Promise.resolve();
  assert.ok(rowCheckboxes(container).every((checkbox) => checkbox.checked));
  assert.equal(headerCheckbox(container).checked, true);
});

test("Ctrl and Cmd clicks toggle one row and keep the others", () => {
  const { container, table, selectionChanges } = mountTable();

  clickCheckbox(rowCheckboxById(container, "1"));
  clickCheckbox(rowCheckboxById(container, "3"), { ctrlKey: true });

  assert.deepEqual(table.getSelectedRows().sort(), ["1", "3"]);

  clickCheckbox(rowCheckboxById(container, "1"), { metaKey: true });

  assert.deepEqual(table.getSelectedRows(), ["3"]);
  assert.equal(selectionChanges.length, 3);
  assert.deepEqual(selectionChanges[1], ["1", "3"]);
  assert.deepEqual(selectionChanges[2], ["3"]);
});

test("Select All selects every row, clears them and resets the anchor", () => {
  const { container, table } = mountTable();

  clickCheckbox(rowCheckboxById(container, "1"));

  headerCheckbox(container).click();
  assert.deepEqual(table.getSelectedRows().sort(), ["1", "2", "3"]);
  assert.equal(headerCheckbox(container).checked, true);

  headerCheckbox(container).click();
  assert.deepEqual(table.getSelectedRows(), []);
  assert.equal(headerCheckbox(container).checked, false);

  // With the anchor reset, a Shift click behaves like a plain click. If the
  // anchor had survived Select All, this would also select row 1.
  clickCheckbox(rowCheckboxById(container, "2"), { shiftKey: true });

  assert.deepEqual(table.getSelectedRows(), ["2"]);
});

test("update() prunes selections for rows that are gone and keeps string ids", () => {
  const { container, table, selectionChanges } = mountTable();

  clickCheckbox(rowCheckboxById(container, "1"));
  clickCheckbox(rowCheckboxById(container, "3"));

  selectionChanges.length = 0;
  table.update([{ row: 1, name: "Alpha" }]);

  assert.deepEqual(table.getSelectedRows(), ["1"]);
  assert.equal(selectionChanges.length, 1);
  assert.deepEqual(selectionChanges[0], ["1"]);

  // Numeric ids from an older caller are normalised before pruning.
  table.selectedRows = new Set([2]);
  table.update([{ row: 2, name: "Beta" }]);

  assert.deepEqual(table.getSelectedRows(), ["2"]);
});

test("getSelectedRows() returns string ids", () => {
  const { container, table } = mountTable();

  clickCheckbox(rowCheckboxById(container, "2"));

  assert.deepEqual(table.getSelectedRows(), ["2"]);
  assert.equal(typeof table.getSelectedRows()[0], "string");
});
