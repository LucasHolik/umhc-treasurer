// src/features/tags/tags.filters.js
//
// Responsive filter bar for the Tags screen: Status checkboxes, multi-select
// Committee Year checkboxes, the Current year toggle, Reset filters, and an
// in-app explanation modal. Supports Shift+click range selection (D-023) and
// preserves range anchors and mobile disclosure state across re-renders (E-092).

import { el, replace, clear } from "../../core/dom.js";
import { sanitizeForId } from "../../core/utils.js";
import { TRIP_STATUSES, getTripStatusStyle } from "../../core/trip-status.js";
import {
  NO_COMMITTEE_YEAR,
  formatCommitteeYearLabel,
} from "../../core/committee-year.js";
import { bindCheckboxRange } from "../../shared/checkbox-range.js";
import MobileDisclosureComponent from "../../shared/mobile-disclosure.component.js";
import ModalComponent from "../../shared/modal.component.js";

const toArray = (value) => {
  if (Array.isArray(value)) return value;
  if (
    value &&
    typeof value !== "string" &&
    typeof value[Symbol.iterator] === "function"
  ) {
    return [...value];
  }
  return null;
};

const normaliseRenderState = (options = {}) => {
  const safe = options && typeof options === "object" ? options : {};

  const rawAvailable = toArray(safe.availableYears) || [];
  const availableYears = [];
  const availableSet = new Set();
  rawAvailable.forEach((year) => {
    if (typeof year === "string" && year !== "" && !availableSet.has(year)) {
      availableSet.add(year);
      availableYears.push(year);
    }
  });

  let statuses;
  if (safe.statuses == null) {
    statuses = [...TRIP_STATUSES];
  } else {
    const rawStatuses = toArray(safe.statuses);
    if (rawStatuses === null) {
      statuses = [...TRIP_STATUSES];
    } else {
      const statusSet = new Set(rawStatuses);
      statuses = TRIP_STATUSES.filter((status) => statusSet.has(status));
    }
  }

  let years = null;
  if (safe.years !== null && safe.years !== undefined) {
    const rawYears = toArray(safe.years);
    if (rawYears !== null) {
      const yearSet = new Set(rawYears);
      if (availableYears.length > 0) {
        const reconciled = availableYears.filter((year) => yearSet.has(year));
        years = reconciled.length === availableYears.length ? null : reconciled;
      } else {
        years = [...yearSet].filter(
          (year) => typeof year === "string" && year !== "",
        );
      }
    }
  }

  const currentYear =
    typeof safe.currentYear === "string" && safe.currentYear !== ""
      ? safe.currentYear
      : null;

  const derivedActive =
    statuses.length < TRIP_STATUSES.length || years !== null;
  const isFilterActive =
    safe.isFilterActive !== undefined
      ? Boolean(safe.isFilterActive)
      : derivedActive;

  return {
    statuses,
    years,
    availableYears,
    currentYear,
    isFilterActive,
    isMobile: Boolean(safe.isMobile),
  };
};

const isCurrentYearSelected = (years, currentYear) =>
  Boolean(currentYear) &&
  Array.isArray(years) &&
  years.length === 1 &&
  years[0] === currentYear;

/**
 * Builds compact summary items describing the active status and committee-year
 * filters, suitable for `createCompactSummaryRow` and `MobileDisclosureComponent`.
 *
 * @param {Object} [options]
 * @param {Iterable<string>} [options.statuses]
 * @param {Iterable<string>|null} [options.years]
 * @param {Iterable<string>} [options.availableYears]
 * @param {string|null} [options.currentYear]
 * @param {boolean} [options.includeDefault=true] - When true, returns a muted
 *   "All statuses & years" pill if no status or year filter is narrowed.
 * @returns {Array<{ label: string, tone?: string }>}
 */
