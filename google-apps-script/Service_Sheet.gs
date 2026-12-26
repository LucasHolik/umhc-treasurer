const Service_Sheet = {
  saveData: function (e) {
    return Service_Lock.withScriptLock(() => {
      try {
        if (!e || !e.parameter) {
          return { success: false, message: "Invalid request parameters." };
        }
        let data;
        try {
          data = JSON.parse(e.parameter.data || "[]");
        } catch (parseError) {
          return { success: false, message: "Invalid JSON data format." };
        }

        if (data.length === 0) {
          return { success: true, message: "No data to save.", added: 0 };
        }

        // Validate all dates before processing
        const invalidDates = data.filter((row) => {
          if (!row.date) return false;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return true;

          const [year, month, day] = row.date.split("-").map(Number);
          if (month < 1 || month > 12 || day < 1 || day > 31) return true;

          // Check if date is valid by creating a Date object and comparing
          const date = new Date(year, month - 1, day);
          return (
            date.getFullYear() !== year ||
            date.getMonth() !== month - 1 ||
            date.getDate() !== day
          );
        });
        if (invalidDates.length > 0) {
          return {
            success: false,
            message: "Invalid date format. Expected yyyy-MM-dd.",
          };
        }

        const financeSheet = _getFinanceSheet();

        // Validate required columns exist
        const requiredColumns = [
          "Document",
          "Time-uploaded",
          "Date",
          "Description",
          "Trip/Event",
          "Category",
          "Income",
          "Expense",
          "Type",
          "Split Group ID",
        ];
        const missingColumns = requiredColumns.filter(
          (col) => !CONFIG.HEADERS.includes(col),
        );
        if (missingColumns.length > 0) {
          return {
            success: false,
            message: "Missing required columns: " + missingColumns.join(", "),
          };
        }

        const startRow = financeSheet.getLastRow() + 1;
        const recordsToAdd = data.map((row) => {
          const record = new Array(CONFIG.HEADERS.length).fill("");
          record[CONFIG.HEADERS.indexOf("Document")] = _sanitizeForSheet(
            row.document,
          );
          record[CONFIG.HEADERS.indexOf("Time-uploaded")] = new Date();
          record[CONFIG.HEADERS.indexOf("Date")] = row.date || "";
          record[CONFIG.HEADERS.indexOf("Description")] = _sanitizeForSheet(
            row.description,
          );
          record[CONFIG.HEADERS.indexOf("Trip/Event")] = _sanitizeForSheet(
            row.tripEvent,
          );
          record[CONFIG.HEADERS.indexOf("Category")] = _sanitizeForSheet(
            row.category,
          );
          const cashIn = parseFloat(row.cashIn);
          const cashOut = parseFloat(row.cashOut);
          record[CONFIG.HEADERS.indexOf("Income")] = isNaN(cashIn)
            ? ""
            : cashIn;
          record[CONFIG.HEADERS.indexOf("Expense")] = isNaN(cashOut)
            ? ""
            : cashOut;
          record[CONFIG.HEADERS.indexOf("Type")] = row.isManual
            ? "Manual"
            : row.isUploaded
              ? "Uploaded"
              : "";
          record[CONFIG.HEADERS.indexOf("Split Group ID")] =
            row.splitGroupId || "";
          return record;
        });

        if (recordsToAdd.length > 0) {
          // Format date column
          const dateCol = CONFIG.HEADERS.indexOf("Date") + 1;
          if (dateCol > 0) {
            const dateColumnRange = financeSheet.getRange(
              startRow,
              dateCol,
              recordsToAdd.length,
              1,
            );
            dateColumnRange.setNumberFormat("@");
          }

          // Set values for all columns
          financeSheet
            .getRange(startRow, 1, recordsToAdd.length, CONFIG.HEADERS.length)
            .setValues(recordsToAdd);
        }

        _sortSheetByDate();

        return {
          success: true,
          message:
            "Successfully added " +
            recordsToAdd.length +
            " new records to the sheet.",
          added: recordsToAdd.length,
        };
      } catch (error) {
        console.error("Error saving data:", error);
        return {
          success: false,
          message: "Failed to save data. Please try again.",
        };
      }
    });
  },

  getData: function () {
    return Service_Lock.withScriptLock(() => {
      try {
        const financeSheet = _getFinanceSheet();
        const lastRow = financeSheet.getLastRow();

        if (lastRow <= 1) {
          return { success: true, data: [] };
        }

        const range = financeSheet.getRange(
          2,
          1,
          lastRow - 1,
          CONFIG.HEADERS.length,
        );
        const values = range.getValues();
        const tz = financeSheet.getParent().getSpreadsheetTimeZone();

        const data = values.map((row, index) => {
          const obj = { row: index + 2 }; // Add row number for unique identification
          for (let i = 0; i < CONFIG.HEADERS.length; i++) {
            obj[CONFIG.HEADERS[i]] = row[i];
          }
          if (obj["Date"] instanceof Date) {
            obj["Date"] = Utilities.formatDate(obj["Date"], tz, "yyyy-MM-dd");
          } else if (typeof obj["Date"] === "string" && obj["Date"]) {
            // Date is already a string.
            const result = _parseAndNormalizeDateString(
              obj["Date"],
              "row " + obj.row,
            );
            if (result.normalized) {
              obj["Date"] = result.normalized;
            }
          }
          return obj;
        });

        return { success: true, data: data, count: data.length };
      } catch (error) {
        console.error("Error getting data:", error);
        return {
          success: false,
          message: "Failed to retrieve data. Please try again.",
        };
      }
    });
  },

  updateExpenses: function (e) {
    // One lock around the whole loop: split rows go through
    // Service_Split.updateSplitRowTag, which nests inside it.
    return Service_Lock.withScriptLock(() => {
      try {
        if (!e || !e.parameter) {
          return { success: false, message: "Invalid request parameters." };
        }
        let updates;
        try {
          updates = JSON.parse(e.parameter.data || "[]");
        } catch (parseError) {
          return { success: false, message: "Invalid JSON data format." };
        }
        if (updates.length === 0) {
          return { success: true, message: "No updates to save." };
        }

        const financeSheet = _getFinanceSheet();
        const lastRow = financeSheet.getLastRow();
        const tripEventCol = CONFIG.HEADERS.indexOf("Trip/Event") + 1;
        const categoryCol = CONFIG.HEADERS.indexOf("Category") + 1;
        const failures = [];

        // Fetch valid tags once to validate values before writing (issue 12)
        const validTags = Service_Tags.getTags();
        const validTripEvents = new Set(validTags["Trip/Event"]);
        const validCategories = new Set(validTags["Category"]);

        for (const update of updates) {
          const row = update.row;
          const tripVal = update.tripEvent || "";
          const catVal = update.category || "";

          // Validate tag values against the known taxonomy
          if (tripVal && !validTripEvents.has(tripVal)) {
            console.warn("Invalid Trip/Event tag rejected:", tripVal);
            failures.push({ row, reason: "Invalid Trip/Event tag" });
            continue;
          }
          if (catVal && !validCategories.has(catVal)) {
            console.warn("Invalid Category tag rejected:", catVal);
            failures.push({ row, reason: "Invalid Category tag" });
            continue;
          }

          const sanitizedTripVal = _sanitizeForSheet(tripVal);
          const sanitizedCatVal = _sanitizeForSheet(catVal);

          if (typeof row === "string" && row.startsWith("S-")) {
            // Handle Split Transaction Row
            if (
              typeof Service_Split === "undefined" ||
              !Service_Split.updateSplitRowTag
            ) {
              console.warn(
                "Skipping split row update due to missing Service_Split:",
                row,
              );
              failures.push({ row, reason: "Service_Split unavailable" });
              continue;
            }
            // Pass the raw values: updateSplitRowTag validates them against the
            // tag list and sanitises them itself.
            const splitResult = Service_Split.updateSplitRowTag(
              row,
              tripVal,
              catVal,
            );
            if (!splitResult.success) {
              failures.push({ row, reason: splitResult.message });
            }
          } else if (typeof row === "number" && row >= 2 && row <= lastRow) {
            // Handle Standard Row (numeric) — bounds-checked against actual sheet data
            if (tripEventCol > 0) {
              financeSheet
                .getRange(row, tripEventCol)
                .setValue(sanitizedTripVal);
            } else {
              console.warn(
                "Trip/Event column not found, skipping update for row:",
                row,
              );
              failures.push({ row, reason: "Trip/Event column not found" });
            }
            if (categoryCol > 0) {
              financeSheet.getRange(row, categoryCol).setValue(sanitizedCatVal);
            } else {
              console.warn(
                "Category column not found, skipping update for row:",
                row,
              );
              failures.push({ row, reason: "Category column not found" });
            }
          } else if (row) {
            console.error("Invalid or out-of-range row identifier:", row);
            failures.push({ row, reason: "Invalid row identifier" });
          }
        }

        const message =
          failures.length > 0
            ? `Updated with ${failures.length} failures`
            : "Expenses updated successfully.";
        return { success: failures.length === 0, message, failures };
      } catch (error) {
        console.error("Error updating expenses:", error);
        return {
          success: false,
          message: "Failed to update expenses. Please try again.",
        };
      }
    });
  },

  getOpeningBalance: function () {
    try {
      const configSheet = _getConfigSheet();

      // Read-only: an empty cell reads as 0 without writing it back, so a
      // load never forces a flush.
      const balance = configSheet
        .getRange(CONFIG.OPENING_BALANCE_CELL)
        .getValue();

      // A text cell such as "1,200" would stop parseFloat at the comma, so
      // strip thousands separators before parsing. Empty and non-numeric
      // values still resolve to 0.
      const text = String(balance).replace(/,/g, "");
      return { success: true, balance: parseFloat(text) || 0 };
    } catch (error) {
      console.error("Error getting opening balance:", error);
      return {
        success: false,
        message: "Failed to retrieve opening balance. Please try again.",
      };
    }
  },

  /**
   * Reports whether admin and viewer passkeys are configured in the Config
   * sheet, without creating a missing Config sheet or returning any passkey
   * value. Safe on read-only paths such as backup preview.
   *
   * @returns {{ admin: boolean, viewer: boolean, any: boolean }}
   */
  hasPasskeys: function () {
    try {
      const configSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(
        CONFIG.CONFIG_SHEET,
      );
      if (!configSheet) {
        return { admin: false, viewer: false, any: false };
      }
      const hasValue = (cell) => {
        const value = configSheet.getRange(cell).getValue();
        return typeof value === "string" && value.trim() !== "";
      };
      const admin = hasValue(CONFIG.API_KEY_CELL);
      const isLegacyLayout =
        String(configSheet.getRange("B1").getValue() || "").trim() ===
        CONFIG.OPENING_BALANCE_TITLE;
      const viewer = isLegacyLayout
        ? false
        : hasValue(CONFIG.VIEW_ONLY_API_KEY_CELL);
      return { admin: admin, viewer: viewer, any: admin || viewer };
    } catch (error) {
      console.error("Error checking passkeys:", error);
      return { admin: false, viewer: false, any: false };
    }
  },

  /**
   * Reads a raw, read-only snapshot of Finances, Tags, Split Transactions,
   * the opening balance cell, and passkey presence for backup export. Never
   * creates missing sheets, mutates Config layout, sorts rows, or returns
   * passkey values. Excludes PENDING split rows by the Split Type column.
   *
   * @returns {{
   *   success: boolean,
   *   snapshot?: {
   *     finances: { headers: string[], rows: Array<Array<*>> },
   *     tags: { headers: string[], rows: Array<Array<*>> },
   *     splitTransactions: { headers: string[], rows: Array<Array<*>> },
   *     openingBalance: *,
   *     hasPasskeys: { admin: boolean, viewer: boolean, any: boolean },
   *   },
   *   message?: string,
   * }}
   */
  readBackupSnapshot: function () {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();

    const financesRes = _readRawTabForBackup(
      spreadsheet,
      CONFIG.SHEET_NAME,
      CONFIG.HEADERS,
    );
    if (!financesRes.success) return financesRes;

    const tagsRes = _readRawTabForBackup(
      spreadsheet,
      CONFIG.TAGS_SHEET_NAME,
      CONFIG.TAGS_HEADERS,
    );
    if (!tagsRes.success) return tagsRes;

    const splitTypeIndex = CONFIG.SPLIT_HEADERS.indexOf("Split Type");
    const splitRes = _readRawTabForBackup(
      spreadsheet,
      CONFIG.SPLIT_SHEET_NAME,
      CONFIG.SPLIT_HEADERS,
      (row) => row[splitTypeIndex] !== CONFIG.SPLIT_TYPES.PENDING,
    );
    if (!splitRes.success) return splitRes;

    const configSheet = spreadsheet.getSheetByName(CONFIG.CONFIG_SHEET);
    const openingBalance = _readRawOpeningBalance(configSheet);
    const passkeys = this.hasPasskeys();

    return {
      success: true,
      snapshot: {
        finances: financesRes.data,
        tags: tagsRes.data,
        splitTransactions: splitRes.data,
        openingBalance: openingBalance,
        hasPasskeys: passkeys,
      },
    };
  },

  /**
   * Low-level restore writer. Replaces Finances, Tags, Split Transactions, and
   * Config's opening balance from validated, decoded backup data. Creates any
   * missing app tab, clears all existing contents (including surplus rows and
   * columns), preserves exact row order, applies the Date column text format,
   * sanitises formula-leading strings, preserves literal leading apostrophes,
   * and migrates legacy Config layouts without overwriting either passkey or
   * touching unrelated tabs. Never calls normal save/tag/split helpers.
   *
   * Precondition: caller holds the script lock and has set the restore marker.
   *
   * @param {{
   *   finances: Array<Array<*>>,
   *   tags: Array<Array<*>>,
   *   splitTransactions: Array<Array<*>>,
   *   openingBalance: *,
   * }} decodedData
   */
  replaceAppDataForRestore: function (decodedData) {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();

    _replaceTabForRestore(
      spreadsheet,
      CONFIG.SHEET_NAME,
      CONFIG.HEADERS,
      decodedData.finances,
    );
    _replaceTabForRestore(
      spreadsheet,
      CONFIG.TAGS_SHEET_NAME,
      CONFIG.TAGS_HEADERS,
      decodedData.tags,
    );
    _replaceTabForRestore(
      spreadsheet,
      CONFIG.SPLIT_SHEET_NAME,
      CONFIG.SPLIT_HEADERS,
      decodedData.splitTransactions,
    );
    _writeOpeningBalanceForRestore(spreadsheet, decodedData.openingBalance);
  },

  /**
   * Reads back all three app tabs (without filtering PENDING rows) and
   * Config's opening balance directly from the spreadsheet so restore
   * verification can confirm every cell matches the backup before clearing the
   * restore marker. Performs no writes.
   *
   * @returns {{
   *   success: boolean,
   *   snapshot?: {
   *     finances: Array<Array<*>>,
   *     tags: Array<Array<*>>,
   *     splitTransactions: Array<Array<*>>,
   *     openingBalance: *,
   *   },
   *   message?: string,
   * }}
   */
  readRestoreVerificationSnapshot: function () {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();

    const financesRes = _readRawTabForVerification(
      spreadsheet,
      CONFIG.SHEET_NAME,
      CONFIG.HEADERS,
    );
    if (!financesRes.success) return financesRes;

    const tagsRes = _readRawTabForVerification(
      spreadsheet,
      CONFIG.TAGS_SHEET_NAME,
      CONFIG.TAGS_HEADERS,
    );
    if (!tagsRes.success) return tagsRes;

    const splitRes = _readRawTabForVerification(
      spreadsheet,
      CONFIG.SPLIT_SHEET_NAME,
      CONFIG.SPLIT_HEADERS,
    );
    if (!splitRes.success) return splitRes;

    const configSheet = spreadsheet.getSheetByName(CONFIG.CONFIG_SHEET);
    if (!configSheet) {
      return {
        success: false,
        message: "Verification failed: Config sheet is missing.",
      };
    }

    const expectedConfigTitles = [
      CONFIG.API_KEY_TITLE,
      CONFIG.VIEW_ONLY_API_KEY_TITLE,
      CONFIG.OPENING_BALANCE_TITLE,
    ];
    const actualConfigTitles = configSheet.getRange(1, 1, 1, 3).getValues()[0];
    if (!_headersMatchExact(actualConfigTitles, expectedConfigTitles)) {
      return {
        success: false,
        message: "Verification failed: Config headers do not match.",
      };
    }

    const openingBalance = configSheet
      .getRange(CONFIG.OPENING_BALANCE_CELL)
      .getValue();

    return {
      success: true,
      snapshot: {
        finances: financesRes.rows,
        tags: tagsRes.rows,
        splitTransactions: splitRes.rows,
        openingBalance: openingBalance,
      },
    };
  },

  /**
   * Mounts the bound-script Backup and restore custom menu in Google Sheets.
   * Keeps all SpreadsheetApp.getUi() access inside Service_Sheet.gs (D-027).
   *
   * @param {string} [openCallbackName] Global function name to open the sidebar.
   */
  mountBackupMenu: function (openCallbackName) {
    const callback =
      typeof openCallbackName === "string" && openCallbackName.trim() !== ""
        ? openCallbackName.trim()
        : "openBackupSidebar";
    SpreadsheetApp.getUi()
      .createMenu("Backup and restore")
      .addItem("Open backup and restore", callback)
      .addToUi();
  },

  /**
   * Opens the bound-script Backup and restore sidebar from BackupUI.html.
   */
  showBackupSidebar: function () {
    const html =
      HtmlService.createHtmlOutputFromFile("BackupUI").setTitle(
        "Backup and restore",
      );
    SpreadsheetApp.getUi().showSidebar(html);
  },

  saveOpeningBalance: function (e) {
    try {
      if (!e || !e.parameter) {
        return { success: false, message: "Invalid request parameters." };
      }
      const balance = parseFloat(e.parameter.balance);
      if (isNaN(balance)) {
        return { success: false, message: "Invalid balance value" };
      }

      const configSheet = _ensureConfigSheetLayout();
      configSheet.getRange(CONFIG.OPENING_BALANCE_CELL).setValue(balance);

      return { success: true, message: "Opening balance saved successfully" };
    } catch (error) {
      console.error("Error saving opening balance:", error);
      return {
        success: false,
        message: "Failed to save opening balance. Please try again.",
      };
    }
  },

  removeTagFromExpenses: function (type, value) {
    return Service_Lock.withScriptLock(() => {
      try {
        const financeSheet = _getFinanceSheet();
        const lastRow = financeSheet.getLastRow();
        if (lastRow <= 1) {
          return { success: true, message: "No expenses to update." };
        }

        const column = CONFIG.HEADERS.indexOf(type) + 1;
        if (column <= 0) {
          return {
            success: false,
            message: "Invalid type parameter or column not found.",
          };
        }

        const range = financeSheet.getRange(2, column, lastRow - 1, 1);
        const values = range.getValues();
        const modifiedRows = [];

        for (let i = 0; i < values.length; i++) {
          if (values[i][0] === value) {
            values[i][0] = "";
            modifiedRows.push(i + 2); // 1-based sheet row
          }
        }

        if (modifiedRows.length > 0) {
          range.setValues(_sanitizeGridForSheet(values));
        }
        return {
          success: true,
          message: "Tag removed successfully.",
          modifiedRows: modifiedRows,
        };
      } catch (error) {
        console.error("Error removing tag from expenses:", error);
        return {
          success: false,
          message: "Failed to remove tag. Please try again.",
        };
      }
    });
  },

  restoreTagInExpenses: function (type, value, rowIndices) {
    if (!Array.isArray(rowIndices) || rowIndices.length === 0) {
      return { success: true, message: "No rows to restore." };
    }
    return Service_Lock.withScriptLock(() => {
      try {
        const financeSheet = _getFinanceSheet();
        const lastRow = financeSheet.getLastRow();
        if (lastRow <= 1) {
          return {
            success: false,
            message: "Expenses sheet is empty; cannot restore tag.",
          };
        }

        const column = CONFIG.HEADERS.indexOf(type) + 1;
        if (column <= 0) {
          return {
            success: false,
            message: "Invalid type parameter or column not found.",
          };
        }

        for (let i = 0; i < rowIndices.length; i++) {
          const row = rowIndices[i];
          if (row < 2 || row > lastRow) {
            return {
              success: false,
              message: "Row index out of range: " + row,
            };
          }
        }

        for (let i = 0; i < rowIndices.length; i++) {
          financeSheet
            .getRange(rowIndices[i], column)
            .setValue(_sanitizeForSheet(value));
        }

        return { success: true, message: "Tag restored successfully." };
      } catch (error) {
        console.error("Error restoring tag in expenses:", error);
        return {
          success: false,
          message: "Failed to restore tag. Please try again.",
        };
      }
    });
  },

  updateExpensesWithTag: function (oldTag, newTag, type) {
    return Service_Lock.withScriptLock(() => {
      try {
        const financeSheet = _getFinanceSheet();
        const lastRow = financeSheet.getLastRow();

        if (lastRow <= 1) {
          return { success: true, message: "No expenses to update." };
        }

        const column = CONFIG.HEADERS.indexOf(type) + 1;
        if (column <= 0) {
          return {
            success: false,
            message: "Invalid type parameter or column not found.",
          };
        }

        const range = financeSheet.getRange(2, column, lastRow - 1, 1);
        const values = range.getValues();

        for (let i = 0; i < values.length; i++) {
          if (values[i][0] === oldTag) {
            values[i][0] = newTag;
          }
        }

        range.setValues(_sanitizeGridForSheet(values));
        return { success: true, message: "Expenses updated successfully." };
      } catch (error) {
        console.error("Error updating expenses with tag:", error);
        return {
          success: false,
          message: "Failed to update expenses. Please try again.",
        };
      }
    });
  },
};

