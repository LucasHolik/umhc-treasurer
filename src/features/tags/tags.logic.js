import {
  filterTransactionsByTimeframe,
  parseAmount,
} from "../../core/utils.js";
import {
  TRIP_STATUS,
  TRIP_STATUSES,
  normaliseTripStatus,
} from "../../core/trip-status.js";
import {
  NO_COMMITTEE_YEAR,
  extractCommitteeYear,
  compareCommitteeYears,
  getLatestCommitteeYear,
} from "../../core/committee-year.js";

const hasOwn = (obj, key) =>
  Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key);

const getOwnString = (obj, key) => {
  if (!hasOwn(obj, key)) return "";
  const value = obj[key];
  return typeof value === "string" ? value : "";
};

const resolveCommittedTagName = (tag, queue, tagType) => {
  let committedTag = tag;
  if (Array.isArray(queue)) {
    for (let i = queue.length - 1; i >= 0; i -= 1) {
      const op = queue[i];
      if (
        op?.type === "rename" &&
        op.tagType === tagType &&
        op.newValue === committedTag
      ) {
        committedTag = op.oldValue;
      }
    }
  }
  return committedTag;
};

const getNewlyAddedTags = (queue, tagType) => {
  const added = new Set();
  if (!Array.isArray(queue)) return added;

  queue.forEach((op) => {
    if (!op || op.tagType !== tagType) return;
    if (op.type === "add" && typeof op.value === "string") {
      added.add(op.value);
    } else if (op.type === "delete" && typeof op.value === "string") {
      added.delete(op.value);
    } else if (
      op.type === "rename" &&
      typeof op.oldValue === "string" &&
      typeof op.newValue === "string"
    ) {
      if (added.has(op.oldValue)) {
        added.delete(op.oldValue);
        added.add(op.newValue);
      }
    }
  });

  return added;
};