export const buildTagFilterSummaryItems = ({
  statuses,
  years,
  availableYears,
  currentYear,
  includeDefault = true,
} = {}) => {
  const state = normaliseRenderState({
    statuses,
    years,
    availableYears,
    currentYear,
  });

  const items = [];
  const allStatusesSelected = state.statuses.length === TRIP_STATUSES.length;
  const allYearsSelected = state.years === null;

  if (allStatusesSelected && allYearsSelected) {
    return includeDefault
      ? [{ label: "All statuses & years", tone: "muted" }]
      : [];
  }

  if (!allYearsSelected) {
    if (isCurrentYearSelected(state.years, state.currentYear)) {
      items.push({ label: `Current year: ${state.currentYear}` });
    } else if (state.years.length === 0) {
      items.push({ label: "No years selected" });
    } else if (state.years.length === 1) {
      items.push({
        label: `Year: ${formatCommitteeYearLabel(state.years[0])}`,
      });
    } else if (state.years.length === 2) {
      items.push({
        label: `Years: ${state.years.map(formatCommitteeYearLabel).join(", ")}`,
      });
    } else {
      items.push({ label: `${state.years.length} years` });
    }
  }

  if (!allStatusesSelected) {
    if (state.statuses.length === 0) {
      items.push({ label: "No statuses selected" });
    } else if (state.statuses.length <= 2) {
      items.push({ label: state.statuses.join(", ") });
    } else {
      items.push({
        label: `${state.statuses.length} of ${TRIP_STATUSES.length} statuses`,
      });
    }
  }

  return items;
};

const createHelpModalBody = () =>
  el(
    "div",
    { className: "tags-filter-help-modal" },
    el(
      "ul",
      { className: "tags-filter-help-list" },
      el(
        "li",
        {},
        el("strong", {}, "Committee years: "),
        "Consecutive year pairs (N/N+1, such as 25/26 or 26/27) are detected automatically from each Trip Type's name. If a Trip/Event has no Trip Type, or its Trip Type has no year, its own name is checked instead; otherwise it is grouped under No year.",
      ),
      el(
        "li",
        {},
        el("strong", {}, "Current year: "),
        "Selects the latest detected N/N+1 committee year across your tags. Click it again to show all years.",
      ),
      el(
        "li",
        {},
        el("strong", {}, "Trip Type totals: "),
        "Trip Types sum only Trip/Events matching the active filters, and empty Trip Types with zero matching transactions are hidden outside Edit Mode while any filter is active.",
      ),
      el(
        "li",
        {},
        el("strong", {}, "Unsaved edits: "),
        "Unsaved status or Type edits stay in their saved filter group until Save Changes is clicked, so rows do not vanish while you edit them.",
      ),
    ),
    el(
      "p",
      { className: "tags-filter-help-tip" },
      "Tip: hold Shift and click a checkbox to select or clear a range of statuses or committee years.",
    ),
  );

export default class TagsFilters {
  static _instanceCounter = 0;

  /**
   * @param {HTMLElement} element - Container element to render the filter bar into.
   * @param {Object} [callbacks]
   * @param {(statuses: string[]) => void} [callbacks.onStatusChange]
   * @param {(years: string[]|null) => void} [callbacks.onYearsChange]
   * @param {() => void} [callbacks.onCurrentYearToggle]
   * @param {() => void} [callbacks.onReset]
   */
  constructor(element, callbacks = {}) {
    this.element = element;
    this.callbacks = callbacks || {};
    this._instanceId = ++TagsFilters._instanceCounter;

    this.modal = new ModalComponent();
    this._helpModalOpen = false;
    this._activeHelpBody = null;
    this._destroyed = false;

    this.disclosure = null;
    this.mobileExpanded = false;

    this.statusRangeBinder = null;
    this.yearRangeBinder = null;
    this._statusClearListener = null;
    this._yearClearListener = null;
    this._suppressedStatusIds = null;
    this._suppressedYearIds = null;

    this._root = null;
    this._layoutMode = null;
    this.statusGroupEl = null;
    this.yearGroupEl = null;
    this.actionsEl = null;
    this.mobileFooterEl = null;

    this._state = normaliseRenderState();
  }

