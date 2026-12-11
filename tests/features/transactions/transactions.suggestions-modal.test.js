// tests/features/transactions/transactions.suggestions-modal.test.js
//
// The review dialog runs under happy-dom. Every test opens one dialog, acts on
// its DOM and closes it, so the page is left clean for the next test.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import TransactionsSuggestionsModal from "../../../src/features/transactions/transactions.suggestions-modal.js";

const rowsById = () =>
  new Map([
    [
      "2",
      {
        row: 2,
        Date: "2026-11-01",
        Description: "TESCO STORES",
        Income: "",
        Expense: "12.34",
        "Trip/Event": "",
        Category: "",
      },
    ],
    [
      "3",
      {
        row: 3,
        Date: "2026-11-02",
        Description: "ALDI",
        Income: "",
        Expense: "5",
        "Trip/Event": "Winter Trip",
        Category: "",
      },
    ],
  ]);

const proposals = () => [
  { row: 2, tripEvent: "Winter Trip", category: "Food" },
  { row: 3, category: "Transport" },
];

const TAGS = {
  "Trip/Event": ["Winter Trip", "Summer Trip", "Old Trip"],
  Category: ["Food", "Transport", "Gear"],
  TripStatusMap: {
    "Winter Trip": "Active",
    "Summer Trip": "Active",
    "Old Trip": "Completed",
  },
};

const openModals = new Set();

const openModal = (options = {}) => {
  const modal = new TransactionsSuggestionsModal();
  openModals.add(modal);
  const result = modal.open({
    suggestions: proposals(),
    rowsById: rowsById(),
    tags: TAGS,
    ...options,
  });
  return { modal, result };
};

const q = (selector) => document.querySelector(selector);
const qa = (selector) => Array.from(document.querySelectorAll(selector));

