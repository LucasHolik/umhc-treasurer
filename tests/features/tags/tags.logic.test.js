// tests/features/tags/tags.logic.test.js

import { test } from "node:test";
import assert from "node:assert/strict";
import { assertClose } from "../../helpers/assert.js";
import {
  getVirtualTripTypeMap,
  getVirtualTagList,
  getVirtualTripStatusMap,
  calculateDetailStats,
  calculateTagStats,
  optimizeQueue,
  formatOperationsForApi,
  resolveSaveFailure,
  createDefaultTagFilters,
  normaliseTagFilters,
  isTagFilterActive,
  resolveTripCommitteeYear,
  getAvailableTagYears,
  getCommittedTripFilterValues,
  matchesTripFilters,
  filterVisibleTags,
} from "../../../src/features/tags/tags.logic.js";
import { TRIP_STATUSES } from "../../../src/core/trip-status.js";
import { NO_COMMITTEE_YEAR } from "../../../src/core/committee-year.js";

test("getVirtualTripTypeMap applies updateTripType ops", () => {
  const map = getVirtualTripTypeMap({ Snowdon: "Day Walk" }, [
    { type: "updateTripType", oldValue: "Snowdon", newValue: "Weekend" },
    { type: "updateTripType", oldValue: "Scafell", newValue: "Day Walk" },
  ]);
  assert.deepEqual(map, { Snowdon: "Weekend", Scafell: "Day Walk" });
});

test("getVirtualTripTypeMap empty newValue removes the mapping", () => {
  const map = getVirtualTripTypeMap({ Snowdon: "Day Walk" }, [
    { type: "updateTripType", oldValue: "Snowdon", newValue: "" },
  ]);
  assert.deepEqual(map, {});
});

test("getVirtualTripTypeMap follows trip renames and deletes", () => {
  const renamed = getVirtualTripTypeMap({ Snowdon: "Day Walk" }, [
    {
      type: "rename",
      tagType: "Trip/Event",
      oldValue: "Snowdon",
      newValue: "Yr Wyddfa",
    },
  ]);
  assert.deepEqual(renamed, { "Yr Wyddfa": "Day Walk" });

  const deleted = getVirtualTripTypeMap({ Snowdon: "Day Walk" }, [
    { type: "delete", tagType: "Trip/Event", value: "Snowdon" },
  ]);
  assert.deepEqual(deleted, {});
});

test("getVirtualTripTypeMap follows Type renames and deletes", () => {
  const original = {
    Snowdon: "Day Walk",
    Scafell: "Day Walk",
    Alps: "Expedition",
  };
  const renamed = getVirtualTripTypeMap(original, [
    { type: "rename", tagType: "Type", oldValue: "Day Walk", newValue: "Hike" },
  ]);
  assert.deepEqual(renamed, {
    Snowdon: "Hike",
    Scafell: "Hike",
    Alps: "Expedition",
  });

  const deleted = getVirtualTripTypeMap(original, [
    { type: "delete", tagType: "Type", value: "Day Walk" },
  ]);
  assert.deepEqual(deleted, { Alps: "Expedition" });
});

test("getVirtualTagList applies add, delete and rename", () => {
  const base = ["Transport", "Food"];
  assert.deepEqual(
    getVirtualTagList(
      base,
      [{ type: "add", tagType: "Category", value: "Gear" }],
      "Category",
    ),
    ["Transport", "Food", "Gear"],
  );
  assert.deepEqual(
    getVirtualTagList(
      base,
      [{ type: "add", tagType: "Category", value: "Food" }],
      "Category",
    ),
    ["Transport", "Food"],
  );
  assert.deepEqual(
    getVirtualTagList(
      base,
      [{ type: "delete", tagType: "Category", value: "Food" }],
      "Category",
    ),
    ["Transport"],
  );
  assert.deepEqual(
    getVirtualTagList(
      base,
      [
        {
          type: "rename",
          tagType: "Category",
          oldValue: "Food",
          newValue: "Transport",
        },
      ],
      "Category",
    ),
    ["Transport"],
    "rename onto an existing tag must deduplicate",
  );
});

test("getVirtualTagList ignores ops for other tag types", () => {
  assert.deepEqual(
    getVirtualTagList(
      ["A"],
      [{ type: "add", tagType: "Type", value: "B" }],
      "Category",
    ),
    ["A"],
  );
});