  /**
   * Renders or updates the filter bar for the given state.
   *
   * Reuses the status/year group containers and mobile disclosure when staying
   * in the same layout mode so range anchors (E-092) and disclosure open state
   * survive re-renders.
   *
   * @param {Object} [state]
   * @param {string[]} [state.statuses]
   * @param {string[]|null} [state.years]
   * @param {string[]} [state.availableYears]
   * @param {string|null} [state.currentYear]
   * @param {boolean} [state.isFilterActive]
   * @param {boolean} [state.isMobile]
   */
  render(state = {}) {
    if (!this.element) return;

    this._state = normaliseRenderState(state);
    const desiredMode = this._state.isMobile ? "mobile" : "desktop";
    const needsShell =
      !this._root ||
      this._layoutMode !== desiredMode ||
      !this.element.contains(this._root);

    if (needsShell) {
      this._buildShell(desiredMode);
    }

    this._renderStatusCheckboxes();
    this._renderYearCheckboxes();

    if (desiredMode === "mobile") {
      this._updateMobileShell();
    } else {
      this._renderDesktopActions();
    }
  }

  _buildShell(mode) {
    this._teardownUi();

    const statusLabelId = `tags-filter-status-label-${this._instanceId}`;
    const yearLabelId = `tags-filter-year-label-${this._instanceId}`;

    this.statusGroupEl = el("div", {
      className: "tags-filter-options",
      role: "group",
      "aria-labelledby": statusLabelId,
      dataset: { filterGroup: "status" },
    });

    this.yearGroupEl = el("div", {
      className: "tags-filter-options",
      role: "group",
      "aria-labelledby": yearLabelId,
      dataset: { filterGroup: "year" },
    });

    const statusSection = el(
      "div",
      { className: "tags-filter-group tags-filter-group--status" },
      el(
        "span",
        { id: statusLabelId, className: "tags-filter-group__label" },
        "Status",
      ),
      this.statusGroupEl,
    );

    const yearSection = el(
      "div",
      { className: "tags-filter-group tags-filter-group--year" },
      el(
        "span",
        { id: yearLabelId, className: "tags-filter-group__label" },
        "Committee Year",
      ),
      this.yearGroupEl,
    );

    this._attachRangeBinders();

    if (mode === "mobile") {
      this.mobileFooterEl = el("div", {
        className: "tags-filters-mobile-footer",
      });

      const bodyContent = el(
        "div",
        { className: "tags-filters-mobile-body" },
        statusSection,
        yearSection,
        this.mobileFooterEl,
      );

      const disclosureMount = el("div", {
        className: "tags-filters-disclosure-mount",
      });

      this._root = el(
        "div",
        { className: "tags-filters tags-filters--mobile" },
        disclosureMount,
      );
      replace(this.element, this._root);

      this.disclosure = new MobileDisclosureComponent(disclosureMount, {
        title: "Filters",
        summary: { items: buildTagFilterSummaryItems(this._state) },
        expanded: this.mobileExpanded,
        collapseMode: "mobile",
        className: "tags-filters-disclosure",
        bodyClassName: "tags-filters-disclosure__body",
        actionsClassName: "tags-filters-disclosure__actions",
        actionsChildren: [this._createCurrentYearButton()],
        bodyChildren: [bodyContent],
        onToggle: (expanded) => {
          this.mobileExpanded = expanded;
        },
      });
    } else {
      this.actionsEl = el("div", { className: "tags-filter-actions" });

      this._root = el(
        "div",
        { className: "tags-filters tags-filters--desktop" },
        el(
          "div",
          { className: "tags-filter-groups" },
          statusSection,
          yearSection,
        ),
        this.actionsEl,
      );
      replace(this.element, this._root);
    }

    this._layoutMode = mode;
  }