// google-sheets/Sheet.gs

function _getFinanceSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let financeSheet = spreadsheet.getSheetByName(CONFIG.SHEET_NAME);
  if (!financeSheet) {
    financeSheet = spreadsheet.insertSheet(CONFIG.SHEET_NAME);
    financeSheet.appendRow(CONFIG.HEADERS);
  } else {
    const lastRow = financeSheet.getLastRow();
    if (lastRow === 0) {
      financeSheet.appendRow(CONFIG.HEADERS);
    } else {
      // Check if headers need update
      const currentHeadersRange = financeSheet.getRange(
        1,
        1,
        1,
        financeSheet.getLastColumn(),
      );
      const currentHeaders = currentHeadersRange.getValues()[0];

      // Check if current headers match the beginning of CONFIG.HEADERS
      let match = true;
      const minLength = Math.min(currentHeaders.length, CONFIG.HEADERS.length);
      for (let i = 0; i < minLength; i++) {
        if (currentHeaders[i] !== CONFIG.HEADERS[i]) {
          match = false;
          break;
        }
      }

      if (!match) {
        // If complete mismatch, log error and throw
        console.error(
          "Header mismatch detected. Expected:",
          CONFIG.HEADERS,
          "Got:",
          currentHeaders,
        );
        throw new Error(
          "Sheet headers do not match expected configuration. Manual intervention required.",
        );
      } else if (currentHeaders.length !== CONFIG.HEADERS.length) {
        // If length mismatch, update the header row to ensure consistency
        financeSheet
          .getRange(1, 1, 1, CONFIG.HEADERS.length)
          .setValues([CONFIG.HEADERS]);
      }
    }
  }
  return financeSheet;
}