test("getVirtualTripStatusMap applies status updates and defaults", () => {
  const updated = getVirtualTripStatusMap({ Snowdon: "Active" }, [
    { type: "updateTripStatus", oldValue: "Snowdon", newValue: "Completed" },
  ]);
  assert.deepEqual(updated, { Snowdon: "Completed" });

  const added = getVirtualTripStatusMap({}, [
    { type: "add", tagType: "Trip/Event", value: "Scafell" },
  ]);
  assert.deepEqual(added, { Scafell: "Active" });
});

test("getVirtualTripStatusMap carries status through renames", () => {
  const renamed = getVirtualTripStatusMap({ Snowdon: "Completed" }, [
    {
      type: "rename",
      tagType: "Trip/Event",
      oldValue: "Snowdon",
      newValue: "Yr Wyddfa",
    },
  ]);
  assert.deepEqual(renamed, { "Yr Wyddfa": "Completed" });

  const renamedUnknown = getVirtualTripStatusMap({}, [
    {
      type: "rename",
      tagType: "Trip/Event",
      oldValue: "Ghost",
      newValue: "Spirit",
    },
  ]);
  assert.deepEqual(
    renamedUnknown,
    { Spirit: "Active" },
    "unknown trips default to Active",
  );

  const deleted = getVirtualTripStatusMap({ Snowdon: "Active" }, [
    { type: "delete", tagType: "Trip/Event", value: "Snowdon" },
  ]);
  assert.deepEqual(deleted, {});
});

test("getVirtualTripStatusMap handles Completed Investment through a rename", () => {
  const updated = getVirtualTripStatusMap({ "Kit Fund": "Investment" }, [
    {
      type: "updateTripStatus",
      oldValue: "Kit Fund",
      newValue: "Completed Investment",
    },
    {
      type: "rename",
      tagType: "Trip/Event",
      oldValue: "Kit Fund",
      newValue: "Kit Fund 2023",
    },
  ]);
  assert.deepEqual(updated, { "Kit Fund 2023": "Completed Investment" });
});

test("calculateDetailStats sums count, income and expense", () => {
  const stats = calculateDetailStats([
    { Income: "10.50", Expense: 0 },
    { Income: 0, Expense: "5.25" },
  ]);
  assert.equal(stats.count, 2);
  assertClose(stats.income, 10.5);
  assertClose(stats.expense, 5.25);
});

const baseTagsData = () => ({
  "Trip/Event": ["Snowdon", "Scafell"],
  Category: ["Transport", "Food"],
  Type: ["Day Walk"],
  TripTypeMap: { Snowdon: "Day Walk", Scafell: "Day Walk" },
  TripStatusMap: { Snowdon: "Active", Scafell: "Completed" },
});

const baseExpenses = () => [
  {
    Date: "2024-01-01",
    "Trip/Event": "Snowdon",
    Category: "Transport",
    Income: 100,
    Expense: 0,
  },
  {
    Date: "2024-01-02",
    "Trip/Event": "Snowdon",
    Category: "Food",
    Income: 0,
    Expense: 40,
  },
  {
    Date: "2024-01-03",
    "Trip/Event": "Scafell",
    Category: "Transport",
    Income: 0,
    Expense: 25,
  },
];

test("calculateTagStats aggregates per trip and category", () => {
  const { stats } = calculateTagStats(
    baseExpenses(),
    baseTagsData(),
    "all_time",
  );
  assert.deepEqual(stats["Trip/Event"]["Snowdon"], {
    count: 2,
    income: 100,
    expense: 40,
  });
  assert.deepEqual(stats["Trip/Event"]["Scafell"], {
    count: 1,
    income: 0,
    expense: 25,
  });
  assert.deepEqual(stats["Category"]["Transport"], {
    count: 2,
    income: 100,
    expense: 25,
  });
});

test("calculateTagStats rolls trip stats up into Types", () => {
  const { stats } = calculateTagStats(
    baseExpenses(),
    baseTagsData(),
    "all_time",
  );
  assert.deepEqual(stats["Type"]["Day Walk"], {
    count: 3,
    income: 100,
    expense: 65,
  });
});

test("calculateTagStats backfills zero stats for unused Types", () => {
  const tags = baseTagsData();
  tags.Type.push("Expedition");
  const { stats } = calculateTagStats(baseExpenses(), tags, "all_time");
  assert.deepEqual(stats["Type"]["Expedition"], {
    count: 0,
    income: 0,
    expense: 0,
  });
});

test("calculateTagStats rename merges into an existing tag", () => {
  const queue = [
    {
      type: "rename",
      tagType: "Category",
      oldValue: "Food",
      newValue: "Transport",
    },
  ];
  const { stats } = calculateTagStats(
    baseExpenses(),
    baseTagsData(),
    "all_time",
    queue,
  );
  assert.deepEqual(stats["Category"]["Transport"], {
    count: 3,
    income: 100,
    expense: 65,
  });
  assert.equal(stats["Category"]["Food"], undefined);
});