  _attachRangeBinders() {
    // Clear any stale range-suppression set before bindCheckboxRange inspects a
    // new click, so a synthetic click without a trailing change event never
    // suppresses the following click.
    this._statusClearListener = () => {
      this._suppressedStatusIds = null;
    };
    this.statusGroupEl.addEventListener(
      "click",
      this._statusClearListener,
      true,
    );
    this.statusRangeBinder = bindCheckboxRange(this.statusGroupEl, {
      onRange: (ids, checked) => this._handleStatusRange(ids, checked),
    });

    this._yearClearListener = () => {
      this._suppressedYearIds = null;
    };
    this.yearGroupEl.addEventListener("click", this._yearClearListener, true);
    this.yearRangeBinder = bindCheckboxRange(this.yearGroupEl, {
      onRange: (ids, checked) => this._handleYearRange(ids, checked),
    });
  }

  _renderStatusCheckboxes() {
    if (!this.statusGroupEl) return;
    const selectedSet = new Set(this._state.statuses);

    const pills = TRIP_STATUSES.map((status) => {
      const style = getTripStatusStyle(status);
      const isChecked = selectedSet.has(status);
      const uid = `tags-filter-status-${this._instanceId}-${sanitizeForId(status)}`;

      const checkbox = el("input", {
        type: "checkbox",
        id: uid,
        value: status,
        className: "tags-filter-checkbox",
        dataset: { selectId: status },
        onchange: (e) =>
          this._handleStatusSingleChange(status, e.target.checked),
      });
      checkbox.checked = isChecked;

      return el(
        "label",
        {
          for: uid,
          className: [
            "tags-filter-pill",
            "tags-filter-pill--status",
            isChecked ? "tags-filter-pill--checked" : "",
          ]
            .filter(Boolean)
            .join(" "),
        },
        checkbox,
        el(
          "span",
          {
            className: "tags-filter-status-icon",
            "aria-hidden": "true",
            style: { color: style.color },
          },
          style.icon,
        ),
        el("span", { className: "tags-filter-pill__label" }, style.label),
      );
    });

    replace(this.statusGroupEl, ...pills);
  }

  _renderYearCheckboxes() {
    if (!this.yearGroupEl) return;

    const { availableYears, years } = this._state;
    if (availableYears.length === 0) {
      replace(
        this.yearGroupEl,
        el(
          "span",
          { className: "tags-filter-empty", role: "status" },
          "No committee years available yet",
        ),
      );
      return;
    }

    const selectedSet = years === null ? null : new Set(years);

    const pills = availableYears.map((year, index) => {
      const isChecked = selectedSet === null || selectedSet.has(year);
      const uid = `tags-filter-year-${this._instanceId}-${sanitizeForId(year)}-${index}`;
      const labelText = formatCommitteeYearLabel(year);

      const checkbox = el("input", {
        type: "checkbox",
        id: uid,
        value: year,
        className: "tags-filter-checkbox",
        dataset: { selectId: year },
        onchange: (e) => this._handleYearSingleChange(year, e.target.checked),
      });
      checkbox.checked = isChecked;

      return el(
        "label",
        {
          for: uid,
          className: [
            "tags-filter-pill",
            "tags-filter-pill--year",
            year === NO_COMMITTEE_YEAR ? "tags-filter-pill--no-year" : "",
            isChecked ? "tags-filter-pill--checked" : "",
          ]
            .filter(Boolean)
            .join(" "),
        },
        checkbox,
        el("span", { className: "tags-filter-pill__label" }, labelText),
      );
    });

    replace(this.yearGroupEl, ...pills);
  }

  _createCurrentYearButton() {
    const { currentYear, years } = this._state;
    const isPressed = isCurrentYearSelected(years, currentYear);
    const hasCurrentYear = Boolean(currentYear);

    const label = hasCurrentYear
      ? `Current year (${currentYear})`
      : "Current year";
    const title = !hasCurrentYear
      ? "No committee year (N/N+1) was detected in any tag name"
      : isPressed
        ? "Show all committee years"
        : `Filter to committee year ${currentYear}`;

    return el(
      "button",
      {
        type: "button",
        className: [
          "secondary-btn",
          "tags-filter-btn",
          "tags-filter-btn--current-year",
          isPressed ? "is-active" : "",
        ]
          .filter(Boolean)
          .join(" "),
        dataset: { action: "current-year" },
        "aria-pressed": String(isPressed),
        disabled: !hasCurrentYear,
        title,
        onclick: () => {
          if (!hasCurrentYear) return;
          if (this.yearRangeBinder) this.yearRangeBinder.resetAnchor();
          if (typeof this.callbacks.onCurrentYearToggle === "function") {
            this.callbacks.onCurrentYearToggle();
          }
        },
      },
      label,
    );
  }

