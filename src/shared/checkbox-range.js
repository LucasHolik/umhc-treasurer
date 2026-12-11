/**
 * Enables Shift+click range selection for one group of checkboxes.
 *
 * Checkboxes opt in with `data-select-id`. The group's order is the current
 * DOM order of those checkboxes. A click without Shift only records the
 * anchor and leaves the normal click/change handling alone. A Shift+click
 * prevents the browser toggling the clicked box, reads the checked state the
 * click produced, and calls onRange with every enabled id from the anchor to
 * the clicked box, inclusive. Selection outside the range and the anchor are
 * unchanged. A checkbox without `data-select-id` (a Select All box) resets
 * the anchor. Disabled checkboxes are skipped and cannot be an anchor or a
 * Shift-click target.
 *
 * @param {HTMLElement} container
 * @param {{ onRange: (ids: string[], checked: boolean) => void }} options
 * @returns {{ resetAnchor: () => void, destroy: () => void }}
 */
export function bindCheckboxRange(container, options) {
  const onRange = options && options.onRange;
  let anchorId = null;

  /**
   * Resolves the checkbox a click belongs to. Clicks on anything else, such
   * as a label or a row, are ignored.
   * @param {MouseEvent} event
   * @returns {HTMLInputElement|null}
   */
  const findCheckbox = (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== "function") return null;
    const checkbox = target.closest('input[type="checkbox"]');
    if (!checkbox || !container.contains(checkbox)) return null;
    return checkbox;
  };

  /**
   * @param {MouseEvent} event
   */
  const handleClick = (event) => {
    const checkbox = findCheckbox(event);
    if (!checkbox || checkbox.disabled) return;

    const selectId = checkbox.dataset.selectId;
    if (selectId === undefined || selectId === "") {
      // A Select All box has no data-select-id, so it is never part of a range.
      anchorId = null;
      return;
    }

    if (!event.shiftKey) {
      // Plain, Ctrl and Cmd clicks keep the normal toggle and only move the
      // anchor.
      anchorId = selectId;
      return;
    }

    const boxes = Array.from(
      container.querySelectorAll('input[type="checkbox"][data-select-id]'),
    ).filter((box) => !box.disabled);
    const clickedIndex = boxes.indexOf(checkbox);
    const anchorIndex = boxes.findIndex(
      (box) => box.dataset.selectId === anchorId,
    );

    if (clickedIndex === -1 || anchorIndex === -1) {
      // Without an anchor that is still in the group, a Shift+click behaves
      // like a plain click. Let the browser toggle the box and move the anchor.
      anchorId = selectId;
      return;
    }

    // Read the state the click produced before cancelling the browser toggle.
    const checked = checkbox.checked;
    event.preventDefault();

    const start = Math.min(anchorIndex, clickedIndex);
    const end = Math.max(anchorIndex, clickedIndex);
    const ids = boxes.slice(start, end + 1).map((box) => box.dataset.selectId);

    if (typeof onRange === "function") {
      onRange(ids, checked);
    }

    // Cancelling a checkbox click makes the browser restore its previous
    // checked state once the event has finished. Reapply the state the range
    // produced after the event, or the clicked box would disagree with the
    // selection the caller has just applied.
    queueMicrotask(() => {
      if (checkbox.isConnected) checkbox.checked = checked;
    });
  };

  // Capture so the group sees the click even if a checkbox stops propagation
  // from its own handler.
  container.addEventListener("click", handleClick, true);

  return {
    resetAnchor() {
      anchorId = null;
    },
    destroy() {
      container.removeEventListener("click", handleClick, true);
      anchorId = null;
    },
  };
}
