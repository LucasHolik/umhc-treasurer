import {
  formatCurrency,
  parseDate,
  formatDateForInput,
} from "../core/utils.js";
import { el, clear } from "../core/dom.js";
import { bindCheckboxRange } from "./checkbox-range.js";

function dateSortKey(val) {
  const d = parseDate(val);
  const ms = d && d.getTime();
  return Number.isFinite(ms)
    ? { key: ms, valid: true }
    : { key: 0, valid: false };
}

function numberSortKey(val) {
  if (typeof val === "number" && Number.isFinite(val)) {
    return { key: val, valid: true };
  }
  if (val === null || val === undefined || val === "") {
    return { key: 0, valid: false };
  }
  const parsed = parseFloat(String(val).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(parsed)
    ? { key: parsed, valid: true }
    : { key: 0, valid: false };
}

function stringSortKey(val) {
  const s = (val !== undefined && val !== null ? val : "")
    .toString()
    .toLowerCase();
  return { key: s, valid: true };
}

export default class SortableTable {
  /**
   * @param {HTMLElement} container
   * @param {Object} config
   * @param {Array} config.columns - Array of column definitions:
   *   {
   *     key: string,             // Property name in data object
   *     label: string,           // Header text
   *     type: string,            // 'text', 'number', 'currency', 'date', 'custom'
   *     sortable: boolean,       // Default true
   *     render: (row) => string, // Optional custom renderer
   *     sortValue: (row) => any, // Optional value extractor for sorting (used for 'custom' columns)
   *     sortType: string,        // Optional sort dispatch override ('number'|'currency'|'date'|'text'); use with 'custom' columns whose sortValue is numeric or a date
   *     class: string            // Optional CSS class (e.g., 'text-right')
   *   }
   *   Note: Elements with class 'no-sort' inside sortable headers will not trigger sorting.
   * @param {Function} config.onRowClick - (row, event) => void
   * @param {boolean} config.enableSelection - Default false
   * @param {Function} config.onSelectionChange - (selectedIds) => void
   * @param {string} config.rowIdField - Property name for row ID (default: 'id')
   * @param {string} config.initialSortField
   * @param {boolean} config.initialSortAsc
   */
  constructor(container, config) {
    this.container = container;
    this.columns = config.columns || [];
    this.onRowClick = config.onRowClick;
    this.enableSelection = config.enableSelection || false;
    this.onSelectionChange = config.onSelectionChange;
    this.rowIdField = config.rowIdField || "id";

    this.data = [];
    this.sortField = config.initialSortField || null;
    this.sortAsc =
      config.initialSortAsc !== undefined ? config.initialSortAsc : true;
    this.selectedRows = new Set();
  }

  update(data) {
    this.data = [...data];
    this.selectedRows = new Set(Array.from(this.selectedRows).map(String));

    // Remove selections for rows that no longer exist in the data
    const currentIds = new Set(
      this.data.map((item) => String(item[this.rowIdField])),
    );
    const initialSelectionSize = this.selectedRows.size;
    this.selectedRows.forEach((id) => {
      if (!currentIds.has(id)) {
        this.selectedRows.delete(id);
      }
    });

    if (
      initialSelectionSize !== this.selectedRows.size &&
      this.onSelectionChange
    ) {
      this.onSelectionChange(Array.from(this.selectedRows));
    }

    this.sortData();
    this.render();
  }

  render() {
    if (this.enableSelection && !this.checkboxRange) {
      this.checkboxRange = bindCheckboxRange(this.container, {
        onRange: (ids, checked) => this.handleRangeSelection(ids, checked),
      });
    }

    clear(this.container);
    const table = el("table", { className: "sortable-table section-table" });

    // THEAD
    const headerRow = el("tr");

    if (this.enableSelection) {
      const checkbox = el("input", {
        type: "checkbox",
        "aria-label": "Select all rows",
        onclick: (e) => e.stopPropagation(), // Prevent triggering header click if any
        onchange: (e) => this.handleSelectAll(e.target.checked),
      });

      // Check if all visible rows are selected
      const allSelected =
        this.data.length > 0 &&
        this.data.every((item) =>
          this.selectedRows.has(String(item[this.rowIdField])),
        );
      checkbox.checked = allSelected;

      headerRow.appendChild(el("th", { style: { width: "40px" } }, checkbox));
    }

    this.columns.forEach((col) => {
      const th = el(
        "th",
        {
          className: col.class || "",
        },
        col.label,
      );

      if (col.sortable !== false) {
        th.classList.add("sortable");
        th.setAttribute("tabindex", "0");
        th.setAttribute("role", "button");
        th.setAttribute("aria-label", `Sort by ${col.label}`);

        const sortHandler = (e) => {
          if (e.target.closest(".no-sort")) return;
          this.handleSort(col.key);
        };

        th.addEventListener("click", sortHandler);
        th.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            sortHandler(e);
          }
        });

        if (this.sortField === col.key) {
          th.appendChild(
            el("span", { className: "sort-icon" }, this.sortAsc ? " ▲" : " ▼"),
          );
        }
      }
      headerRow.appendChild(th);
    });

    table.appendChild(el("thead", {}, headerRow));

    // TBODY
    const tbody = el("tbody");
    if (this.data.length === 0) {
      const colspan = this.columns.length + (this.enableSelection ? 1 : 0);
      tbody.appendChild(
        el(
          "tr",
          {},
          el(
            "td",
            {
              colSpan: colspan,
              style: { textAlign: "center", color: "#aaa" },
            },
            "No data available",
          ),
        ),
      );
    } else {
      this.data.forEach((item) => {
        const row = el("tr");
        if (this.onRowClick && !this.enableSelection) {
          row.style.cursor = "pointer";
          row.onclick = (e) => this.onRowClick(item, e);
        }

        if (this.enableSelection) {
          const rowId = String(item[this.rowIdField]);
          const checkbox = el("input", {
            type: "checkbox",
            "aria-label": "Select row",
            "data-select-id": rowId,
            checked: this.selectedRows.has(rowId),
            onchange: (e) => this.handleRowSelect(rowId, e.target.checked),
            onclick: (e) => e.stopPropagation(),
          });

          row.appendChild(el("td", {}, checkbox));

          row.style.cursor = "pointer";
          row.setAttribute("tabindex", "0");

          const toggleRow = (e) => {
            const newState = !this.selectedRows.has(rowId);
            checkbox.checked = newState;
            this.handleRowSelect(rowId, newState);

            if (this.onRowClick) {
              this.onRowClick(item, e);
            }
          };

          row.onclick = (e) => {
            if (e.target.type === "checkbox") return;
            toggleRow(e);
          };

          row.onkeydown = (e) => {
            if (e.key === "Enter" || e.key === " ") {
              if (e.target.type === "checkbox") return;
              e.preventDefault();
              toggleRow(e);
            }
          };
        }

        this.columns.forEach((col) => {
          const td = el("td", { className: col.class || "" });

          if (col.render) {
            const rendered = col.render(item);
            if (rendered instanceof Node) {
              td.appendChild(rendered);
            } else {
              td.textContent = String(rendered);
            }
          } else {
            let val = item[col.key];
            if (col.type === "currency") {
              val = formatCurrency(val);
            } else if (col.type === "date") {
              val = val instanceof Date ? formatDateForInput(val) : val;
            }
            td.textContent = val !== undefined && val !== null ? val : "";
          }
          row.appendChild(td);
        });
        tbody.appendChild(row);
      });
    }
    table.appendChild(tbody);
    this.container.appendChild(table);
  }

  handleSort(key) {
    if (this.sortField === key) {
      this.sortAsc = !this.sortAsc;
    } else {
      this.sortField = key;
      this.sortAsc = true;
    }
    this.sortData();
    this.render();
  }

  sortData() {
    if (!this.sortField) return;

    const colDef = this.columns.find((c) => c.key === this.sortField);
    const getRaw = (row) =>
      colDef && colDef.sortValue ? colDef.sortValue(row) : row[this.sortField];

    const sortType = colDef && (colDef.sortType || colDef.type);
    let keyFor;
    if (sortType === "date") {
      keyFor = dateSortKey;
    } else if (sortType === "number" || sortType === "currency") {
      keyFor = numberSortKey;
    } else {
      keyFor = stringSortKey;
    }

    const valid = [];
    const invalid = [];
    for (const row of this.data) {
      const { key, valid: isValid } = keyFor(getRaw(row));
      (isValid ? valid : invalid).push({ row, key });
    }

    const dir = this.sortAsc ? 1 : -1;
    valid.sort((a, b) => {
      if (a.key < b.key) return -1 * dir;
      if (a.key > b.key) return 1 * dir;
      return 0;
    });

    this.data = valid.map((e) => e.row).concat(invalid.map((e) => e.row));
  }

  handleSelectAll(checked) {
    if (checked) {
      this.data.forEach((item) =>
        this.selectedRows.add(String(item[this.rowIdField])),
      );
    } else {
      this.selectedRows.clear();
    }
    if (this.checkboxRange) this.checkboxRange.resetAnchor();
    if (this.onSelectionChange)
      this.onSelectionChange(Array.from(this.selectedRows));
    this.render();
  }

  handleRowSelect(id, checked) {
    const rowId = String(id);

    // A Shift+click already applied the range and reported it, then the
    // browser's native toggle delivered its own change event. Skip the second
    // report when this row is already in the state the checkbox asks for, so a
    // range action still notifies once.
    if (this.selectedRows.has(rowId) === Boolean(checked)) return;

    if (checked) this.selectedRows.add(rowId);
    else this.selectedRows.delete(rowId);
    if (this.onSelectionChange)
      this.onSelectionChange(Array.from(this.selectedRows));

    // Update header checkbox state
    const headerCheckbox = this.container.querySelector(
      'thead input[type="checkbox"]',
    );
    if (headerCheckbox) {
      headerCheckbox.checked =
        this.data.length > 0 &&
        this.data.every((item) =>
          this.selectedRows.has(String(item[this.rowIdField])),
        );
    }
  }

  /**
   * Applies a Shift+click range to the selection, reports it once, and syncs
   * the visible checkboxes without re-rendering the table.
   * @param {string[]} ids
   * @param {boolean} checked
   */
  handleRangeSelection(ids, checked) {
    ids.forEach((id) => {
      const rowId = String(id);
      if (checked) this.selectedRows.add(rowId);
      else this.selectedRows.delete(rowId);
    });

    if (this.onSelectionChange) {
      this.onSelectionChange(Array.from(this.selectedRows));
    }

    this.container
      .querySelectorAll('tbody input[type="checkbox"][data-select-id]')
      .forEach((checkbox) => {
        checkbox.checked = this.selectedRows.has(checkbox.dataset.selectId);
      });

    const headerCheckbox = this.container.querySelector(
      'thead input[type="checkbox"]',
    );
    if (headerCheckbox) {
      headerCheckbox.checked =
        this.data.length > 0 &&
        this.data.every((item) =>
          this.selectedRows.has(String(item[this.rowIdField])),
        );
    }
  }

  getSelectedRows() {
    return Array.from(this.selectedRows).map(String);
  }

  clearSelection() {
    this.selectedRows.clear();
    if (this.checkboxRange) this.checkboxRange.resetAnchor();
    if (this.onSelectionChange) {
      this.onSelectionChange(Array.from(this.selectedRows));
    }
    this.render();
  }

  destroy() {
    if (this.checkboxRange) {
      this.checkboxRange.destroy();
      this.checkboxRange = null;
    }
    clear(this.container);
    this.data = [];
    this.columns = [];
    this.selectedRows.clear();
  }
}
