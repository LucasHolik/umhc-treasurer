const READ_ACTIONS = new Set([
  "ping",
  "logout",
  "getData",
  "getAppData",
  "getOpeningBalance",
  "getSplitGroup",
  "getSplitHistory",
]);

const WRITE_ACTIONS = new Set([
  "saveData",
  "addTag",
  "updateExpenses",
  "deleteTag",
  "renameTag",
  "processTagOperations",
  "saveOpeningBalance",
  "splitTransaction",
  "revertSplit",
  "editSplit",
]);

const AUTH_ACTIONS = new Set(["login"]);

// Admin-only actions that write nothing and therefore belong in neither the
// read nor the write allow-list. A viewer is refused by the router.
const ADMIN_ACTIONS = new Set(["suggestTags"]);

function isKnownAction(action) {
  return (
    READ_ACTIONS.has(action) ||
    WRITE_ACTIONS.has(action) ||
    AUTH_ACTIONS.has(action) ||
    ADMIN_ACTIONS.has(action)
  );
}

function isActionAllowed(action, role) {
  if (role === "admin") return true;
  if (role === "viewer") {
    return READ_ACTIONS.has(action) || AUTH_ACTIONS.has(action);
  }
  return false;
}

const RESTORE_IN_PROGRESS_MESSAGE =
  "Database restore in progress. Please try again after the spreadsheet owner finishes.";

function _restoreBlockedResponse() {
  if (
    typeof Service_Backup !== "undefined" &&
    Service_Backup.getStatus().restoreInProgress
  ) {
    return {
      success: false,
      message: RESTORE_IN_PROGRESS_MESSAGE,
    };
  }
  return null;
}

// Serialises the restore-marker check with the same script lock as the
// protected action so a request waiting behind a failed restore is still
// refused rather than running against partial data (D-029). Re-entrant locks
// in the underlying services nest cleanly inside this outer lock.
function _runProtectedAction(fn) {
  return Service_Lock.withScriptLock(() => {
    const blocked = _restoreBlockedResponse();
    if (blocked) return blocked;
    return fn();
  });
}