test("calculateTagStats rename into a new tag moves the stats", () => {
  const queue = [
    {
      type: "rename",
      tagType: "Trip/Event",
      oldValue: "Snowdon",
      newValue: "Yr Wyddfa",
    },
  ];
  const { stats, tripTypeMap } = calculateTagStats(
    baseExpenses(),
    baseTagsData(),
    "all_time",
    queue,
  );
  assert.deepEqual(stats["Trip/Event"]["Yr Wyddfa"], {
    count: 2,
    income: 100,
    expense: 40,
  });
  assert.equal(stats["Trip/Event"]["Snowdon"], undefined);
  assert.equal(
    tripTypeMap["Yr Wyddfa"],
    "Day Walk",
    "type mapping must follow the rename",
  );
  assert.equal(
    stats["Type"]["Day Walk"].count,
    3,
    "type rollup must still see renamed trips",
  );
});

test("calculateTagStats delete removes a tag's stats", () => {
  const queue = [{ type: "delete", tagType: "Category", value: "Food" }];
  const { stats } = calculateTagStats(
    baseExpenses(),
    baseTagsData(),
    "all_time",
    queue,
  );
  assert.equal(stats["Category"]["Food"], undefined);
});

test("optimizeQueue cancels add followed by delete of a new tag", () => {
  const queue = [
    { type: "add", tagType: "Category", value: "Gear" },
    { type: "delete", tagType: "Category", value: "Gear" },
  ];
  assert.deepEqual(optimizeQueue(queue), []);
});

test("optimizeQueue keeps delete when the tag existed originally", () => {
  const queue = [
    { type: "add", tagType: "Category", value: "Food" },
    { type: "delete", tagType: "Category", value: "Food" },
  ];
  const result = optimizeQueue(queue, { Category: ["Food"] });
  assert.equal(result.length, 1);
  assert.equal(result[0].type, "delete");
  assert.equal(result[0].value, "Food");
});

test("optimizeQueue collapses chained renames", () => {
  const queue = [
    { type: "rename", tagType: "Category", oldValue: "A", newValue: "B" },
    { type: "rename", tagType: "Category", oldValue: "B", newValue: "C" },
  ];
  const result = optimizeQueue(queue);
  assert.equal(result.length, 1);
  assert.equal(result[0].oldValue, "A");
  assert.equal(result[0].newValue, "C");
});

test("optimizeQueue removes circular renames entirely", () => {
  const queue = [
    { type: "rename", tagType: "Category", oldValue: "A", newValue: "B" },
    { type: "rename", tagType: "Category", oldValue: "B", newValue: "A" },
  ];
  assert.deepEqual(optimizeQueue(queue), []);
});

test("optimizeQueue turns rename+delete into delete of the original", () => {
  const queue = [
    { type: "rename", tagType: "Category", oldValue: "A", newValue: "B" },
    { type: "delete", tagType: "Category", value: "B" },
  ];
  const result = optimizeQueue(queue);
  assert.equal(result.length, 1);
  assert.equal(result[0].type, "delete");
  assert.equal(result[0].value, "A");
});

test("optimizeQueue turns add+rename into add of the new name", () => {
  const queue = [
    { type: "add", tagType: "Category", value: "A" },
    { type: "rename", tagType: "Category", oldValue: "A", newValue: "B" },
  ];
  const result = optimizeQueue(queue);
  assert.equal(result.length, 1);
  assert.equal(result[0].type, "add");
  assert.equal(result[0].value, "B");
});

test("optimizeQueue keeps only the last trip type/status update", () => {
  const typeResult = optimizeQueue([
    { type: "updateTripType", oldValue: "Snowdon", newValue: "Day Walk" },
    { type: "updateTripType", oldValue: "Snowdon", newValue: "Weekend" },
  ]);
  assert.equal(typeResult.length, 1);
  assert.equal(typeResult[0].newValue, "Weekend");

  const statusResult = optimizeQueue([
    { type: "updateTripStatus", oldValue: "Snowdon", newValue: "Completed" },
    { type: "updateTripStatus", oldValue: "Snowdon", newValue: "Investment" },
  ]);
  assert.equal(statusResult.length, 1);
  assert.equal(statusResult[0].newValue, "Investment");
});