// Precondition: caller must hold the script lock — performs an unguarded
// read-modify-write of the Finance sheet.
function _sortSheetByDate() {
  const financeSheet = _getFinanceSheet();
  const lastRow = financeSheet.getLastRow();

  if (lastRow <= 1) {
    return; // No data to sort
  }

  // Sort all columns
  const range = financeSheet.getRange(2, 1, lastRow - 1, CONFIG.HEADERS.length);
  const values = range.getValues();

  const dateIndex = CONFIG.HEADERS.indexOf("Date");
  if (dateIndex < 0) {
    console.warn("Date column not found in headers, skipping sort");
    return;
  }
  const tz = financeSheet.getParent().getSpreadsheetTimeZone();
  const dataWithDateObjects = values.map((row) => {
    let dateVal = row[dateIndex];

    // Normalize Date objects to YYYY-MM-DD strings to ensure consistency and prevent timezone shifts
    if (dateVal instanceof Date) {
      dateVal = Utilities.formatDate(dateVal, tz, "yyyy-MM-dd");
      row[dateIndex] = dateVal; // Update row data so it's saved back as a string
    }

    let dateObject;
    if (typeof dateVal === "string" && dateVal) {
      const result = _parseAndNormalizeDateString(dateVal, "sort");
      dateObject = result.dateObject;
      if (result.normalized) {
        row[dateIndex] = result.normalized;
        dateVal = result.normalized;
      }
    } else {
      console.warn("Invalid date value:", dateVal);
      dateObject = new Date(0);
    }
    return {
      rowData: row,
      dateObject: dateObject,
    };
  });

  dataWithDateObjects.sort((a, b) => b.dateObject - a.dateObject);

  const sortedValues = dataWithDateObjects.map((item) => item.rowData);

  // Write sorted values directly (overwrites existing data atomically)
  const newRange = financeSheet.getRange(
    2,
    1,
    sortedValues.length,
    CONFIG.HEADERS.length,
  );
  newRange.setValues(_sanitizeGridForSheet(sortedValues));
  newRange.offset(0, dateIndex, sortedValues.length, 1).setNumberFormat("@");

  // Clear any remaining rows if the data shrunk (shouldn't happen in sort, but good for robustness)
  const remainingRows = lastRow - 1 - sortedValues.length;
  if (remainingRows > 0) {
    financeSheet
      .getRange(
        2 + sortedValues.length,
        1,
        remainingRows,
        CONFIG.HEADERS.length,
      )
      .clearContent();
  }
}