// Main entry point
function doGet(e) {
  try {
    const action = e?.parameter?.action || "login";
    const timestamp = e?.parameter?.timestamp;
    const signature = e?.parameter?.signature;

    const authResult = Service_Auth.verifyRequest(
      action,
      timestamp,
      signature,
      e?.parameter,
    );
    if (!authResult || !authResult.authorized) {
      return createJsonResponse(
        { success: false, message: "Unauthorized" },
        e?.parameter?.callback,
      );
    }
    // Least-privilege default: anything that isn't explicitly "admin" (missing,
    // misspelled, a future role, or a corrupted session) is treated as viewer.
    const role = authResult.role === "admin" ? "admin" : "viewer";

    if (isKnownAction(action) && !isActionAllowed(action, role)) {
      return createJsonResponse(
        { success: false, message: "Forbidden" },
        e?.parameter?.callback,
      );
    }

    let response;
    switch (action) {
      case "login":
        response = _runProtectedAction(() => Service_Auth.login(role));
        break;
      case "ping":
        response = { success: true, role: role };
        break;
      case "logout":
        Service_Session.invalidateSession(e?.parameter?.sessionId);
        response = { success: true };
        break;
      case "saveData":
        if (!e?.parameter?.data) {
          response = {
            success: false,
            message: "Missing required parameter: data",
          };
        } else {
          const validation = validateJsonParameter(e.parameter.data, "array");
          if (!validation.valid) {
            response = {
              success: false,
              message: "Invalid data parameter: " + validation.message,
            };
          } else {
            response = _runProtectedAction(() => Service_Sheet.saveData(e));
          }
        }
        break;
      case "getData":
        response = _runProtectedAction(() => Service_Sheet.getData());
        break;
      case "getAppData":
        response = _runProtectedAction(() => getAppData());
        break;
      case "suggestTags":
        if (!e?.parameter?.rows) {
          response = {
            success: false,
            message: "Missing required parameter: rows",
          };
        } else {
          const validation = validateJsonParameter(e.parameter.rows, "array");
          if (!validation.valid) {
            response = {
              success: false,
              message: "Invalid rows parameter: " + validation.message,
            };
          } else {
            // Service_AI.suggestTags checks the restore marker and reads tags
            // under the script lock, then releases the lock before calling the
            // external AI provider (D-029, D-030).
            response = Service_AI.suggestTags(e);
          }
        }
        break;
      case "addTag":
        if (!e?.parameter?.type || !e?.parameter?.value) {
          response = {
            success: false,
            message: "Missing required parameters: type, value",
          };
        } else {
          response = _runProtectedAction(() =>
            Service_Tags.addTag(
              e?.parameter?.type,
              e?.parameter?.value,
              e?.parameter?.extraData,
            ),
          );
        }
        break;
      case "updateExpenses":
        if (!e?.parameter?.data) {
          response = {
            success: false,
            message: "Missing required parameter: data",
          };
        } else {
          const validation = validateJsonParameter(e.parameter.data, "array");
          if (!validation.valid) {
            response = {
              success: false,
              message: "Invalid data parameter: " + validation.message,
            };
          } else {
            response = _runProtectedAction(() =>
              Service_Sheet.updateExpenses(e),
            );
          }
        }
        break;
      case "deleteTag":
        if (!e?.parameter?.type || !e?.parameter?.value) {
          response = {
            success: false,
            message: "Missing required parameters: type, value",
          };
        } else {
          response = _runProtectedAction(() => Service_Tags.deleteTag(e));
        }
        break;
      case "renameTag":
        if (
          !e?.parameter?.type ||
          !e?.parameter?.oldValue ||
          !e?.parameter?.newValue
        ) {
          response = {
            success: false,
            message: "Missing required parameters: type, oldValue, newValue",
          };
        } else {
          response = _runProtectedAction(() => Service_Tags.renameTag(e));
        }
        break;
      case "processTagOperations":
        if (!e?.parameter?.operations) {
          response = {
            success: false,
            message: "Missing required parameter: operations",
          };
        } else {
          const validation = validateJsonParameter(
            e.parameter.operations,
            "array",
          );
          if (!validation.valid) {
            response = {
              success: false,
              message: "Invalid operations parameter: " + validation.message,
            };
          } else {
            response = _runProtectedAction(() =>
              Service_Tags.processTagOperations(e),
            );
          }
        }
        break;
      case "getOpeningBalance":
        response = _runProtectedAction(() => Service_Sheet.getOpeningBalance());
        break;
      case "saveOpeningBalance":
        if (
          e?.parameter?.balance === undefined ||
          e?.parameter?.balance === null
        ) {
          response = {
            success: false,
            message: "Missing required parameter: balance",
          };
        } else {
          response = _runProtectedAction(() =>
            Service_Sheet.saveOpeningBalance(e),
          );
        }
        break;
      case "splitTransaction":
        if (!e?.parameter?.data) {
          response = {
            success: false,
            message: "Missing required parameter: data",
          };
        } else {
          const validation = validateJsonParameter(e.parameter.data, "object");
          if (!validation.valid) {
            response = {
              success: false,
              message: "Invalid data parameter: " + validation.message,
            };
          } else {
            response = _runProtectedAction(() => Service_Split.processSplit(e));
          }
        }
        break;
      case "revertSplit":
        if (!e?.parameter?.groupId) {
          response = {
            success: false,
            message: "Missing required parameter: groupId",
          };
        } else {
          response = _runProtectedAction(() => Service_Split.revertSplit(e));
        }
        break;
      case "editSplit":
        if (!e?.parameter?.groupId || !e?.parameter?.data) {
          response = {
            success: false,
            message: "Missing required parameters: groupId, data",
          };
        } else {
          const validation = validateJsonParameter(e.parameter.data, "object");
          if (!validation.valid) {
            response = {
              success: false,
              message: "Invalid data parameter: " + validation.message,
            };
          } else {
            response = _runProtectedAction(() => Service_Split.editSplit(e));
          }
        }
        break;
      case "getSplitGroup":
        if (!e?.parameter?.groupId) {
          response = {
            success: false,
            message: "Missing required parameter: groupId",
          };
        } else {
          response = _runProtectedAction(() => Service_Split.getSplitGroup(e));
        }
        break;
      case "getSplitHistory":
        // page and pageSize are optional (have defaults in service), so strictly checking them might break default behavior.
        // However, checking that parameters object exists is still good practice if we expect at least empty params.
        // But since the original check was just 'e?.parameter', and we want to be specific...
        // If no required params, we can skip check or check for existence of known optionals?
        // Let's assume the client always sends page.
        if (!e?.parameter) {
          response = { success: false, message: "Missing parameters" };
        } else {
          response = _runProtectedAction(() =>
            Service_Split.getSplitHistory(e),
          );
        }
        break;
      default:
        response = { success: false, message: "Invalid action" };
    }

    return createJsonResponse(response, e?.parameter?.callback);
  } catch (error) {
    console.error("Server error in doGet:", error);
    return createJsonResponse(
      { success: false, message: "Server error. Please try again." },
      e?.parameter?.callback,
    );
  }
}

