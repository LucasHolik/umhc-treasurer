// tests/features/tags/tags.list.test.js
//
// Tests for the Trip/Event tag table's Status and Type sorting. The table is
// mounted through TagsComponent and driven through its controls so the test
// checks what the user sees. Sort keys come from the committed tags data,
// while the cells keep showing pending edits until Save reloads the store.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import store from "../../../src/core/state.js";
import ApiService from "../../../src/services/api.service.js";
import TagsComponent from "../../../src/features/tags/tags.component.js";
import TagsList from "../../../src/features/tags/tags.list.js";
import {
  getVirtualTripStatusMap,
  getVirtualTripTypeMap,
} from "../../../src/features/tags/tags.logic.js";

const originalMatchMedia = window.matchMedia;
const activeComponents = [];

const SAMPLE_TAGS = {
  "Trip/Event": ["Alps", "Beach", "Ceilidh"],
  Category: [],
  Type: ["Training", "Expedition", "Social"],
  TripTypeMap: {
    Alps: "Training",
    Beach: "Social",
    Ceilidh: "Training",
  },
  TripStatusMap: {
    Alps: "Active",
    Beach: "Completed",
    Ceilidh: "Active",
  },
};

const setViewportMobile = (isMobile) => {
  window.matchMedia = (query) => ({
    matches: isMobile,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() {
      return false;
    },
  });
};

const mountTags = () => {
  setViewportMobile(false);
  store.setState("currentUser", { canEdit: true, role: "admin" });
  store.setState("tags", SAMPLE_TAGS);
  store.setState("expenses", []);

  const root = document.createElement("div");
  document.body.appendChild(root);

  const component = new TagsComponent(root);
  activeComponents.push(component);
  return { root, component };
};

const openTripEventsTab = (root) => {
  root.querySelector('.tab-btn[data-tab="Trip/Event"]').click();
};

const sortBy = (root, label) => {
  const header = Array.from(root.querySelectorAll("thead th")).find((th) =>
    th.textContent.trim().startsWith(label),
  );
  assert.ok(header, `missing ${label} column header`);
  header.click();
};

const tableRows = (root) =>
  Array.from(root.querySelectorAll("#tags-table-container tbody tr"));

const rowNames = (root) =>
  tableRows(root).map((row) => row.children[0].textContent);

const rowFor = (root, name) =>
  tableRows(root).find((row) => row.children[0].textContent === name);

const statusControl = (row) => row.querySelector(".status-toggle-btn");

const typeCell = (row) => row.children[2];

const chooseType = (root, tag, typeName) => {
  const cell = typeCell(rowFor(root, tag));
  const trigger = cell.querySelector(".tag-pill, .add-tag-placeholder");
  assert.ok(trigger, `missing Type control for ${tag}`);
  trigger.click();

  const item = Array.from(document.querySelectorAll(".tag-selector-item")).find(
    (option) => option.textContent.trim() === typeName,
  );
  assert.ok(item, `missing Type option ${typeName}`);
  item.click();
};

/**
 * Replaces the store's tags with the saved data when the save asks the app to
 * reload, as App.loadInitialData does in the browser.
 * @param {object} savedTags
 * @returns {Function} Removes the listener.
 */
const reloadTagsOnSave = (savedTags) => {
  const handler = () => store.setState("tags", savedTags);
  document.addEventListener("dataUploaded", handler);
  return () => document.removeEventListener("dataUploaded", handler);
};

afterEach(() => {
  activeComponents.forEach((component) => component.destroy());
  activeComponents.length = 0;

  window.matchMedia = originalMatchMedia;
  store.setState("expenses", []);
  store.setState("tags", {
    "Trip/Event": [],
    Category: [],
    Type: [],
    TripTypeMap: {},
    TripStatusMap: {},
  });
  store.setState("currentUser", null);
  store.setState("savingTags", false);
  store.setState("isTagging", false);
  store.setState("taggingSource", null);
  document.body.innerHTML = "";
});

test("cycling a status leaves the row in place under a Status sort and shows the pending status", () => {
  const { root } = mountTags();
  openTripEventsTab(root);
  sortBy(root, "Status");

  assert.deepEqual(rowNames(root), ["Alps", "Ceilidh", "Beach"]);
  assert.equal(statusControl(rowFor(root, "Alps")).dataset.status, "Active");

  statusControl(rowFor(root, "Alps")).click();

  assert.deepEqual(rowNames(root), ["Alps", "Ceilidh", "Beach"]);
  const pending = statusControl(rowFor(root, "Alps"));
  assert.equal(pending.dataset.status, "Completed");
  assert.equal(pending.textContent, "✅");
});