test("formatOperationsForApi produces positional arrays", () => {
  const ops = formatOperationsForApi([
    { type: "add", tagType: "Category", value: "Gear" },
    { type: "delete", tagType: "Type", value: "Old" },
    { type: "rename", tagType: "Category", oldValue: "A", newValue: "B" },
    { type: "updateTripType", oldValue: "Snowdon", newValue: "Day Walk" },
    { type: "updateTripStatus", oldValue: "Snowdon", newValue: "Completed" },
    { type: "bogus", value: "x" },
  ]);
  assert.deepEqual(ops, [
    [null, "Gear", "add", "Category"],
    ["Old", null, "delete", "Type"],
    ["A", "B", "rename", "Category"],
    ["Snowdon", "Day Walk", "updateTripType", "Trip/Event"],
    ["Snowdon", "Completed", "updateTripStatus", "Trip/Event"],
  ]);
});

const SAVE_QUEUE = [
  { type: "add", tagType: "Category", value: "A" },
  { type: "add", tagType: "Category", value: "B" },
  { type: "add", tagType: "Category", value: "C" },
  { type: "add", tagType: "Category", value: "D" },
];

const timeoutError = () => {
  const err = new Error("Request timed out.");
  err.code = "TIMEOUT";
  return err;
};

test("resolveSaveFailure: TIMEOUT drops the queue, leaves edit mode, counts ops", () => {
  const queue = [...SAVE_QUEUE, ...SAVE_QUEUE]; // 8 ops, chunks of 3
  const result = resolveSaveFailure(queue, 3, 3, timeoutError());
  assert.deepEqual(result.remainingQueue, []);
  assert.equal(result.exitEditMode, true);
  assert.match(result.message, /3 of 8 operations were saved/);
  assert.match(result.message, /next 3 may or may not/);
  assert.match(result.message, /2 were never sent/);
});

test("resolveSaveFailure: TIMEOUT on the last chunk", () => {
  const result = resolveSaveFailure(SAVE_QUEUE, 2, 10, timeoutError());
  assert.match(result.message, /next 2 may or may not/);
  assert.match(result.message, /0 were never sent/);
});

test("resolveSaveFailure: rejection with appliedOperations keeps the right tail", () => {
  const err = new Error("Operation failed at index 1");
  err.response = { success: false, appliedOperations: [{ index: 0 }] };
  const result = resolveSaveFailure(SAVE_QUEUE, 2, 2, err);
  assert.deepEqual(result.remainingQueue, SAVE_QUEUE.slice(3));
  assert.equal(result.exitEditMode, false);
  assert.match(result.message, /3 of 4 operations were saved/);
});

test("resolveSaveFailure: rejection with no applied ops keeps the unprocessed tail", () => {
  const result = resolveSaveFailure(
    SAVE_QUEUE,
    2,
    2,
    new Error("Tag already exists."),
  );
  assert.deepEqual(result.remainingQueue, SAVE_QUEUE.slice(2));
  assert.equal(result.exitEditMode, false);
  assert.match(result.message, /Tag already exists/);
});

test("resolveSaveFailure: NETWORK keeps every unconfirmed op pending", () => {
  const err = new Error("Network error during API request.");
  err.code = "NETWORK";
  const queue = [...SAVE_QUEUE, ...SAVE_QUEUE]; // 8 ops, chunks of 3
  const result = resolveSaveFailure(queue, 3, 3, err);
  assert.deepEqual(result.remainingQueue, queue.slice(3));
  assert.equal(result.exitEditMode, false);
  assert.match(result.message, /3 of 8 operations were saved/);
  assert.match(result.message, /next 3 may or may not/);
});

// --- Phase 12: Committee-year resolution and tag filtering ---

test("createDefaultTagFilters and normaliseTagFilters handle statuses, sets and collapse rules", () => {
  assert.deepEqual(createDefaultTagFilters(), {
    statuses: [...TRIP_STATUSES],
    years: null,
  });

  assert.deepEqual(normaliseTagFilters(null, ["26/27", "25/26"]), {
    statuses: [...TRIP_STATUSES],
    years: null,
  });

  assert.deepEqual(
    normaliseTagFilters(
      { statuses: ["Completed", "Unknown", "Active"], years: null },
      ["26/27", "25/26"],
    ),
    {
      statuses: ["Active", "Completed"],
      years: null,
    },
  );

  // Explicit Set reconciled against availableYears and collapsed to null when all are selected
  assert.deepEqual(
    normaliseTagFilters(
      {
        statuses: new Set(TRIP_STATUSES),
        years: new Set(["25/26", "26/27", "22/23"]),
      },
      ["26/27", "25/26"],
    ),
    {
      statuses: [...TRIP_STATUSES],
      years: null,
    },
  );

  // Narrowed explicit year selection stays an array
  assert.deepEqual(
    normaliseTagFilters(
      { statuses: [...TRIP_STATUSES], years: new Set(["25/26", "22/23"]) },
      ["26/27", "25/26"],
    ),
    {
      statuses: [...TRIP_STATUSES],
      years: ["25/26"],
    },
  );

  // Explicit empty selections are preserved even when availableYears is empty
  assert.deepEqual(
    normaliseTagFilters({ statuses: [], years: [] }, ["26/27"]),
    { statuses: [], years: [] },
  );
  assert.deepEqual(normaliseTagFilters({ statuses: [], years: [] }, []), {
    statuses: [],
    years: [],
  });
  assert.deepEqual(
    normaliseTagFilters({ statuses: [...TRIP_STATUSES], years: ["25/26"] }, []),
    { statuses: [...TRIP_STATUSES], years: ["25/26"] },
  );
});