// Reads everything under ONE script lock so expenses, tags, opening balance
// and splits all come from the same moment: entirely before a write or
// entirely after it. The services' own locks nest inside it (Service_Lock).
// If any part fails, the whole load fails: the client keeps its last good
// state rather than showing partial data as if it were correct.
function getAppData() {
  return Service_Lock.withScriptLock(() => {
    let part = "expenses";
    try {
      const expenses = Service_Sheet.getData();
      if (!expenses.success) throw new Error(expenses.message);

      part = "tags";
      const tags = Service_Tags.getTags();

      part = "opening balance";
      const openingBalance = Service_Sheet.getOpeningBalance();
      if (!openingBalance.success) throw new Error(openingBalance.message);

      part = "split transactions";
      const splitTransactions = Service_Split.getAllSplitHistory();
      if (!splitTransactions.success) {
        throw new Error(splitTransactions.message);
      }

      return {
        success: true,
        data: {
          expenses: expenses.data,
          tags: tags,
          openingBalance: openingBalance.balance,
          splitTransactions: splitTransactions.data,
          // The typeof guard keeps an old deployment without Service_AI.gs
          // readable by a new client, which falls back to the default when
          // this is null. getStatus never throws, so it cannot fail the read.
          ai: typeof Service_AI !== "undefined" ? Service_AI.getStatus() : null,
        },
      };
    } catch (error) {
      console.error("Error in getAppData (" + part + "): " + error.toString());
      return {
        success: false,
        message: "Error loading app data",
      };
    }
  });
}

// Reserved words and the non-callable global constants pass the identifier
// regex but cannot be called, so a reply wrapped in one is not valid JSONP.
// Treat them as invalid names and fall back to the default callback.
const RESERVED_CALLBACK_NAMES = new Set([
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "let",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "undefined",
  "var",
  "void",
  "while",
  "with",
  "yield",
  "NaN",
  "Infinity",
]);

function createJsonResponse(data, callback) {
  // Validate callback to prevent XSS - only allow safe JavaScript identifiers
  let safeCallback = callback || "callback";
  const callbackRegex = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;

  if (
    !callbackRegex.test(safeCallback) ||
    RESERVED_CALLBACK_NAMES.has(safeCallback)
  ) {
    // Log the attempt and use default callback
    console.warn("Invalid callback parameter detected: " + safeCallback);
    safeCallback = "callback";
  }

  const jsonp = safeCallback + "(" + JSON.stringify(data) + ")";
  return ContentService.createTextOutput(jsonp).setMimeType(
    ContentService.MimeType.JAVASCRIPT,
  );
}

/**
 * Sanitizes a user-supplied string before writing it to a Google Sheets cell.
 * Prefixes values that start with a formula character (=, +, -, @, tab, CR)
 * with an apostrophe so Sheets treats them as plain text, preventing formula injection.
 * @param {*} value
 * @returns {string}
 */
function _sanitizeForSheet(value) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (
    str.length > 0 &&
    ["=", "+", "-", "@", "\t", "\r", "\n"].includes(str[0])
  ) {
    return "'" + str;
  }
  return str;
}

/**
 * Applies _sanitizeForSheet to every string cell of a getValues()-style grid
 * before it is written back with setValues. getValues() returns stored text
 * without the protective apostrophe, so writing a grid back raw would turn a
 * value such as "-Misc" or "=..." into a formula (#ERROR! or worse) in every
 * untouched cell. Numbers, dates and booleans are left as they are, and
 * already-sanitised strings pass through unchanged.
 * @param {Array<Array<*>>} values
 * @returns {Array<Array<*>>}
 */
function _sanitizeGridForSheet(values) {
  return values.map((row) =>
    row.map((v) => (typeof v === "string" ? _sanitizeForSheet(v) : v)),
  );
}

function validateJsonParameter(jsonString, expectedType) {
  try {
    if (!jsonString) return { valid: false, message: "Missing content" };
    const parsed = JSON.parse(jsonString);
    if (expectedType === "array" && !Array.isArray(parsed)) {
      return { valid: false, message: "Expected array" };
    }
    if (
      expectedType === "object" &&
      (Array.isArray(parsed) || typeof parsed !== "object" || parsed === null)
    ) {
      return { valid: false, message: "Expected object" };
    }
    return { valid: true };
  } catch (e) {
    return { valid: false, message: "Invalid JSON format" };
  }
}