// Read-only access to the Config sheet; creates it only if it is missing.
// Safe on read paths (getAppData, request verification).
function _getConfigSheet() {
  let configSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(
    CONFIG.CONFIG_SHEET,
  );
  if (!configSheet) {
    configSheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet(
      CONFIG.CONFIG_SHEET,
    );
  }
  return configSheet;
}

// Brings the Config sheet up to the current layout: legacy B->C balance
// migration plus the title cells. It writes, so call it only from write/auth
// paths (login, saveOpeningBalance), never from a read. Returns the sheet.
function _ensureConfigSheetLayout() {
  const configSheet = _getConfigSheet();

  // Legacy migration:
  // Old layout used B1/B2 for Initial Balance. New layout uses C1/C2.
  const legacyBalanceTitle = String(
    configSheet.getRange("B1").getValue() || "",
  ).trim();
  const isLegacyLayout = legacyBalanceTitle === CONFIG.OPENING_BALANCE_TITLE;
  if (isLegacyLayout) {
    const legacyBalanceCell = configSheet.getRange("B2");
    const legacyBalanceValue = legacyBalanceCell.getValue();
    const newBalanceCell = configSheet.getRange(CONFIG.OPENING_BALANCE_CELL);
    const newBalanceValue = newBalanceCell.getValue();
    const newBalanceIsEmpty =
      newBalanceValue === "" ||
      newBalanceValue === null ||
      newBalanceValue === undefined;

    if (
      newBalanceIsEmpty &&
      legacyBalanceValue !== "" &&
      legacyBalanceValue !== null &&
      legacyBalanceValue !== undefined
    ) {
      newBalanceCell.setValue(legacyBalanceValue);
      legacyBalanceCell.clearContent();
    }
  }

  // Ensure titles are correct in the new layout
  configSheet
    .getRange(CONFIG.API_KEY_TITLE_CELL)
    .setValue(CONFIG.API_KEY_TITLE);
  configSheet
    .getRange(CONFIG.VIEW_ONLY_API_KEY_TITLE_CELL)
    .setValue(CONFIG.VIEW_ONLY_API_KEY_TITLE);
  configSheet
    .getRange(CONFIG.OPENING_BALANCE_TITLE_CELL)
    .setValue(CONFIG.OPENING_BALANCE_TITLE);

  return configSheet;
}