test("assigning a pending Type leaves the row in place under a Type sort and shows the new Type", () => {
  const { root } = mountTags();
  openTripEventsTab(root);
  sortBy(root, "Type");

  assert.deepEqual(rowNames(root), ["Beach", "Alps", "Ceilidh"]);
  assert.equal(
    typeCell(rowFor(root, "Alps")).querySelector(".tag-text").textContent,
    "Training",
  );

  chooseType(root, "Alps", "Expedition");

  assert.deepEqual(rowNames(root), ["Beach", "Alps", "Ceilidh"]);
  assert.equal(
    typeCell(rowFor(root, "Alps")).querySelector(".tag-text").textContent,
    "Expedition",
  );
});

test("renaming a trip in edit mode keeps its committed sort value until save", () => {
  const rename = {
    type: "rename",
    tagType: "Trip/Event",
    oldValue: "Beach",
    newValue: "Beach Trip",
  };
  const localTags = {
    ...SAMPLE_TAGS,
    "Trip/Event": ["Alps", "Beach Trip", "Ceilidh"],
  };
  const queue = [rename];
  const stats = { "Trip/Event": {}, Category: {}, Type: {} };
  const element = document.createElement("div");
  document.body.appendChild(element);
  const list = new TagsList(element, {});
  activeComponents.push(list);

  list.render(
    true,
    localTags,
    queue,
    stats,
    getVirtualTripTypeMap(localTags.TripTypeMap, queue),
    getVirtualTripStatusMap(localTags.TripStatusMap, queue),
    "all_time",
    SAMPLE_TAGS,
    true,
  );
  element.querySelector('.tab-btn[data-tab="Trip/Event"]').click();
  sortBy(element, "Status");

  assert.deepEqual(rowNames(element), ["Alps", "Ceilidh", "Beach Trip"]);
  assert.equal(
    statusControl(rowFor(element, "Beach Trip")).dataset.status,
    "Completed",
  );
});

test("after saving a status and reloading, the committed status drives the order", async (t) => {
  const { root, component } = mountTags();
  openTripEventsTab(root);
  sortBy(root, "Status");

  statusControl(rowFor(root, "Alps")).click();
  assert.deepEqual(rowNames(root), ["Alps", "Ceilidh", "Beach"]);
  assert.equal(statusControl(rowFor(root, "Alps")).dataset.status, "Completed");

  const savedTags = store.getState("tags");
  savedTags.TripStatusMap = {
    Alps: "Completed",
    Beach: "Completed",
    Ceilidh: "Active",
  };
  const removeReload = reloadTagsOnSave(savedTags);
  t.mock.method(ApiService, "processTagOperations", async () => ({
    success: true,
  }));
  try {
    await component.handleSave();
  } finally {
    removeReload();
  }

  assert.deepEqual(rowNames(root), ["Ceilidh", "Alps", "Beach"]);
  assert.equal(statusControl(rowFor(root, "Alps")).dataset.status, "Completed");
});

test("after saving a Type and reloading, the committed Type drives the order", async (t) => {
  const { root, component } = mountTags();
  openTripEventsTab(root);
  sortBy(root, "Type");

  chooseType(root, "Alps", "Expedition");
  assert.deepEqual(rowNames(root), ["Beach", "Alps", "Ceilidh"]);
  assert.equal(
    typeCell(rowFor(root, "Alps")).querySelector(".tag-text").textContent,
    "Expedition",
  );

  const savedTags = store.getState("tags");
  savedTags.TripTypeMap = {
    Alps: "Expedition",
    Beach: "Social",
    Ceilidh: "Training",
  };
  const removeReload = reloadTagsOnSave(savedTags);
  t.mock.method(ApiService, "processTagOperations", async () => ({
    success: true,
  }));
  try {
    await component.handleSave();
  } finally {
    removeReload();
  }

  assert.deepEqual(rowNames(root), ["Alps", "Beach", "Ceilidh"]);
  assert.equal(
    typeCell(rowFor(root, "Alps")).querySelector(".tag-text").textContent,
    "Expedition",
  );
});