const toIterableArray = (value) => {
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

const isValidFilterYear = (value) =>
  value === NO_COMMITTEE_YEAR ||
  (typeof value === "string" && extractCommitteeYear(value) === value);

/**
 * Calculates a "virtual" TripTypeMap by applying pending queue operations
 * to the original map.
 *
 * @param {Object} originalMap - The original TripTypeMap from store
 * @param {Array} queue - Array of pending operations
 * @returns {Object} A new TripTypeMap with operations applied
 */
export const getVirtualTripTypeMap = (originalMap, queue) => {
  let virtualMap = { ...(originalMap || {}) };

  if (!queue || queue.length === 0) return virtualMap;

  queue.forEach((op) => {
    if (op.type === "updateTripType") {
      if (!op.newValue || op.newValue === "") {
        delete virtualMap[op.oldValue];
      } else {
        virtualMap[op.oldValue] = op.newValue;
      }
    }
    // Handle renames/deletes for Trip names in the Map
    if (op.type === "rename" && op.tagType === "Trip/Event") {
      if (hasOwn(virtualMap, op.oldValue) && virtualMap[op.oldValue]) {
        virtualMap[op.newValue] = virtualMap[op.oldValue];
        delete virtualMap[op.oldValue];
      }
    }
    if (op.type === "delete" && op.tagType === "Trip/Event") {
      delete virtualMap[op.value];
    }

    // Handle renames/deletes for the Types themselves (affects the map values)
    if (op.type === "rename" && op.tagType === "Type") {
      Object.keys(virtualMap).forEach((key) => {
        if (virtualMap[key] === op.oldValue) {
          virtualMap[key] = op.newValue;
        }
      });
    }
    if (op.type === "delete" && op.tagType === "Type") {
      Object.keys(virtualMap).forEach((key) => {
        if (virtualMap[key] === op.value) {
          delete virtualMap[key];
        }
      });
    }
  });

  return virtualMap;
};

/**
 * Calculates a virtual list of tags (Category, Type, etc) based on pending operations.
 * @param {Array} originalList
 * @param {Array} queue
 * @param {string} tagType
 * @returns {Array}
 */
export const getVirtualTagList = (originalList, queue, tagType) => {
  let virtualList = [...(originalList || [])];
  if (!queue || queue.length === 0) return virtualList;

  queue.forEach((op) => {
    if (op.tagType === tagType) {
      if (op.type === "add") {
        if (!virtualList.includes(op.value)) virtualList.push(op.value);
      } else if (op.type === "delete") {
        virtualList = virtualList.filter((v) => v !== op.value);
      } else if (op.type === "rename") {
        virtualList = virtualList
          .map((v) => (v === op.oldValue ? op.newValue : v))
          .filter((v, i, arr) => arr.indexOf(v) === i);
      }
    }
  });
  return virtualList;
};

/**
 * Calculates a "virtual" TripStatusMap by applying pending queue operations.
 *
 * @param {Object} originalMap - The original TripStatusMap from store
 * @param {Array} queue - Array of pending operations
 * @returns {Object} A new TripStatusMap with operations applied
 */
export const getVirtualTripStatusMap = (originalMap, queue) => {
  let virtualMap = { ...(originalMap || {}) };

  if (!queue || queue.length === 0) return virtualMap;

  queue.forEach((op) => {
    if (op.type === "updateTripStatus") {
      virtualMap[op.oldValue] = op.newValue;
    }
    // Handle renames/deletes for Status Map
    if (op.type === "rename" && op.tagType === "Trip/Event") {
      const status =
        (hasOwn(virtualMap, op.oldValue) && virtualMap[op.oldValue]) ||
        TRIP_STATUS.ACTIVE;
      delete virtualMap[op.oldValue];
      virtualMap[op.newValue] = status;
    }
    if (op.type === "delete" && op.tagType === "Trip/Event") {
      delete virtualMap[op.value];
    }
    // New trips default to Active
    if (op.type === "add" && op.tagType === "Trip/Event") {
      virtualMap[op.value] = TRIP_STATUS.ACTIVE;
    }
  });

  return virtualMap;
};

/**
 * Returns the committed Status and Type of a Trip/Event tag for table sort
 * keys. Pending status and Type changes are ignored so editing a cell does not
 * move the row until the saved data reloads. A pending Trip/Event rename is
 * resolved back to its committed name so renaming a tag keeps its committed
 * sort value too.
 *
 * Exported for the Trip/Event table's sort columns.
 *
 * @param {Object} tagsData - Tags data from the store.
 * @param {string} tag - Trip/Event tag name.
 * @param {Array} [queue] - Pending tag operations.
 * @returns {{ status: string, tripType: string }}
 */
export const getCommittedTripSortValues = (tagsData, tag, queue = []) => {
  const committedTag = resolveCommittedTagName(tag, queue, "Trip/Event");
  const rawStatus = hasOwn(tagsData?.TripStatusMap, committedTag)
    ? tagsData.TripStatusMap[committedTag]
    : undefined;

  return {
    status: normaliseTripStatus(rawStatus),
    tripType: getOwnString(tagsData?.TripTypeMap, committedTag),
  };
};

/**
 * Returns the default unfiltered tag filter state.
 * `years: null` means all available committee years are selected.
 *
 * @returns {{ statuses: string[], years: null }}
 */
export const createDefaultTagFilters = () => ({
  statuses: [...TRIP_STATUSES],
  years: null,
});

/**
 * Normalises a tag filter object against the available committee years.
 * Unknown statuses are dropped, `years: null` stays null (all years), explicit
 * year collections are reconciled against `availableYears` and collapsed back
 * to `null` only when every available year is selected and `availableYears` is
 * non-empty, and an explicit empty selection `[]` is preserved.
 *
 * @param {Object|null|undefined} filters
 * @param {Iterable<string>} [availableYears]
 * @returns {{ statuses: string[], years: string[]|null }}
 */
export const normaliseTagFilters = (filters, availableYears = []) => {
  if (!filters || typeof filters !== "object") {
    return createDefaultTagFilters();
  }

  let statuses;
  if (filters.statuses == null) {
    statuses = [...TRIP_STATUSES];
  } else {
    const rawStatuses = toIterableArray(filters.statuses);
    if (rawStatuses === null) {
      statuses = [...TRIP_STATUSES];
    } else {
      const statusSet = new Set(rawStatuses);
      statuses = TRIP_STATUSES.filter((status) => statusSet.has(status));
    }
  }

  const rawAvailable = toIterableArray(availableYears) || [];
  const availableList = [];
  const availableSet = new Set();
  rawAvailable.forEach((year) => {
    if (isValidFilterYear(year) && !availableSet.has(year)) {
      availableSet.add(year);
      availableList.push(year);
    }
  });

  let years = null;
  if (filters.years !== null && filters.years !== undefined) {
    const rawYears = toIterableArray(filters.years);
    if (rawYears !== null) {
      const selectedSet = new Set(rawYears.filter(isValidFilterYear));
      if (availableList.length > 0) {
        const reconciled = availableList.filter((year) =>
          selectedSet.has(year),
        );
        years = reconciled.length === availableList.length ? null : reconciled;
      } else {
        years = [...selectedSet];
      }
    }
  }

  return { statuses, years };
};

/**
 * Returns true if any filter is narrowing the Tags view beyond the default
 * (all four statuses, all available years, and `all_time` timeframe).
 *
 * @param {Object|null|undefined} filters
 * @param {string} [timeframe="all_time"]
 * @param {Iterable<string>} [availableYears=[]]
 * @returns {boolean}
 */
export const isTagFilterActive = (
  filters,
  timeframe = "all_time",
  availableYears = [],
) => {
  const effectiveTimeframe = timeframe || "all_time";
  if (effectiveTimeframe !== "all_time") return true;

  const normalised = normaliseTagFilters(filters, availableYears);
  if (normalised.statuses.length < TRIP_STATUSES.length) return true;
  if (normalised.years !== null) return true;

  return false;
};

/**
 * Resolves a Trip/Event tag's committee year from its committed Trip Type
 * first, falling back to the Trip/Event's own name, or NO_COMMITTEE_YEAR when
 * neither carries a valid N/N+1 year pair.
 *
 * @param {*} tripName
 * @param {*} committedTripType
 * @returns {string}
 */
export const resolveTripCommitteeYear = (tripName, committedTripType) => {
  const typeYear = extractCommitteeYear(committedTripType);
  if (typeYear) return typeYear;

  const tripYear = extractCommitteeYear(tripName);
  if (tripYear) return tripYear;

  return NO_COMMITTEE_YEAR;
};

/**
 * Returns the committed Status, Trip Type and resolved committee year for a
 * Trip/Event tag (honouring D-026 so unsaved edits do not move or hide rows
 * before Save). Uses own-property lookups so prototype names stay safe (E-035).
 *
 * @param {Object} tagsData - Committed tags data from the store.
 * @param {string} tag - Trip/Event tag name.
 * @param {Array} [queue=[]] - Pending tag operations.
 * @returns {{ status: string, tripType: string, year: string }}
 */
export const getCommittedTripFilterValues = (tagsData, tag, queue = []) => {
  const committedTag = resolveCommittedTagName(tag, queue, "Trip/Event");
  const { status, tripType } = getCommittedTripSortValues(tagsData, tag, queue);
  const year = resolveTripCommitteeYear(committedTag, tripType);
  return { status, tripType, year };
};

/**
 * Scans Trip Types and Trip/Events to collect all detected committee years
 * (sorted newest-first with NO_COMMITTEE_YEAR last when present) and the latest
 * detected YY/YY year.
 *
 * @param {Object} tagsData - Committed tags data from the store.
 * @param {Array} [queue=[]] - Pending tag operations.
 * @returns {{ availableYears: string[], currentYear: string|null }}
 */
export const getAvailableTagYears = (tagsData, queue = []) => {
  const yearSet = new Set();

  const virtualTypes = getVirtualTagList(tagsData?.["Type"], queue, "Type");
  virtualTypes.forEach((typeName) => {
    if (typeof typeName !== "string" || typeName === "") return;
    const committedTypeName = resolveCommittedTagName(typeName, queue, "Type");
    yearSet.add(extractCommitteeYear(committedTypeName) || NO_COMMITTEE_YEAR);
  });

  const virtualTrips = getVirtualTagList(
    tagsData?.["Trip/Event"],
    queue,
    "Trip/Event",
  );
  virtualTrips.forEach((tripName) => {
    if (typeof tripName !== "string" || tripName === "") return;
    const { year } = getCommittedTripFilterValues(tagsData, tripName, queue);
    yearSet.add(year);
  });

  const availableYears = [...yearSet].sort(compareCommitteeYears);
  const currentYear = getLatestCommitteeYear(availableYears);

  return { availableYears, currentYear };
};

/**
 * Checks whether a Trip/Event tag matches the active status and committee-year
 * filters using its committed values (D-026).
 *
 * @param {Object} tagsData - Committed tags data from the store.
 * @param {string} tripName - Trip/Event tag name.
 * @param {Array} [queue=[]] - Pending tag operations.
 * @param {Object|null|undefined} filters - Active filter object.
 * @returns {boolean}
 */
export const matchesTripFilters = (
  tagsData,
  tripName,
  queue = [],
  filters = null,
) => {
  if (typeof tripName !== "string") return false;
  if (!filters || typeof filters !== "object") return true;

  const normalised = normaliseTagFilters(filters);
  const { status, year } = getCommittedTripFilterValues(
    tagsData,
    tripName,
    queue,
  );

  if (!normalised.statuses.includes(status)) return false;
  if (normalised.years !== null && !normalised.years.includes(year)) {
    return false;
  }

  return true;
};

/**
 * Returns the visible tag names for the active Tags tab, applying search,
 * status/year filtering, Edit Mode exemptions and empty Trip Type hiding (3A).
 *
 * @param {Object} options
 * @param {string} options.tagType - "Category" | "Trip/Event" | "Type"
 * @param {Array} [options.tagsList]
 * @param {Object} [options.stats]
 * @param {Object} [options.tagsData] - Committed tags data from the store.
 * @param {Array} [options.queue]
 * @param {Object|null} [options.filters]
 * @param {string} [options.timeframe]
 * @param {boolean} [options.isEditMode]
 * @param {string} [options.searchTerm]
 * @returns {string[]}
 */
export const filterVisibleTags = ({
  tagType,
  tagsList = [],
  stats = null,
  tagsData = {},
  queue = [],
  filters = null,
  timeframe = "all_time",
  isEditMode = false,
  searchTerm = "",
} = {}) => {
  const safeList = Array.isArray(tagsList)
    ? tagsList.filter((tag) => typeof tag === "string")
    : [];
  const needle = typeof searchTerm === "string" ? searchTerm.toLowerCase() : "";
  const searchMatched = needle
    ? safeList.filter((tag) => tag.toLowerCase().includes(needle))
    : safeList;

  if (tagType === "Category") {
    return searchMatched;
  }

  const { availableYears } = getAvailableTagYears(tagsData, queue);
  const normalisedFilters = normaliseTagFilters(filters, availableYears);

  if (tagType === "Trip/Event") {
    const newlyAddedTrips = isEditMode
      ? getNewlyAddedTags(queue, "Trip/Event")
      : null;

    return searchMatched.filter((tripName) => {
      if (newlyAddedTrips && newlyAddedTrips.has(tripName)) return true;
      return matchesTripFilters(tagsData, tripName, queue, normalisedFilters);
    });
  }

  if (tagType === "Type") {
    if (isEditMode) {
      if (normalisedFilters.years === null) {
        return searchMatched;
      }

      const newlyAddedTypes = getNewlyAddedTags(queue, "Type");
      return searchMatched.filter((typeName) => {
        if (newlyAddedTypes.has(typeName)) return true;
        const committedTypeName = resolveCommittedTagName(
          typeName,
          queue,
          "Type",
        );
        const typeYear =
          extractCommitteeYear(committedTypeName) || NO_COMMITTEE_YEAR;
        return normalisedFilters.years.includes(typeYear);
      });
    }

    if (!isTagFilterActive(normalisedFilters, timeframe, availableYears)) {
      return searchMatched;
    }

    const typeStatsMap = stats?.["Type"];
    return searchMatched.filter((typeName) => {
      const entry = hasOwn(typeStatsMap, typeName)
        ? typeStatsMap[typeName]
        : null;
      return (entry?.count || 0) > 0;
    });
  }

  return searchMatched;
};

/**
 * Calculates count, income, and expense stats for a list of transactions.
 * Used by TagsDetails.
 *
 * @param {Array} transactions
 * @returns {Object} { count, income, expense }
 */
export const calculateDetailStats = (transactions) => {
  let count = 0;
  let income = 0;
  let expense = 0;

  transactions.forEach((item) => {
    count++;
    income += parseAmount(item["Income"]);
    expense += parseAmount(item["Expense"]);
  });

  return { count, income, expense };
};

/**
 * aggregateStats
 * Core logic for aggregating transaction data into tags.
 *
 * When `filterOptions` (`{ statuses, years, committedTagsData }`) is passed,
 * only Trip/Events matching `matchesTripFilters` are rolled up into
 * `stats["Type"]` and recorded in `matchingTripSet`, while `stats["Trip/Event"]`
 * stays intact for row display and virtual Types still receive zero-stat entries.
 */
export const calculateTagStats = (
  allExpenses,
  tagsData,
  timeframe,
  queue = [],
  isEditMode = false,
  filterOptions = null,
) => {
  const expenses = filterTransactionsByTimeframe(allExpenses, timeframe);
  const stats = { "Trip/Event": {}, Category: {}, Type: {} };

  // 1. Calculate Trip/Event and Category stats directly from expenses
  expenses.forEach((item) => {
    const tripEventTag = item["Trip/Event"];
    const categoryTag = item["Category"];
    const income = parseAmount(item["Income"]);
    const expense = parseAmount(item["Expense"]);

    if (tripEventTag) {
      if (!hasOwn(stats["Trip/Event"], tripEventTag))
        stats["Trip/Event"][tripEventTag] = { count: 0, income: 0, expense: 0 };
      stats["Trip/Event"][tripEventTag].count += 1;
      stats["Trip/Event"][tripEventTag].income += income;
      stats["Trip/Event"][tripEventTag].expense += expense;
    }
    if (categoryTag) {
      if (!hasOwn(stats["Category"], categoryTag))
        stats["Category"][categoryTag] = { count: 0, income: 0, expense: 0 };
      stats["Category"][categoryTag].count += 1;
      stats["Category"][categoryTag].income += income;
      stats["Category"][categoryTag].expense += expense;
    }
  });

  // 2. Handle Queue for Trip/Event and Category (Virtual Updates)
  // We do this BEFORE Type aggregation so Type stats are correct for renamed trips.
  if (queue && queue.length > 0) {
    queue.forEach((op) => {
      if (
        op.type === "rename" &&
        (op.tagType === "Trip/Event" || op.tagType === "Category")
      ) {
        const type = op.tagType;
        if (stats[type]) {
          const oldStats = hasOwn(stats[type], op.oldValue)
            ? stats[type][op.oldValue]
            : {
                count: 0,
                income: 0,
                expense: 0,
              };
          if (hasOwn(stats[type], op.newValue)) {
            stats[type][op.newValue].count += oldStats.count;
            stats[type][op.newValue].income += oldStats.income;
            stats[type][op.newValue].expense += oldStats.expense;
          } else {
            stats[type][op.newValue] = { ...oldStats };
          }
          delete stats[type][op.oldValue];
        }
      } else if (
        op.type === "delete" &&
        (op.tagType === "Trip/Event" || op.tagType === "Category")
      ) {
        if (stats[op.tagType]) delete stats[op.tagType][op.value];
      }
    });
  }

  // 3. Calculate Type stats by aggregating Trip/Event stats based on TripTypeMap
  const tripTypeMap = getVirtualTripTypeMap(tagsData?.TripTypeMap, queue);
  const tripStatusMap = getVirtualTripStatusMap(tagsData?.TripStatusMap, queue);

  const committedSource =
    filterOptions && filterOptions.committedTagsData
      ? filterOptions.committedTagsData
      : tagsData;
  const matchingTripSet = filterOptions ? new Set() : null;

  Object.entries(stats["Trip/Event"]).forEach(([tripName, tripStats]) => {
    if (filterOptions) {
      if (
        !matchesTripFilters(committedSource, tripName, queue, filterOptions)
      ) {
        return;
      }
      matchingTripSet.add(tripName);
    }

    const type = getOwnString(tripTypeMap, tripName);
    if (type) {
      if (!hasOwn(stats["Type"], type))
        stats["Type"][type] = { count: 0, income: 0, expense: 0 };
      stats["Type"][type].count += tripStats.count;
      stats["Type"][type].income += tripStats.income;
      stats["Type"][type].expense += tripStats.expense;
    }
  });

  if (matchingTripSet) {
    const virtualTrips = getVirtualTagList(
      tagsData?.["Trip/Event"],
      queue,
      "Trip/Event",
    );
    virtualTrips.forEach((tripName) => {
      if (
        typeof tripName === "string" &&
        !matchingTripSet.has(tripName) &&
        matchesTripFilters(committedSource, tripName, queue, filterOptions)
      ) {
        matchingTripSet.add(tripName);
      }
    });
  }

  // 4. Handle Queue for Type renames (Virtual Updates)
  if (queue && queue.length > 0) {
    queue.forEach((op) => {
      if (op.type === "rename" && op.tagType === "Type") {
        if (stats["Type"]) {
          const oldStats = hasOwn(stats["Type"], op.oldValue)
            ? stats["Type"][op.oldValue]
            : {
                count: 0,
                income: 0,
                expense: 0,
              };
          if (hasOwn(stats["Type"], op.newValue)) {
            stats["Type"][op.newValue].count += oldStats.count;
            stats["Type"][op.newValue].income += oldStats.income;
            stats["Type"][op.newValue].expense += oldStats.expense;
          } else {
            stats["Type"][op.newValue] = { ...oldStats };
          }
          delete stats["Type"][op.oldValue];
        }
      } else if (op.type === "delete" && op.tagType === "Type") {
        if (stats["Type"]) delete stats["Type"][op.value];
      }
    });
  }

  // 5. Ensure all "Types" from virtual list exist in stats even if count is 0
  const virtualTypes = getVirtualTagList(tagsData?.["Type"], queue, "Type");
  virtualTypes.forEach((t) => {
    if (!hasOwn(stats["Type"], t))
      stats["Type"][t] = { count: 0, income: 0, expense: 0 };
  });

  return { stats, tripTypeMap, tripStatusMap, matchingTripSet };
};

/**
 * Optimizes the operation queue by removing redundant or cancelled operations.
 * e.g. Add A -> Delete A => []
 *      Rename A->B -> Rename B->C => Rename A->C
 *
 * @param {Array} queue
 * @param {Object} originalTags - Optional. Map of existing tags to check for redundancy.
 * @returns {Array} Optimized queue
 */
export const optimizeQueue = (queue, originalTags = null) => {
  if (!queue || queue.length === 0) return [];

  const optimized = [];

  for (const op of queue) {
    let merged = false;

    // Handle "add" followed by "delete"
    if (op.type === "delete") {
      const addIndex = optimized.findIndex(
        (o) =>
          o.type === "add" && o.value === op.value && o.tagType === op.tagType,
      );
      if (addIndex !== -1) {
        // Found corresponding add.

        // Check if item existed originally (meaning Add was redundant)
        let existedOriginally = false;
        if (
          originalTags &&
          originalTags[op.tagType] &&
          Array.isArray(originalTags[op.tagType])
        ) {
          existedOriginally = originalTags[op.tagType].includes(op.value);
        }

        if (existedOriginally) {
          // Add was redundant (no-op), but Delete is real.
          // Remove the Add, but do NOT set merged=true, so Delete is added to queue.
          optimized.splice(addIndex, 1);
          merged = false;
        } else {
          // Truly new item. Add + Delete = Cancel.
          optimized.splice(addIndex, 1);
          merged = true;
        }
      } else {
        // Check for Rename X -> A (where A is now being deleted)
        const renameIndex = optimized.findIndex(
          (o) =>
            o.type === "rename" &&
            o.newValue === op.value &&
            o.tagType === op.tagType,
        );
        if (renameIndex !== -1) {
          const prevOp = optimized[renameIndex];
          // Replace "Rename X -> A" + "Delete A" with "Delete X"
          optimized[renameIndex] = {
            ...op,
            value: prevOp.oldValue,
            type: "delete",
          };
          merged = true;
        }
      }
    }
    // Handle chained renames
    else if (op.type === "rename") {
      // Check if there was an Add A
      const addIndex = optimized.findIndex(
        (o) =>
          o.type === "add" &&
          o.value === op.oldValue &&
          o.tagType === op.tagType,
      );
      if (addIndex !== -1) {
        // "Add A" + "Rename A->B" = "Add B"
        optimized[addIndex] = { ...optimized[addIndex], value: op.newValue };
        merged = true;
      } else {
        // Check for previous rename X -> A
        const renameIndex = optimized.findIndex(
          (o) =>
            o.type === "rename" &&
            o.newValue === op.oldValue &&
            o.tagType === op.tagType,
        );
        if (renameIndex !== -1) {
          // "Rename X->A" + "Rename A->B" = "Rename X->B"
          const prevOp = optimized[renameIndex];
          // If X === B, then it's a circular rename back to start? Rename X->A->X.
          if (prevOp.oldValue === op.newValue) {
            optimized.splice(renameIndex, 1); // Remove both
          } else {
            optimized[renameIndex] = { ...prevOp, newValue: op.newValue };
          }
          merged = true;
        }
      }
    }
    // Handle multiple updates to same Trip
    else if (op.type === "updateTripType") {
      const existingIndex = optimized.findIndex(
        (o) =>
          o.type === "updateTripType" &&
          o.oldValue === op.oldValue &&
          (o.tagType || "Trip/Event") === (op.tagType || "Trip/Event"),
      );
      if (existingIndex !== -1) {
        optimized[existingIndex] = op;
        merged = true;
      }
    }
    // Handle multiple updates to same Trip Status
    else if (op.type === "updateTripStatus") {
      const existingIndex = optimized.findIndex(
        (o) => o.type === "updateTripStatus" && o.oldValue === op.oldValue,
      );
      if (existingIndex !== -1) {
        optimized[existingIndex] = op;
        merged = true;
      }
    }

    if (!merged) {
      optimized.push(op);
    }
  }

  return optimized;
};

/**
 * Formats the edit queue into API operations.
 * Intentionally does NOT call optimizeQueue so the output is 1:1 with
 * the input queue — required for accurate error-recovery slicing in handleSave.
 *
 * @param {Array} queue
 * @returns {Array} Array of operations for the API
 */
export const formatOperationsForApi = (queue) => {
  return queue
    .map((op) => {
      if (op.type === "add") return [null, op.value, "add", op.tagType];
      if (op.type === "delete") return [op.value, null, "delete", op.tagType];
      if (op.type === "rename")
        return [op.oldValue, op.newValue, "rename", op.tagType];
      if (op.type === "updateTripType")
        return [
          op.oldValue,
          op.newValue,
          "updateTripType",
          op.tagType || "Trip/Event",
        ];
      if (op.type === "updateTripStatus")
        return [op.oldValue, op.newValue, "updateTripStatus", "Trip/Event"];
      return null;
    })
    .filter((op) => op !== null);
};

/**
 * Decides how TagsComponent recovers after a tag save fails part-way.
 *
 * - error.code "TIMEOUT": the outcome of the chunk in flight is unknown. The
 *   server may have applied it, so replaying the queue could fail ("Tag
 *   already exists") and roll the whole batch back. Drop the queue and leave
 *   edit mode; the caller reloads data so the user can check what was saved.
 *   Chunks after the one in flight were never sent and must be re-entered.
 * - error.code "NETWORK": also unknown, but usually the connection dropped
 *   before the server saw the request. Keep everything not confirmed, so
 *   nothing is lost. Replaying is safe: each chunk is atomic, so if the chunk
 *   was applied, its replay fails ("already exists" / "not found") and is
 *   rolled back, changing nothing.
 * - anything else: the server rejected the chunk and rolled it back. Keep the
 *   operations it did not apply (everything after the confirmed chunks plus
 *   any it reports as applied).
 *
 * @param {Array} queue - pending operations, 1:1 with what was sent
 * @param {number} processedCount - operations in chunks the server confirmed
 * @param {number} chunkSize - operations sent per request
 * @param {Error} error - the failure (see api.service.js for code/response)
 * @returns {{ remainingQueue: Array, exitEditMode: boolean, message: string }}
 */
export const resolveSaveFailure = (queue, processedCount, chunkSize, error) => {
  if (error?.code === "TIMEOUT") {
    const unconfirmed = queue.length - processedCount;
    const unknown = Math.min(chunkSize, unconfirmed);
    return {
      remainingQueue: [],
      exitEditMode: true,
      message:
        "The server did not confirm the save in time.\n\n" +
        `${processedCount} of ${queue.length} operations were saved. ` +
        `The next ${unknown} may or may not have been saved, and ` +
        `${unconfirmed - unknown} were never sent and must be re-entered.\n\n` +
        "The latest data is being reloaded. Please check your tags before " +
        "retrying anything.",
    };
  }

  if (error?.code === "NETWORK") {
    const unknown = Math.min(chunkSize, queue.length - processedCount);
    return {
      remainingQueue: queue.slice(processedCount),
      exitEditMode: false,
      message:
        "The connection to the server failed.\n\n" +
        `${processedCount} of ${queue.length} operations were saved. ` +
        `The next ${unknown} may or may not have been saved, so they are ` +
        "still pending, along with the rest.\n\n" +
        'Saving again is safe. If it fails with an "already exists" or ' +
        '"not found" error, those changes were already saved: cancel edit ' +
        "mode and check the tags.",
    };
  }

  const appliedCount =
    error?.appliedCount ?? error?.response?.appliedOperations?.length ?? 0;
  const savedCount = Math.min(processedCount + appliedCount, queue.length);
  return {
    remainingQueue: queue.slice(savedCount),
    exitEditMode: false,
    message:
      `Failed to save tags: ${error?.message || "Unknown error"}\n\n` +
      `${savedCount} of ${queue.length} operations were saved. ` +
      "The latest data has been reloaded and the rest are still pending, " +
      "so you can review them and save again.",
  };
};