function _parseAndNormalizeDateString(dateStr, rowIdentifier) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const parts = dateStr.split("-");
    return {
      dateObject: new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])),
      normalized: dateStr,
    };
  } else if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(dateStr)) {
    const parts = dateStr.split("-");
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    const year = parseInt(parts[2], 10);

    if (day < 1 || day > 31 || month < 1 || month > 12 || year < 1900) {
      console.warn("Invalid date components:", dateStr, "at", rowIdentifier);
      return { dateObject: new Date(0), normalized: "" };
    }

    const dateObject = new Date(Date.UTC(year, month - 1, day));
    const normalized = Utilities.formatDate(dateObject, "UTC", "yyyy-MM-dd");
    return { dateObject, normalized };
  } else {
    console.warn("Invalid date format:", dateStr, "at", rowIdentifier);
    return { dateObject: new Date(0), normalized: "" };
  }
}

function _headersMatchExact(actual, expected) {
  if (!Array.isArray(actual) || actual.length !== expected.length) {
    return false;
  }
  for (let i = 0; i < expected.length; i++) {
    if (actual[i] !== expected[i]) return false;
  }
  return true;
}

function _readRawTabForBackup(
  spreadsheet,
  sheetName,
  expectedHeaders,
  rowPredicate,
) {
  const sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    return {
      success: true,
      data: { headers: expectedHeaders.slice(), rows: [] },
    };
  }

  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow === 0 || lastColumn === 0) {
    return {
      success: true,
      data: { headers: expectedHeaders.slice(), rows: [] },
    };
  }

  const actualHeaders = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
  if (!_headersMatchExact(actualHeaders, expectedHeaders)) {
    return {
      success: false,
      message:
        "Cannot export backup: sheet '" +
        sheetName +
        "' has mismatched headers (expected [" +
        expectedHeaders.join(", ") +
        "]).",
    };
  }

  if (lastRow === 1) {
    return {
      success: true,
      data: { headers: expectedHeaders.slice(), rows: [] },
    };
  }

  const rawRows = sheet
    .getRange(2, 1, lastRow - 1, expectedHeaders.length)
    .getValues();
  const rows = rowPredicate ? rawRows.filter(rowPredicate) : rawRows;

  return {
    success: true,
    data: { headers: expectedHeaders.slice(), rows: rows },
  };
}