test("isTagFilterActive detects narrowed status, year, empty selection and timeframe", () => {
  const available = ["26/27", "25/26", NO_COMMITTEE_YEAR];
  assert.equal(
    isTagFilterActive(createDefaultTagFilters(), "all_time", available),
    false,
  );
  assert.equal(
    isTagFilterActive(
      { statuses: [...TRIP_STATUSES], years: [...available] },
      "all_time",
      available,
    ),
    false,
    "selecting every available year collapses to unfiltered",
  );
  assert.equal(
    isTagFilterActive(createDefaultTagFilters(), "past_30_days", available),
    true,
  );
  assert.equal(
    isTagFilterActive(
      { statuses: ["Active"], years: null },
      "all_time",
      available,
    ),
    true,
  );
  assert.equal(
    isTagFilterActive(
      { statuses: [...TRIP_STATUSES], years: ["26/27"] },
      "all_time",
      available,
    ),
    true,
  );
  assert.equal(
    isTagFilterActive(
      { statuses: [...TRIP_STATUSES], years: [] },
      "all_time",
      available,
    ),
    true,
  );
  assert.equal(
    isTagFilterActive(
      { statuses: [...TRIP_STATUSES], years: [] },
      "all_time",
      [],
    ),
    true,
  );
});

test("resolveTripCommitteeYear prioritises Trip Type over Trip/Event name with NO_COMMITTEE_YEAR fallback", () => {
  assert.equal(
    resolveTripCommitteeYear("Pre-booking 24/25", "Trips 25/26"),
    "25/26",
  );
  assert.equal(
    resolveTripCommitteeYear("Glenridding Oct 2025", "Trips 2025-2026"),
    "25/26",
  );
  assert.equal(resolveTripCommitteeYear("Social 25/26", "Socials"), "25/26");
  assert.equal(resolveTripCommitteeYear("Social 26/27", ""), "26/27");
  assert.equal(
    resolveTripCommitteeYear("General Kit", "Equipment"),
    NO_COMMITTEE_YEAR,
  );
  assert.equal(
    resolveTripCommitteeYear("General Kit", null),
    NO_COMMITTEE_YEAR,
  );
});

test("getAvailableTagYears scans Trip Types and Trip/Events newest-first and stays prototype-safe", () => {
  const datedOnly = {
    Type: ["Trips 24/25", "Trips 26/27"],
    "Trip/Event": ["Snowdon", "Social 25/26"],
    Category: ["General"],
    TripTypeMap: { Snowdon: "Trips 24/25" },
    TripStatusMap: {},
  };
  assert.deepEqual(getAvailableTagYears(datedOnly), {
    availableYears: ["26/27", "25/26", "24/25"],
    currentYear: "26/27",
  });

  const withUndatedAndProto = {
    Type: ["Trips 25/26", "Socials", null, 42],
    "Trip/Event": [
      "toString",
      "constructor",
      "valueOf",
      "Snowdon",
      "Old 99/00",
    ],
    TripTypeMap: {
      Snowdon: "Trips 25/26",
      toString: "Trips 25/26",
    },
    TripStatusMap: {},
  };
  assert.deepEqual(getAvailableTagYears(withUndatedAndProto), {
    availableYears: ["25/26", "99/00", NO_COMMITTEE_YEAR],
    currentYear: "25/26",
  });

  assert.deepEqual(
    getAvailableTagYears({ Type: [], "Trip/Event": [], Category: ["Food"] }),
    { availableYears: [], currentYear: null },
  );
});