  _createResetButton() {
    if (!this._state.isFilterActive) return null;

    return el(
      "button",
      {
        type: "button",
        className: "secondary-btn tags-filter-btn tags-filter-btn--reset",
        dataset: { action: "reset-filters" },
        onclick: () => {
          if (this.statusRangeBinder) this.statusRangeBinder.resetAnchor();
          if (this.yearRangeBinder) this.yearRangeBinder.resetAnchor();
          if (typeof this.callbacks.onReset === "function") {
            this.callbacks.onReset();
          }
        },
      },
      "Reset filters",
    );
  }

  _createHelpButton() {
    return el(
      "button",
      {
        type: "button",
        className: "tags-filter-help-btn",
        dataset: { action: "help" },
        "aria-label": "How tag filtering and committee years work",
        title: "How tag filtering and committee years work",
        onclick: () => this.openHelpModal(),
      },
      "?",
    );
  }

  _renderDesktopActions() {
    if (!this.actionsEl) return;
    const buttons = [
      this._createCurrentYearButton(),
      this._createResetButton(),
      this._createHelpButton(),
    ].filter(Boolean);
    replace(this.actionsEl, ...buttons);
  }

  _updateMobileShell() {
    if (this.disclosure) {
      this.disclosure.update({
        summary: { items: buildTagFilterSummaryItems(this._state) },
        actionsChildren: [this._createCurrentYearButton()],
      });
    }

    if (this.mobileFooterEl) {
      const footerButtons = [
        this._createResetButton(),
        this._createHelpButton(),
      ].filter(Boolean);
      replace(this.mobileFooterEl, ...footerButtons);
    }
  }

  _syncGroupDom(container, selectedSet) {
    if (!container) return;
    container
      .querySelectorAll('input[type="checkbox"][data-select-id]')
      .forEach((box) => {
        const isChecked =
          selectedSet === null || selectedSet.has(box.dataset.selectId);
        box.checked = isChecked;
        const pill = box.closest(".tags-filter-pill");
        if (pill) {
          pill.classList.toggle("tags-filter-pill--checked", isChecked);
        }
      });
  }

  _handleStatusSingleChange(status, checked) {
    if (this._suppressedStatusIds && this._suppressedStatusIds.has(status)) {
      this._suppressedStatusIds = null;
      return;
    }

    const nextSet = new Set(this._state.statuses);
    if (checked) nextSet.add(status);
    else nextSet.delete(status);

    const nextStatuses = TRIP_STATUSES.filter((item) => nextSet.has(item));
    this._state.statuses = nextStatuses;
    this._syncGroupDom(this.statusGroupEl, nextSet);

    if (typeof this.callbacks.onStatusChange === "function") {
      this.callbacks.onStatusChange(nextStatuses);
    }
  }

  _handleStatusRange(ids, checked) {
    const suppressed = new Set(ids);
    this._suppressedStatusIds = suppressed;
    Promise.resolve().then(() => {
      if (this._suppressedStatusIds === suppressed) {
        this._suppressedStatusIds = null;
      }
    });

    const nextSet = new Set(this._state.statuses);
    ids.forEach((id) => {
      if (checked) nextSet.add(id);
      else nextSet.delete(id);
    });

    const nextStatuses = TRIP_STATUSES.filter((item) => nextSet.has(item));
    this._state.statuses = nextStatuses;
    this._syncGroupDom(this.statusGroupEl, nextSet);

    if (typeof this.callbacks.onStatusChange === "function") {
      this.callbacks.onStatusChange(nextStatuses);
    }
  }