function _readRawOpeningBalance(configSheet) {
  if (!configSheet) return "";
  const value = configSheet.getRange(CONFIG.OPENING_BALANCE_CELL).getValue();
  const isEmpty = value === "" || value === null || value === undefined;
  if (!isEmpty) return value;

  // Read-only fallback for sheets still on the legacy B1/B2 layout.
  const legacyTitle = String(
    configSheet.getRange("B1").getValue() || "",
  ).trim();
  if (legacyTitle === CONFIG.OPENING_BALANCE_TITLE) {
    const legacyValue = configSheet.getRange("B2").getValue();
    if (
      legacyValue !== "" &&
      legacyValue !== null &&
      legacyValue !== undefined
    ) {
      return legacyValue;
    }
  }
  return value;
}

/**
 * Prepares one decoded backup cell for writing to Google Sheets. Blanks become
 * empty strings; formula-leading strings go through _sanitizeForSheet so Sheets
 * cannot execute them as formulas; strings starting with a literal apostrophe
 * gain an extra leading apostrophe because Sheets strips one leading apostrophe
 * as its plain-text escape prefix. Numbers, booleans and Dates pass through.
 *
 * @param {*} value
 * @returns {*}
 */
function _prepareCellForRestoreWrite(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") {
    if (value.length > 0 && value[0] === "'") {
      return "'" + value;
    }
    return _sanitizeForSheet(value);
  }
  return value;
}