/**
 * Dispatches a click. The browser toggles the checkbox as the click's default
 * action; no pseudo state is set by hand, so the binder sees the state the
 * click produced.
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

const ticksState = () => qa(".suggest-row__tick").map((tick) => tick.checked);

// A failing assertion can leave a dialog open, and its document keydown
// listener would leak into later tests, so close every instance here.
afterEach(() => {
  for (const modal of openModals) {
    modal.close(null);
  }
  openModals.clear();
  document.body.innerHTML = "";
});

test("every proposal is ticked by default", () => {
  const { modal, result } = openModal();

  const ticks = qa(".suggest-row__tick");
  assert.equal(ticks.length, 2);
  assert.ok(ticks.every((tick) => tick.checked));
  assert.equal(q(".suggest-count").textContent, "2 of 2 selected");
  assert.equal(q("#suggest-apply-btn").textContent, "Apply 2 suggestions");
  assert.equal(
    ticks[0].getAttribute("aria-label"),
    "Include suggestion for TESCO STORES on 2026-11-01",
  );

  modal.close(null);
  return result;
});

test("each row shows the date, description and signed amount", () => {
  const { modal, result } = openModal();

  const firstRow = q(".suggest-row");
  assert.match(firstRow.textContent, /2026-11-01/);
  assert.match(firstRow.textContent, /TESCO STORES/);
  assert.match(q(".suggest-row__amount").textContent, /-12\.34/);

  modal.close(null);
  return result;
});

test("unticking a row reduces the count and the Apply label", () => {
  const { modal, result } = openModal();

  qa(".suggest-row__tick")[0].click();

  assert.equal(q(".suggest-count").textContent, "1 of 2 selected");
  assert.equal(q("#suggest-apply-btn").textContent, "Apply 1 suggestion");

  modal.close(null);
  return result;
});

test("Apply resolves with only the ticked proposals", async () => {
  const { modal, result } = openModal();

  qa(".suggest-row__tick")[0].click();
  q("#suggest-apply-btn").click();

  assert.deepEqual(await result, [{ row: 3, category: "Transport" }]);
  assert.equal(modal.overlay, null);
});

test("Cancel resolves null and removes the overlay", async () => {
  const { modal, result } = openModal();

  assert.ok(q(".modal-overlay"));
  q(".suggest-modal-footer .modal-btn-cancel").click();

  assert.equal(await result, null);
  assert.equal(q(".modal-overlay"), null);
  assert.equal(modal.overlay, null);
});

test("Escape resolves null", async () => {
  const { result } = openModal();

  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

  assert.equal(await result, null);
  assert.equal(q(".modal-overlay"), null);
});

test("the close button resolves null", async () => {
  const { result } = openModal();

  q(".modal-close").click();

  assert.equal(await result, null);
});

test("an overlay click resolves null", async () => {
  const { result } = openModal();

  q(".modal-overlay").dispatchEvent(new MouseEvent("click"));

  assert.equal(await result, null);
  assert.equal(q(".modal-overlay"), null);
});

test("select all and clear both update the ticks and the footer", async () => {
  const { modal, result } = openModal();

  qa(".suggest-row__tick")[0].click();
  const toggle = q(".suggest-toggle");
  assert.equal(toggle.textContent, "Select all");

  toggle.click();
  assert.ok(qa(".suggest-row__tick").every((tick) => tick.checked));
  assert.equal(toggle.textContent, "Clear all");
  assert.equal(q(".suggest-count").textContent, "2 of 2 selected");

  toggle.click();
  assert.ok(qa(".suggest-row__tick").every((tick) => !tick.checked));
  assert.equal(toggle.textContent, "Select all");
  assert.equal(q(".suggest-count").textContent, "0 of 2 selected");
  assert.equal(q("#suggest-apply-btn").disabled, true);

  modal.close(null);
  await result;
});

test("the field that was already tagged is shown as kept, not as a proposal", async () => {
  const { modal, result } = openModal({
    suggestions: [{ row: 3, category: "Transport" }],
  });

  const row = q(".suggest-row");
  const kept = row.querySelector(".suggest-pill--kept");
  assert.ok(kept);
  assert.match(kept.textContent, /Trip\/Event: Winter Trip/);
  assert.equal(kept.getAttribute("title"), "Already set");

  const proposed = Array.from(
    row.querySelectorAll(".suggest-pill:not(.suggest-pill--kept)"),
  );
  assert.equal(proposed.length, 1);
  assert.match(proposed[0].textContent, /Category: Transport/);
  assert.doesNotMatch(proposed[0].textContent, /Winter Trip/);

  modal.close(null);
  await result;
});

test("a notice is shown when one is passed", async () => {
  const { modal, result } = openModal({
    notice: new Error("The last batch failed."),
  });

  assert.equal(q(".suggest-notice").textContent, "The last batch failed.");

  modal.close(null);
  await result;
});

test("focus moves into the dialog and returns to the previous element on close", async () => {
  const trigger = document.createElement("button");
  trigger.textContent = "Open suggestions";
  document.body.appendChild(trigger);
  trigger.focus();
  assert.equal(document.activeElement, trigger);

  const { modal, result } = openModal();
  assert.equal(document.activeElement, q(".suggest-row__tick"));

  modal.close(null);
  await result;

  assert.equal(document.activeElement, trigger);
});

test("an explicit returnFocus element receives focus on close", async () => {
  const previouslyFocused = document.createElement("button");
  previouslyFocused.textContent = "Previously focused";
  document.body.appendChild(previouslyFocused);
  previouslyFocused.focus();

  const returnTarget = document.createElement("button");
  returnTarget.textContent = "AI button";
  document.body.appendChild(returnTarget);

  const { modal, result } = openModal({ returnFocus: returnTarget });
  modal.close(null);
  await result;

  assert.equal(document.activeElement, returnTarget);
});

test("focus falls back to the body when the return element left the document", async () => {
  const returnTarget = document.createElement("button");
  returnTarget.textContent = "AI button";
  document.body.appendChild(returnTarget);
  returnTarget.focus();

  const { modal, result } = openModal({ returnFocus: returnTarget });
  returnTarget.remove();
  modal.close(null);
  await result;

  assert.equal(document.activeElement, document.body);
});

test("Tab from the last focusable wraps to the first", () => {
  const { modal, result } = openModal();

  const focusable = qa(
    ".suggest-modal-content input, .suggest-modal-content button",
  ).filter((element) => !element.disabled);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  last.focus();
  assert.equal(document.activeElement, last);

  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Tab", cancelable: true }),
  );

  assert.equal(document.activeElement, first);

  modal.close(null);
  return result;
});

test("Shift+Tab from the first focusable wraps to the last", () => {
  const { modal, result } = openModal();

  const focusable = qa(
    ".suggest-modal-content input, .suggest-modal-content button",
  ).filter((element) => !element.disabled);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  first.focus();
  assert.equal(document.activeElement, first);

  document.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      cancelable: true,
    }),
  );

  assert.equal(document.activeElement, last);

  modal.close(null);
  return result;
});

test("a second open on the same instance is refused", async () => {
  const { modal, result } = openModal();

  assert.throws(() => modal.open({ suggestions: [], rowsById: new Map() }), {
    message: /already open/,
  });

  modal.close(null);
  await result;
});

test("editing a proposed tag via TagSelector updates the pill, keeps focus and resolves the edited value", async () => {
  const { result } = openModal();

  const trigger = q(
    '.suggest-row[data-index="0"] [data-field="category"] .suggest-pill__trigger',
  );
  trigger.click();

  const popover = q(".tag-selector-popover");
  assert.ok(popover);
  assert.equal(popover.style.display, "block");
  assert.ok(popover.classList.contains("tag-selector-popover--split-modal"));

  const gearItem = qa(".tag-selector-item").find(
    (item) => item.textContent === "Gear",
  );
  assert.ok(gearItem);
  gearItem.click();

  assert.equal(popover.style.display, "none");
  const updatedTrigger = q(
    '.suggest-row[data-index="0"] [data-field="category"] .suggest-pill__trigger',
  );
  assert.equal(updatedTrigger.textContent, "Category: Gear");
  assert.equal(document.activeElement, updatedTrigger);
  assert.equal(qa(".suggest-row__tick")[0].checked, true);

  q("#suggest-apply-btn").click();
  assert.deepEqual(await result, [
    { row: 2, tripEvent: "Winter Trip", category: "Gear" },
    { row: 3, category: "Transport" },
  ]);
});

test("editing Trip/Event hides past trips behind the See past tags toggle", async () => {
  const { modal, result } = openModal();

  q(
    '.suggest-row[data-index="0"] [data-field="tripEvent"] .suggest-pill__trigger',
  ).click();

  assert.equal(
    qa(".tag-selector-item").some((item) =>
      item.textContent.includes("Old Trip"),
    ),
    false,
  );
  const pastToggle = q(".tag-selector-toggle-past");
  assert.equal(pastToggle.textContent, "See past tags (1)");
  pastToggle.click();

  const oldTripItem = qa(".tag-selector-item").find((item) =>
    item.textContent.includes("Old Trip"),
  );
  assert.ok(oldTripItem);
  oldTripItem.click();

  assert.equal(
    q(
      '.suggest-row[data-index="0"] [data-field="tripEvent"] .suggest-pill__trigger',
    ).textContent,
    "Trip/Event: Old Trip",
  );

  q("#suggest-apply-btn").click();
  assert.deepEqual(await result, [
    { row: 2, tripEvent: "Old Trip", category: "Food" },
    { row: 3, category: "Transport" },
  ]);
  modal.close(null);
});

test("clearing a tag reverts to No tag and auto-unticks and disables when the last tag is removed", async () => {
  const { result } = openModal();

  // Row 0 has two proposed tags: clearing one keeps it ticked and focuses No tag.
  q(
    '.suggest-row[data-index="0"] [data-field="tripEvent"] .suggest-pill__remove',
  ).click();

  const emptyTripBtn = q(
    '.suggest-row[data-index="0"] .suggest-pill--empty[data-field="tripEvent"]',
  );
  assert.ok(emptyTripBtn);
  assert.equal(emptyTripBtn.textContent, "Trip/Event: No tag");
  assert.equal(document.activeElement, emptyTripBtn);
  assert.equal(qa(".suggest-row__tick")[0].disabled, false);
  assert.equal(qa(".suggest-row__tick")[0].checked, true);
  assert.equal(q(".suggest-count").textContent, "2 of 2 selected");

  // Clearing its remaining tag unticks and disables the row.
  q(
    '.suggest-row[data-index="0"] [data-field="category"] .suggest-pill__remove',
  ).click();

  const tick0 = qa(".suggest-row__tick")[0];
  assert.equal(tick0.checked, false);
  assert.equal(tick0.disabled, true);
  assert.equal(
    tick0.getAttribute("title"),
    "Select at least one tag to include this row",
  );
  assert.equal(q(".suggest-count").textContent, "1 of 2 selected");
  assert.equal(q(".suggest-toggle").textContent, "Clear all");
  assert.equal(q("#suggest-apply-btn").textContent, "Apply 1 suggestion");

  // Clearing row 1 leaves zero selectable rows.
  q(
    '.suggest-row[data-index="1"] [data-field="category"] .suggest-pill__remove',
  ).click();

  assert.equal(q(".suggest-count").textContent, "0 of 2 selected");
  assert.equal(q(".suggest-toggle").disabled, true);
  assert.equal(q(".suggest-toggle").textContent, "Select all");
  assert.equal(q("#suggest-apply-btn").disabled, true);

  q(".suggest-modal-footer .modal-btn-cancel").click();
  assert.equal(await result, null);
});

test("an empty No tag pill lets the editor pick a tag manually and auto-ticks the row", async () => {
  const { result } = openModal({
    suggestions: [{ row: 2 }, { row: 3 }],
  });

  const ticks = qa(".suggest-row__tick");
  assert.ok(ticks.every((tick) => !tick.checked && tick.disabled));
  assert.equal(q(".suggest-count").textContent, "0 of 2 selected");
  assert.equal(q(".suggest-toggle").disabled, true);
  assert.equal(q("#suggest-apply-btn").disabled, true);
  assert.equal(q("#suggest-apply-btn").textContent, "Apply 0 suggestions");
  // When every tick is disabled, focus lands on an enabled control in the modal.
  assert.equal(document.activeElement.disabled, false);
  assert.ok(q(".suggest-modal-content").contains(document.activeElement));

  // Row 1 already has Trip/Event: Winter Trip set on the ledger row, so kept stays read-only.
  const kept = q('.suggest-row[data-index="1"] .suggest-pill--kept');
  assert.ok(kept);
  assert.equal(kept.querySelector("button"), null);
  assert.equal(
    q(
      '.suggest-row[data-index="1"] .suggest-pill--empty[data-field="category"]',
    ).textContent,
    "Category: No tag",
  );

  // Pick a manual Category on row 0.
  q(
    '.suggest-row[data-index="0"] .suggest-pill--empty[data-field="category"]',
  ).click();
  qa(".tag-selector-item")
    .find((item) => item.textContent === "Food")
    .click();

  assert.equal(qa(".suggest-row__tick")[0].disabled, false);
  assert.equal(qa(".suggest-row__tick")[0].checked, true);
  assert.equal(q(".suggest-count").textContent, "1 of 2 selected");
  assert.equal(q(".suggest-toggle").disabled, false);
  assert.equal(q(".suggest-toggle").textContent, "Clear all");
  assert.equal(q("#suggest-apply-btn").disabled, false);
  assert.equal(q("#suggest-apply-btn").textContent, "Apply 1 suggestion");

  q("#suggest-apply-btn").click();
  assert.deepEqual(await result, [{ row: 2, category: "Food" }]);
});

test("Escape and overlay click while TagSelector is open close only the popover and return focus to the trigger", async () => {
  const { modal, result } = openModal({
    suggestions: [{ row: 2 }],
  });

  const trigger = q(
    '.suggest-row[data-index="0"] .suggest-pill--empty[data-field="category"]',
  );
  trigger.click();

  const popover = q(".tag-selector-popover");
  assert.equal(popover.style.display, "block");
  assert.equal(
    document.activeElement,
    popover.querySelector(".tag-selector-search"),
  );

  // Escape inside TagSelector closes only the popover.
  document.activeElement.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  assert.equal(popover.style.display, "none");
  assert.ok(q(".modal-overlay"));
  assert.equal(document.activeElement, trigger);

  // Re-open and dispatch Escape on document directly: still closes only the popover.
  trigger.click();
  assert.equal(popover.style.display, "block");
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", cancelable: true }),
  );
  assert.equal(popover.style.display, "none");
  assert.ok(q(".modal-overlay"));
  assert.equal(document.activeElement, trigger);

  // Re-open and click the modal overlay: still closes only the popover.
  trigger.click();
  assert.equal(popover.style.display, "block");
  q(".modal-overlay").dispatchEvent(new MouseEvent("click"));
  assert.equal(popover.style.display, "none");
  assert.ok(q(".modal-overlay"));
  assert.equal(document.activeElement, trigger);

  // Next Escape closes the modal itself.
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", cancelable: true }),
  );
  assert.equal(await result, null);
  assert.equal(modal.overlay, null);
});

test("Tab wraps inside TagSelector while it is open", async () => {
  const { modal, result } = openModal();

  q(
    '.suggest-row[data-index="0"] [data-field="category"] .suggest-pill__trigger',
  ).click();

  const popover = q(".tag-selector-popover");
  const searchInput = popover.querySelector(".tag-selector-search");
  const items = Array.from(popover.querySelectorAll(".tag-selector-item"));
  const lastItem = items[items.length - 1];

  lastItem.focus();
  assert.equal(document.activeElement, lastItem);

  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Tab", cancelable: true }),
  );
  assert.equal(document.activeElement, searchInput);

  document.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      cancelable: true,
    }),
  );
  assert.equal(document.activeElement, lastItem);

  modal.close(null);
  await result;
});

test("Cancel after edits resolves null without mutating input proposals and cleans up TagSelector", async () => {
  const inputSuggestions = proposals();
  const snapshot = structuredClone(inputSuggestions);
  const { modal, result } = openModal({ suggestions: inputSuggestions });

  assert.equal(qa(".tag-selector-popover").length, 1);

  q(
    '.suggest-row[data-index="0"] [data-field="category"] .suggest-pill__trigger',
  ).click();
  qa(".tag-selector-item")
    .find((item) => item.textContent === "Gear")
    .click();

  q(".suggest-modal-footer .modal-btn-cancel").click();

  assert.equal(await result, null);
  assert.deepEqual(inputSuggestions, snapshot);
  assert.equal(qa(".tag-selector-popover").length, 0);
  assert.equal(modal.tagSelector, null);
});

test("clicking the active pill trigger toggles TagSelector closed and restores focus to the trigger", async () => {
  const { modal, result } = openModal();

  const trigger = q(
    '.suggest-row[data-index="0"] [data-field="category"] .suggest-pill__trigger',
  );
  trigger.click();

  const popover = q(".tag-selector-popover");
  assert.equal(popover.style.display, "block");
  assert.equal(
    document.activeElement,
    popover.querySelector(".tag-selector-search"),
  );

  // Second click on the same active trigger closes the popover and restores focus.
  trigger.click();
  assert.equal(popover.style.display, "none");
  assert.ok(q(".modal-overlay"));
  assert.equal(document.activeElement, trigger);

  modal.close(null);
  await result;
});

const fourTaggedRows = () => [
  { row: 2, category: "Food" },
  { row: 3, category: "Transport" },
  { row: 4, category: "Gear" },
  { row: 5, category: "Fuel" },
];

test("Shift-click selects the inclusive range of enabled ticks", async () => {
  const { modal, result } = openModal({ suggestions: fourTaggedRows() });

  // Every row starts ticked, so clear them before ranging.
  q(".suggest-toggle").click();
  clickCheckbox(qa(".suggest-row__tick")[0]);
  const shiftEvent = clickCheckbox(qa(".suggest-row__tick")[2], {
    shiftKey: true,
  });

  assert.equal(shiftEvent.defaultPrevented, true);
  // The binder reapplies the clicked state after the cancelled click.
  await Promise.resolve();
  assert.deepEqual(ticksState(), [true, true, true, false]);
  assert.equal(q(".suggest-count").textContent, "3 of 4 selected");
  assert.equal(q("#suggest-apply-btn").textContent, "Apply 3 suggestions");

  modal.close(null);
  await result;
});

test("a disabled tick inside a range is skipped and cannot be Shift-clicked", async () => {
  const { modal, result } = openModal({
    suggestions: [
      { row: 2, category: "Food" },
      { row: 3 },
      { row: 5, category: "Fuel" },
    ],
  });

  q(".suggest-toggle").click();
  clickCheckbox(qa(".suggest-row__tick")[0]);
  assert.equal(q(".suggest-count").textContent, "1 of 3 selected");

  const disabledTick = qa(".suggest-row__tick")[1];
  assert.equal(disabledTick.disabled, true);
  clickCheckbox(disabledTick, { shiftKey: true });
  assert.equal(q(".suggest-count").textContent, "1 of 3 selected");
  assert.equal(disabledTick.checked, false);

  clickCheckbox(qa(".suggest-row__tick")[2], { shiftKey: true });
  await Promise.resolve();

  assert.deepEqual(ticksState(), [true, false, true]);
  assert.equal(qa(".suggest-row__tick")[1].disabled, true);
  assert.equal(q(".suggest-count").textContent, "2 of 3 selected");

  modal.close(null);
  await result;
});

test("a Shift-click leaves the selection outside the range alone", async () => {
  const { modal, result } = openModal({ suggestions: fourTaggedRows() });

  // All four start ticked. Untick the anchor, then clear ticks 0 to 2 with a
  // range, which must not touch tick 3.
  clickCheckbox(qa(".suggest-row__tick")[0]);
  clickCheckbox(qa(".suggest-row__tick")[2], { shiftKey: true });
  await Promise.resolve();

  assert.deepEqual(ticksState(), [false, false, false, true]);
  assert.equal(q(".suggest-count").textContent, "1 of 4 selected");
  assert.equal(q("#suggest-apply-btn").textContent, "Apply 1 suggestion");

  modal.close(null);
  await result;
});

test("Ctrl and Cmd clicking a tick toggles only that row", async () => {
  const { modal, result } = openModal({
    suggestions: [
      { row: 2, category: "Food" },
      { row: 3, category: "Transport" },
      { row: 4, category: "Gear" },
    ],
  });

  clickCheckbox(qa(".suggest-row__tick")[0], { ctrlKey: true });
  assert.deepEqual(ticksState(), [false, true, true]);
  assert.equal(q(".suggest-count").textContent, "2 of 3 selected");

  clickCheckbox(qa(".suggest-row__tick")[1], { metaKey: true });
  assert.deepEqual(ticksState(), [false, false, true]);
  assert.equal(q(".suggest-count").textContent, "1 of 3 selected");
  assert.equal(q("#suggest-apply-btn").textContent, "Apply 1 suggestion");

  modal.close(null);
  await result;
});

test("Select all and Clear all reset the range anchor", async () => {
  const { modal, result } = openModal({ suggestions: fourTaggedRows() });

  q(".suggest-toggle").click();
  clickCheckbox(qa(".suggest-row__tick")[0]);

  // Select all must drop the anchor set on tick 0, so the Shift+click below is
  // an ordinary click on tick 3.
  q(".suggest-toggle").click();
  clickCheckbox(qa(".suggest-row__tick")[3], { shiftKey: true });
  assert.deepEqual(ticksState(), [true, true, true, false]);
  assert.equal(q(".suggest-count").textContent, "3 of 4 selected");

  // Clear all (the label flips because 3 of 4 are ticked) resets it again.
  q(".suggest-toggle").click();
  clickCheckbox(qa(".suggest-row__tick")[2], { shiftKey: true });
  assert.deepEqual(ticksState(), [true, true, false, true]);
  assert.equal(q(".suggest-count").textContent, "3 of 4 selected");

  modal.close(null);
  await result;
});

test("the range anchor still works after refreshRow replaces a row", async () => {
  const { modal, result } = openModal({ suggestions: fourTaggedRows() });

  clickCheckbox(qa(".suggest-row__tick")[0]);
  assert.deepEqual(ticksState(), [false, true, true, true]);

  // Replace the anchor's own row in place: the anchor is an index, not a node.
  modal.refreshRow(0);
  assert.deepEqual(ticksState(), [false, true, true, true]);

  clickCheckbox(qa(".suggest-row__tick")[2], { shiftKey: true });
  await Promise.resolve();

  assert.deepEqual(ticksState(), [false, false, false, true]);
  assert.equal(q(".suggest-count").textContent, "1 of 4 selected");

  modal.close(null);
  await result;
});