  _applyYearSelection(nextSet) {
    const { availableYears } = this._state;
    const orderedSelected = availableYears.filter((year) => nextSet.has(year));
    const nextYears =
      availableYears.length > 0 &&
      orderedSelected.length === availableYears.length
        ? null
        : orderedSelected;

    this._state.years = nextYears;
    this._syncGroupDom(
      this.yearGroupEl,
      nextYears === null ? null : new Set(nextYears),
    );

    if (typeof this.callbacks.onYearsChange === "function") {
      this.callbacks.onYearsChange(nextYears);
    }
  }

  _handleYearSingleChange(year, checked) {
    if (this._suppressedYearIds && this._suppressedYearIds.has(year)) {
      this._suppressedYearIds = null;
      return;
    }

    const base =
      this._state.years === null
        ? this._state.availableYears
        : this._state.years;
    const nextSet = new Set(base);
    if (checked) nextSet.add(year);
    else nextSet.delete(year);

    this._applyYearSelection(nextSet);
  }

  _handleYearRange(ids, checked) {
    const suppressed = new Set(ids);
    this._suppressedYearIds = suppressed;
    Promise.resolve().then(() => {
      if (this._suppressedYearIds === suppressed) {
        this._suppressedYearIds = null;
      }
    });

    const base =
      this._state.years === null
        ? this._state.availableYears
        : this._state.years;
    const nextSet = new Set(base);
    ids.forEach((id) => {
      if (checked) nextSet.add(id);
      else nextSet.delete(id);
    });

    this._applyYearSelection(nextSet);
  }

  async openHelpModal() {
    if (this._destroyed || !this.modal || this._helpModalOpen) return;

    this._helpModalOpen = true;
    const body = createHelpModalBody();
    this._activeHelpBody = body;

    try {
      await this.modal.alert(body, "How tag filtering works");
    } finally {
      this._helpModalOpen = false;
      if (this._activeHelpBody === body) {
        this._activeHelpBody = null;
      }
    }
  }

  _dismissHelpOverlay(body) {
    if (!body) return false;
    const overlay = body.closest(".modal-overlay");
    if (!overlay) return false;

    const closeBtn = overlay.querySelector(".modal-close");
    if (closeBtn) closeBtn.click();
    if (overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
    return true;
  }

  _closeActiveHelpModal() {
    const body = this._activeHelpBody;
    this._activeHelpBody = null;
    this._helpModalOpen = false;
    if (!body) return;

    if (!this._dismissHelpOverlay(body)) {
      // ModalComponent._show awaits stylesheet loading before appending the
      // overlay; dismiss on the next tick if it mounts after destroy().
      Promise.resolve().then(() => {
        this._dismissHelpOverlay(body);
      });
    }
  }

  _teardownUi() {
    if (this.statusRangeBinder) {
      this.statusRangeBinder.destroy();
      this.statusRangeBinder = null;
    }
    if (this.yearRangeBinder) {
      this.yearRangeBinder.destroy();
      this.yearRangeBinder = null;
    }
    if (this.statusGroupEl && this._statusClearListener) {
      this.statusGroupEl.removeEventListener(
        "click",
        this._statusClearListener,
        true,
      );
      this._statusClearListener = null;
    }
    if (this.yearGroupEl && this._yearClearListener) {
      this.yearGroupEl.removeEventListener(
        "click",
        this._yearClearListener,
        true,
      );
      this._yearClearListener = null;
    }
    if (this.disclosure && typeof this.disclosure.destroy === "function") {
      this.disclosure.destroy();
    }
    this.disclosure = null;
    this.statusGroupEl = null;
    this.yearGroupEl = null;
    this.actionsEl = null;
    this.mobileFooterEl = null;
    this._root = null;
    this._layoutMode = null;
    this._suppressedStatusIds = null;
    this._suppressedYearIds = null;
  }

  destroy() {
    this._destroyed = true;
    this._teardownUi();
    this._closeActiveHelpModal();
    if (this.modal && typeof this.modal.destroy === "function") {
      this.modal.destroy();
    }
    this.modal = null;
    if (this.element) {
      clear(this.element);
    }
    this.element = null;
    this.callbacks = {};
  }
}