test("getCommittedTripFilterValues and matchesTripFilters handle prototype names and D-026 pending edits", () => {
  const committed = {
    Type: ["Trips 25/26", "Trips 26/27"],
    "Trip/Event": ["Snowdon", "toString", "constructor", "valueOf"],
    TripTypeMap: {
      Snowdon: "Trips 25/26",
      valueOf: "Trips 26/27",
    },
    TripStatusMap: {
      Snowdon: "Active",
      valueOf: "Completed",
    },
  };

  // Prototype names without own entries must not inherit Object.prototype values (E-035)
  assert.deepEqual(getCommittedTripFilterValues(committed, "toString"), {
    status: "Active",
    tripType: "",
    year: NO_COMMITTEE_YEAR,
  });
  assert.deepEqual(getCommittedTripFilterValues(committed, "constructor"), {
    status: "Active",
    tripType: "",
    year: NO_COMMITTEE_YEAR,
  });
  // Own entry for prototype-named key is respected
  assert.deepEqual(getCommittedTripFilterValues(committed, "valueOf"), {
    status: "Completed",
    tripType: "Trips 26/27",
    year: "26/27",
  });

  // Pending status, Type and rename edits stay anchored to committed values (D-026)
  const queue = [
    { type: "updateTripStatus", oldValue: "Snowdon", newValue: "Completed" },
    { type: "updateTripType", oldValue: "Snowdon", newValue: "Trips 26/27" },
    {
      type: "rename",
      tagType: "Trip/Event",
      oldValue: "Snowdon",
      newValue: "Yr Wyddfa 26/27",
    },
  ];
  assert.deepEqual(
    getCommittedTripFilterValues(committed, "Yr Wyddfa 26/27", queue),
    {
      status: "Active",
      tripType: "Trips 25/26",
      year: "25/26",
    },
  );
  assert.equal(
    matchesTripFilters(committed, "Yr Wyddfa 26/27", queue, {
      statuses: ["Active"],
      years: ["25/26"],
    }),
    true,
  );
  assert.equal(
    matchesTripFilters(committed, "Yr Wyddfa 26/27", queue, {
      statuses: ["Completed"],
      years: ["26/27"],
    }),
    false,
  );
});

const filteringTagsData = () => ({
  Type: ["Trips 25/26", "Trips 26/27", "Socials", "Unused 25/26"],
  "Trip/Event": [
    "Snowdon",
    "Scafell",
    "Lakes",
    "Pub Night 25/26",
    "Kit Fund",
    "toString",
  ],
  Category: ["Transport", "Food"],
  TripTypeMap: {
    Snowdon: "Trips 25/26",
    Scafell: "Trips 25/26",
    Lakes: "Trips 26/27",
    "Pub Night 25/26": "Socials",
    "Kit Fund": "Socials",
  },
  TripStatusMap: {
    Snowdon: "Active",
    Scafell: "Completed",
    Lakes: "Active",
    "Pub Night 25/26": "Active",
    "Kit Fund": "Investment",
  },
});

const filteringExpenses = () => [
  {
    Date: "2025-10-01",
    "Trip/Event": "Snowdon",
    Category: "Transport",
    Income: 100,
    Expense: 20,
  },
  {
    Date: "2025-10-02",
    "Trip/Event": "Scafell",
    Category: "Transport",
    Income: 50,
    Expense: 30,
  },
  {
    Date: "2026-04-01",
    "Trip/Event": "Lakes",
    Category: "Food",
    Income: 80,
    Expense: 10,
  },
  {
    Date: "2025-11-01",
    "Trip/Event": "Pub Night 25/26",
    Category: "Food",
    Income: 40,
    Expense: 15,
  },
  {
    Date: "2025-11-02",
    "Trip/Event": "Kit Fund",
    Category: "Food",
    Income: 0,
    Expense: 60,
  },
  {
    Date: "2025-11-03",
    "Trip/Event": "toString",
    Category: "Food",
    Income: 12,
    Expense: 2,
  },
];