function _replaceTabForRestore(spreadsheet, sheetName, headers, rows) {
  let sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
  } else {
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow > 0 && lastColumn > 0) {
      sheet.getRange(1, 1, lastRow, lastColumn).clearContent();
    }
  }

  // Apply the plain-text format to the Date column before writing data rows,
  // matching saveData/_sortSheetByDate so YYYY-MM-DD strings stay strings.
  const dateCol = headers.indexOf("Date") + 1;
  if (dateCol > 0 && rows.length > 0) {
    sheet.getRange(2, dateCol, rows.length, 1).setNumberFormat("@");
  }

  const grid = new Array(rows.length + 1);
  grid[0] = headers.slice();
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const preparedRow = new Array(headers.length);
    for (let c = 0; c < headers.length; c++) {
      preparedRow[c] = _prepareCellForRestoreWrite(row[c]);
    }
    grid[r + 1] = preparedRow;
  }

  sheet.getRange(1, 1, grid.length, headers.length).setValues(grid);
}

function _writeOpeningBalanceForRestore(spreadsheet, openingBalance) {
  let configSheet = spreadsheet.getSheetByName(CONFIG.CONFIG_SHEET);
  if (!configSheet) {
    configSheet = spreadsheet.insertSheet(CONFIG.CONFIG_SHEET);
  }

  // Migrate legacy B1/B2 layout safely without ever overwriting A2 (admin
  // passkey) or a real viewer passkey in B2. When B1 is "Initial Balance", B2
  // held the old balance rather than a viewer passkey, so clear B2 before
  // relabelling B1 to "View Only Passkey".
  const legacyTitle = String(
    configSheet.getRange("B1").getValue() || "",
  ).trim();
  if (legacyTitle === CONFIG.OPENING_BALANCE_TITLE) {
    const legacyBalanceCell = configSheet.getRange("B2");
    const legacyValue = legacyBalanceCell.getValue();
    if (
      legacyValue !== "" &&
      legacyValue !== null &&
      legacyValue !== undefined
    ) {
      legacyBalanceCell.clearContent();
    }
  }

  configSheet
    .getRange(1, 1, 1, 3)
    .setValues([
      [
        CONFIG.API_KEY_TITLE,
        CONFIG.VIEW_ONLY_API_KEY_TITLE,
        CONFIG.OPENING_BALANCE_TITLE,
      ],
    ]);

  const balanceCell = configSheet.getRange(CONFIG.OPENING_BALANCE_CELL);
  const preparedBalance = _prepareCellForRestoreWrite(openingBalance);
  balanceCell.setNumberFormat(
    typeof openingBalance === "string" && openingBalance !== ""
      ? "@"
      : "General",
  );
  balanceCell.setValue(preparedBalance);
}

function _readRawTabForVerification(spreadsheet, sheetName, expectedHeaders) {
  const sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    return {
      success: false,
      message: "Verification failed: sheet '" + sheetName + "' is missing.",
    };
  }

  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow === 0 || lastColumn !== expectedHeaders.length) {
    return {
      success: false,
      message:
        "Verification failed: sheet '" +
        sheetName +
        "' has unexpected dimensions.",
    };
  }

  const actualHeaders = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
  if (!_headersMatchExact(actualHeaders, expectedHeaders)) {
    return {
      success: false,
      message:
        "Verification failed: sheet '" + sheetName + "' headers do not match.",
    };
  }

  if (lastRow === 1) {
    return { success: true, rows: [] };
  }

  const rows = sheet
    .getRange(2, 1, lastRow - 1, expectedHeaders.length)
    .getValues();
  return { success: true, rows: rows };
}