test("calculateTagStats with filterOptions rolls only matching trips into Types and returns matchingTripSet", () => {
  const tags = filteringTagsData();
  const expenses = filteringExpenses();

  // Omitted filterOptions keeps existing behaviour
  const unfiltered = calculateTagStats(expenses, tags, "all_time");
  assert.equal(unfiltered.matchingTripSet, null);
  assert.deepEqual(unfiltered.stats.Type["Trips 25/26"], {
    count: 2,
    income: 150,
    expense: 50,
  });
  assert.deepEqual(unfiltered.stats["Trip/Event"]["toString"], {
    count: 1,
    income: 12,
    expense: 2,
  });

  // Filter to Active trips in 25/26 only
  const filtered = calculateTagStats(expenses, tags, "all_time", [], false, {
    statuses: ["Active"],
    years: ["25/26"],
    committedTagsData: tags,
  });

  // Trips 25/26 includes Snowdon (Active) but excludes Scafell (Completed)
  assert.deepEqual(filtered.stats.Type["Trips 25/26"], {
    count: 1,
    income: 100,
    expense: 20,
  });
  // Socials includes Pub Night 25/26 (fallback year 25/26, Active) but excludes Kit Fund (No year, Investment)
  assert.deepEqual(filtered.stats.Type["Socials"], {
    count: 1,
    income: 40,
    expense: 15,
  });
  // Non-matching and unused Types still receive zero-stat entries
  assert.deepEqual(filtered.stats.Type["Trips 26/27"], {
    count: 0,
    income: 0,
    expense: 0,
  });
  assert.deepEqual(filtered.stats.Type["Unused 25/26"], {
    count: 0,
    income: 0,
    expense: 0,
  });
  // Trip/Event stats stay intact for row display
  assert.deepEqual(filtered.stats["Trip/Event"]["Scafell"], {
    count: 1,
    income: 50,
    expense: 30,
  });
  // matchingTripSet contains the exact filtered trips
  assert.deepEqual([...filtered.matchingTripSet].sort(), [
    "Pub Night 25/26",
    "Snowdon",
  ]);
});

test("calculateTagStats with filterOptions honours committedTagsData for pending edits (D-026)", () => {
  const committed = filteringTagsData();
  const localTags = structuredClone(committed);
  localTags.TripStatusMap.Snowdon = "Completed";
  const queue = [
    { type: "updateTripStatus", oldValue: "Snowdon", newValue: "Completed" },
  ];

  const filtered = calculateTagStats(
    filteringExpenses(),
    localTags,
    "all_time",
    queue,
    true,
    {
      statuses: ["Active"],
      years: ["25/26"],
      committedTagsData: committed,
    },
  );

  // Snowdon still counts under its committed Active status until save
  assert.equal(filtered.matchingTripSet.has("Snowdon"), true);
  assert.deepEqual(filtered.stats.Type["Trips 25/26"], {
    count: 1,
    income: 100,
    expense: 20,
  });
});

test("filterVisibleTags keeps Categories unaffected by status, year or timeframe filters", () => {
  const tags = filteringTagsData();
  const visible = filterVisibleTags({
    tagType: "Category",
    tagsList: tags.Category,
    tagsData: tags,
    filters: { statuses: [], years: [] },
    timeframe: "past_30_days",
    isEditMode: false,
    searchTerm: "foo",
  });
  assert.deepEqual(visible, ["Food"]);
});

test("filterVisibleTags applies 3A empty-Type hiding outside Edit Mode and preserves 0-use Types when unfiltered", () => {
  const tags = filteringTagsData();
  const expenses = filteringExpenses();

  // Default unfiltered view keeps 0-use Types visible (3A)
  const unfilteredStats = calculateTagStats(expenses, tags, "all_time").stats;
  assert.deepEqual(
    filterVisibleTags({
      tagType: "Type",
      tagsList: tags.Type,
      stats: unfilteredStats,
      tagsData: tags,
      filters: createDefaultTagFilters(),
      timeframe: "all_time",
      isEditMode: false,
    }),
    ["Trips 25/26", "Trips 26/27", "Socials", "Unused 25/26"],
  );

  // Narrowed status + year hides Types with 0 matching transactions
  const narrowedFilters = { statuses: ["Active"], years: ["25/26"] };
  const narrowedStats = calculateTagStats(
    expenses,
    tags,
    "all_time",
    [],
    false,
    { ...narrowedFilters, committedTagsData: tags },
  ).stats;
  assert.deepEqual(
    filterVisibleTags({
      tagType: "Type",
      tagsList: tags.Type,
      stats: narrowedStats,
      tagsData: tags,
      filters: narrowedFilters,
      timeframe: "all_time",
      isEditMode: false,
    }),
    ["Trips 25/26", "Socials"],
  );

  // Narrowed timeframe alone also activates 3A hiding for 0-use Types
  const emptyStats = { "Trip/Event": {}, Category: {}, Type: {} };
  assert.deepEqual(
    filterVisibleTags({
      tagType: "Type",
      tagsList: tags.Type,
      stats: emptyStats,
      tagsData: tags,
      filters: createDefaultTagFilters(),
      timeframe: "past_30_days",
      isEditMode: false,
    }),
    [],
  );

  // Explicit empty status/year selection hides all Trip/Event and Type rows safely
  assert.deepEqual(
    filterVisibleTags({
      tagType: "Trip/Event",
      tagsList: tags["Trip/Event"],
      stats: emptyStats,
      tagsData: tags,
      filters: { statuses: [], years: null },
      timeframe: "all_time",
      isEditMode: false,
    }),
    [],
  );
  assert.deepEqual(
    filterVisibleTags({
      tagType: "Type",
      tagsList: tags.Type,
      stats: emptyStats,
      tagsData: tags,
      filters: { statuses: [...TRIP_STATUSES], years: [] },
      timeframe: "all_time",
      isEditMode: false,
    }),
    [],
  );
});

test("filterVisibleTags in Edit Mode keeps 0-use Types and newly queued add tags visible, and respects D-026", () => {
  const tags = filteringTagsData();
  const emptyStats = { "Trip/Event": {}, Category: {}, Type: {} };

  // Edit Mode on Type tab with narrowed year keeps 0-use Type of that year plus newly added Type
  const typeQueue = [
    { type: "add", tagType: "Type", value: "Brand New 26/27" },
  ];
  assert.deepEqual(
    filterVisibleTags({
      tagType: "Type",
      tagsList: [...tags.Type, "Brand New 26/27"],
      stats: emptyStats,
      tagsData: tags,
      queue: typeQueue,
      filters: { statuses: ["Active"], years: ["25/26"] },
      timeframe: "all_time",
      isEditMode: true,
    }),
    ["Trips 25/26", "Unused 25/26", "Brand New 26/27"],
  );

  // Edit Mode on Type tab with years: null (even when status is narrowed) keeps all Types visible
  assert.deepEqual(
    filterVisibleTags({
      tagType: "Type",
      tagsList: tags.Type,
      stats: emptyStats,
      tagsData: tags,
      filters: { statuses: ["Active"], years: null },
      timeframe: "all_time",
      isEditMode: true,
    }),
    tags.Type,
  );

  // Edit Mode on Trip/Event keeps newly queued add (and add+rename) visible even when excluded by filters,
  // and keeps pending status/Type/rename edits anchored to committed values (D-026)
  const tripQueue = [
    { type: "add", tagType: "Trip/Event", value: "Draft Trip" },
    {
      type: "rename",
      tagType: "Trip/Event",
      oldValue: "Draft Trip",
      newValue: "Draft Trip Renamed",
    },
    { type: "updateTripStatus", oldValue: "Snowdon", newValue: "Completed" },
    { type: "updateTripType", oldValue: "Snowdon", newValue: "Trips 26/27" },
    {
      type: "rename",
      tagType: "Trip/Event",
      oldValue: "Snowdon",
      newValue: "Yr Wyddfa",
    },
  ];
  const visibleTrips = filterVisibleTags({
    tagType: "Trip/Event",
    tagsList: ["Yr Wyddfa", "Scafell", "Lakes", "Draft Trip Renamed"],
    tagsData: tags,
    queue: tripQueue,
    filters: { statuses: ["Active"], years: ["25/26"] },
    timeframe: "all_time",
    isEditMode: true,
  });
  assert.deepEqual(visibleTrips, ["Yr Wyddfa", "Draft Trip Renamed"]);
});

test("renaming a Trip Type to another committee year in Edit Mode retains the committed year until save (D-026)", () => {
  // Unused 25/26 is the sole tag in 25/26, alongside a 24/25 Type so 25/26 is an active narrow filter
  const tags = {
    Type: ["Unused 25/26", "Trips 24/25"],
    "Trip/Event": [],
    Category: [],
    TripTypeMap: {},
    TripStatusMap: {},
  };
  const queue = [
    {
      type: "rename",
      tagType: "Type",
      oldValue: "Unused 25/26",
      newValue: "Unused 26/27",
    },
  ];

  // Committed year 25/26 stays in availableYears until saved
  assert.deepEqual(getAvailableTagYears(tags, queue), {
    availableYears: ["25/26", "24/25"],
    currentYear: "25/26",
  });

  // Filtering to 25/26 in Edit Mode keeps the renamed Trip Type visible instead of vanishing mid-edit
  const visibleTypes = filterVisibleTags({
    tagType: "Type",
    tagsList: ["Unused 26/27", "Trips 24/25"],
    stats: { "Trip/Event": {}, Category: {}, Type: {} },
    tagsData: tags,
    queue,
    filters: { statuses: [...TRIP_STATUSES], years: ["25/26"] },
    timeframe: "all_time",
    isEditMode: true,
  });
  assert.deepEqual(visibleTypes, ["Unused 26/27"]);
});
