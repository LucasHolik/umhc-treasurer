// google-apps-script/Service_Backup.gs
//
// Defines the versioned backup envelope, cell codec, canonical serialisation,
// SHA-256 checksum verification, read-only restore preview, locked export, and
// fail-closed, rerunnable restore (D-027, D-028, D-029).
// All SpreadsheetApp access stays in Service_Sheet.gs; all LockService access
// stays in Service_Lock.gs.

const Service_Backup = {
  /**
   * Reports whether a restore is currently marked in progress in Script
   * Properties. Reads nothing from the spreadsheet and modifies nothing.
   *
   * @returns {{ restoreInProgress: boolean }}
   */
  getStatus: function () {
    return { restoreInProgress: _isRestoreInProgress() };
  },

  /**
   * Parses and validates a backup JSON string without writing any sheet cell,
   * Script Property, or restore marker. Structural or integrity failures return
   * `{ success: false, errors, warnings, message }`; imperfect-but-restorable
   * databases return `{ success: true, preview, warnings }`.
   *
   * @param {string} jsonText
   * @returns {{
   *   success: boolean,
   *   preview?: {
   *     format: string,
   *     version: number,
   *     exportedAt: string,
   *     counts: { finances: number, tags: number, splitTransactions: number },
   *     hasPasskeys: boolean,
   *   },
   *   errors?: string[],
   *   warnings?: string[],
   *   message?: string,
   * }}
   */
  previewRestore: function (jsonText) {
    const validated = _validateBackupJson(jsonText);
    if (!validated.success) {
      return {
        success: false,
        errors: validated.errors,
        warnings: [],
        message: validated.errors[0] || "Backup validation failed.",
      };
    }

    const passkeyStatus = Service_Sheet.hasPasskeys();
    const warnings = _collectBackupWarnings(
      validated.envelope.data,
      validated.decoded,
      passkeyStatus,
    );

    return {
      success: true,
      preview: {
        format: BACKUP_CONFIG.FORMAT,
        version: BACKUP_CONFIG.VERSION,
        exportedAt: validated.envelope.exportedAt,
        counts: {
          finances: validated.decoded.finances.length,
          tags: validated.decoded.tags.length,
          splitTransactions: validated.decoded.splitTransactions.length,
        },
        hasPasskeys: Boolean(passkeyStatus.any),
      },
      warnings: warnings,
    };
  },

  /**
   * Reads the stored spreadsheet snapshot under one script lock, refuses if a
   * restore is marked in progress, encodes all cells into the versioned JSON
   * envelope with SHA-256 checksum, and checks the 25 MiB UTF-8 byte limit.
   * Performs zero writes to the spreadsheet or Drive.
   *
   * @returns {{
   *   success: boolean,
   *   filename?: string,
   *   json?: string,
   *   message?: string,
   * }}
   */
  exportBackup: function () {
    return Service_Lock.withScriptLock(function () {
      if (_isRestoreInProgress()) {
        return {
          success: false,
          message: "Cannot export backup while a restore is in progress.",
        };
      }

      try {
        const snapshotResult = Service_Sheet.readBackupSnapshot();
        if (!snapshotResult || !snapshotResult.success) {
          return {
            success: false,
            message:
              (snapshotResult && snapshotResult.message) ||
              "Failed to read spreadsheet data for backup.",
          };
        }

        const snapshot = snapshotResult.snapshot;
        const now = new Date();
        const exportedAt = now.toISOString();
        const filename = _formatBackupFilename(exportedAt);

        const data = {
          finances: {
            headers: snapshot.finances.headers.slice(),
            rows: _encodeSheetRows(
              CONFIG.SHEET_NAME,
              snapshot.finances.headers,
              snapshot.finances.rows,
            ),
          },
          tags: {
            headers: snapshot.tags.headers.slice(),
            rows: _encodeSheetRows(
              CONFIG.TAGS_SHEET_NAME,
              snapshot.tags.headers,
              snapshot.tags.rows,
            ),
          },
          splitTransactions: {
            headers: snapshot.splitTransactions.headers.slice(),
            rows: _encodeSheetRows(
              CONFIG.SPLIT_SHEET_NAME,
              snapshot.splitTransactions.headers,
              snapshot.splitTransactions.rows,
            ),
          },
          openingBalance: _encodeOpeningBalance(snapshot.openingBalance),
        };

        const envelopeWithoutChecksum = {
          format: BACKUP_CONFIG.FORMAT,
          version: BACKUP_CONFIG.VERSION,
          exportedAt: exportedAt,
          data: data,
        };
        const checksum = _computeBackupChecksum(envelopeWithoutChecksum);
        const envelope = {
          format: BACKUP_CONFIG.FORMAT,
          version: BACKUP_CONFIG.VERSION,
          exportedAt: exportedAt,
          data: data,
          checksum: checksum,
        };

        const json = JSON.stringify(envelope);
        if (_exceedsBackupSizeLimit(json)) {
          return {
            success: false,
            message: "Backup exceeds the 25 MiB size limit.",
          };
        }

        return {
          success: true,
          filename: filename,
          json: json,
        };
      } catch (error) {
        console.error("Error exporting backup:", error);
        return {
          success: false,
          message:
            error && error.message ? error.message : "Failed to export backup.",
        };
      }
    });
  },

  /**
   * Replaces all app-owned spreadsheet data from a validated backup JSON
   * string. Validates the confirmation phrase and full backup file before
   * acquiring the script lock, setting the restore marker, or writing any
   * cell. Inside the lock, sets a persistent Script Properties marker before
   * the first write, replaces Finances, Tags, Split Transactions and Config's
   * opening balance (preserving passkeys and unrelated tabs), reads the sheet
   * back to verify canonical equality, and clears the marker only after
   * verification succeeds. On any error, leaves the marker set so the public
   * app fails closed and the owner can rerun the same file to recover (D-029).
   *
   * @param {string} jsonText
   * @param {string} confirmation
   * @returns {{
   *   success: boolean,
   *   message: string,
   *   restored?: { finances: number, tags: number, splitTransactions: number },
   *   warnings?: string[],
   *   errors?: string[],
   *   restoreInProgress?: boolean,
   * }}
   */
  restoreBackup: function (jsonText, confirmation) {
    if (
      typeof confirmation !== "string" ||
      confirmation !== BACKUP_CONFIG.CONFIRMATION_PHRASE
    ) {
      return {
        success: false,
        message:
          'Restore cancelled. Type "' +
          BACKUP_CONFIG.CONFIRMATION_PHRASE +
          '" exactly to confirm.',
      };
    }

    const validated = _validateBackupJson(jsonText);
    if (!validated.success) {
      return {
        success: false,
        errors: validated.errors,
        message: validated.errors[0] || "Backup validation failed.",
      };
    }

    return Service_Lock.withScriptLock(function () {
      let stage = "setting restore marker";
      try {
        // Set the persistent marker before the first sheet write. An existing
        // marker is intentionally overwritten rather than blocking recovery,
        // because rerunning the same restore is the recovery path (D-029).
        _setRestoreInProgress(new Date().toISOString());

        stage = "replacing sheet data";
        Service_Sheet.replaceAppDataForRestore(validated.decoded);

        stage = "reading back restored data";
        const verificationRead =
          Service_Sheet.readRestoreVerificationSnapshot();
        if (!verificationRead || !verificationRead.success) {
          console.error("Backup restore failed (reading back restored data).");
          return _incompleteRestoreFailure(
            "could not read back the restored spreadsheet",
          );
        }

        stage = "verifying restored data";
        const expectedCanonical = _canonicaliseDecodedDataForVerify(
          validated.decoded,
        );
        const actualCanonical = _canonicaliseDecodedDataForVerify(
          verificationRead.snapshot,
        );
        if (expectedCanonical !== actualCanonical) {
          console.error("Backup restore failed (verification mismatch).");
          return _incompleteRestoreFailure(
            "the restored spreadsheet did not match the backup file",
          );
        }

        const passkeyStatus = Service_Sheet.hasPasskeys();
        const warnings = _collectBackupWarnings(
          validated.envelope.data,
          validated.decoded,
          passkeyStatus,
        );

        // Clear the marker last, and never in a finally block.
        stage = "clearing restore marker";
        _clearRestoreInProgress();

        return {
          success: true,
          message: "Backup restored and verified successfully.",
          restored: {
            finances: validated.decoded.finances.length,
            tags: validated.decoded.tags.length,
            splitTransactions: validated.decoded.splitTransactions.length,
          },
          warnings: warnings,
        };
      } catch (error) {
        // Never log error details, row values or secrets.
        console.error("Backup restore failed (" + stage + ").");
        if (stage === "setting restore marker") {
          return {
            success: false,
            restoreInProgress: _isRestoreInProgress(),
            message:
              "Restore could not start because the restore marker could not be saved. No spreadsheet data was modified.",
          };
        }
        return _incompleteRestoreFailure("failed while " + stage);
      }
    });
  },
};

// --- Private constants & helpers -------------------------------------------

const BACKUP_ENVELOPE_KEYS = [
  "format",
  "version",
  "exportedAt",
  "data",
  "checksum",
];

const BACKUP_DATA_KEYS = [
  "finances",
  "tags",
  "splitTransactions",
  "openingBalance",
];

const BACKUP_SHEET_KEYS = ["headers", "rows"];
const BACKUP_MAX_SCHEMA_ERRORS = 50;
const BACKUP_MAX_WARNINGS = 100;
const BACKUP_ISO_UTC_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?Z$/;

function _isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function _hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function _utf8ByteLength(str) {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function _exceedsBackupSizeLimit(jsonText) {
  if (jsonText.length > BACKUP_CONFIG.MAX_BYTES) return true;
  if (jsonText.length * 3 <= BACKUP_CONFIG.MAX_BYTES) return false;
  return _utf8ByteLength(jsonText) > BACKUP_CONFIG.MAX_BYTES;
}

function _parseIsoUtcDate(value) {
  if (typeof value !== "string") return null;
  const match = BACKUP_ISO_UTC_RE.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const ms = match[7] ? Number(match[7].slice(0, 3).padEnd(3, "0")) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }

  const date = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second, ms),
  );
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  ) {
    return null;
  }
  return date;
}

// --- Private JSON cell codec -----------------------------------------------

function _encodeBackupCell(value) {
  if (value === null) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Unsupported non-finite numeric cell value.");
    }
    return value;
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error("Unsupported invalid Date cell value.");
    }
    return { type: "date", value: value.toISOString() };
  }
  throw new Error("Unsupported cell type: " + typeof value);
}

function _formatBackupFilename(exportedAt) {
  const stamp = exportedAt.slice(0, 19).replace(/:/g, "") + "Z";
  return BACKUP_CONFIG.FORMAT + "-" + stamp + ".json";
}

function _encodeSheetRows(sheetName, headers, rows) {
  const encoded = new Array(rows.length);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const encodedRow = new Array(row.length);
    for (let c = 0; c < row.length; c++) {
      try {
        encodedRow[c] = _encodeBackupCell(row[c]);
      } catch (error) {
        throw new Error(
          sheetName +
            " row " +
            (r + 2) +
            " column '" +
            headers[c] +
            "': " +
            error.message,
        );
      }
    }
    encoded[r] = encodedRow;
  }
  return encoded;
}

function _encodeOpeningBalance(value) {
  try {
    return _encodeBackupCell(value);
  } catch (error) {
    throw new Error("Config opening balance: " + error.message);
  }
}

function _decodeBackupCell(value) {
  if (value === null) return { valid: true, value: null };
  if (typeof value === "string" || typeof value === "boolean") {
    return { valid: true, value: value };
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return { valid: false, reason: "non-finite number" };
    }
    return { valid: true, value: value };
  }
  if (_isPlainObject(value)) {
    const keys = Object.keys(value);
    if (
      keys.length !== 2 ||
      !_hasOwn(value, "type") ||
      !_hasOwn(value, "value") ||
      value.type !== "date"
    ) {
      return { valid: false, reason: "unsupported object cell value" };
    }
    const parsed = _parseIsoUtcDate(value.value);
    if (!parsed) {
      return { valid: false, reason: "invalid ISO UTC date value" };
    }
    return { valid: true, value: parsed };
  }
  if (Array.isArray(value)) {
    return { valid: false, reason: "array cell values are not supported" };
  }
  return { valid: false, reason: "unsupported cell type " + typeof value };
}

// --- Private canonical serialisation and SHA-256 checksum ------------------

function _canonicaliseBackupValue(value) {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(_canonicaliseBackupValue);
  }
  const sorted = {};
  const keys = Object.keys(value).sort();
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (value[key] !== undefined) {
      // Use defineProperty so a JSON key named "__proto__" becomes a normal
      // own property instead of invoking Object.prototype.__proto__.
      Object.defineProperty(sorted, key, {
        value: _canonicaliseBackupValue(value[key]),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  return sorted;
}

function _canonicalStringifyBackup(value) {
  return JSON.stringify(_canonicaliseBackupValue(value));
}

function _computeBackupChecksum(envelopeWithoutChecksum) {
  const canonical = _canonicalStringifyBackup(envelopeWithoutChecksum);
  const digestBytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonical,
    Utilities.Charset.UTF_8,
  );
  return digestBytes.reduce(function (hex, byte) {
    const v = (byte < 0 ? byte + 256 : byte).toString(16);
    return hex + (v.length === 1 ? "0" + v : v);
  }, "");
}

function _isConstantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

function _verifyEnvelopeChecksum(envelope) {
  if (
    typeof envelope.checksum !== "string" ||
    !/^[0-9a-f]{64}$/i.test(envelope.checksum)
  ) {
    return {
      valid: false,
      error: "Backup checksum is missing or not a valid SHA-256 hex digest.",
    };
  }
  const payload = {};
  const keys = Object.keys(envelope);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key !== "checksum") {
      Object.defineProperty(payload, key, {
        value: envelope[key],
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  const expected = _computeBackupChecksum(payload);
  if (!_isConstantTimeEqual(envelope.checksum.toLowerCase(), expected)) {
    return {
      valid: false,
      error: "Backup checksum mismatch. The file may be corrupted or modified.",
    };
  }
  return { valid: true };
}

function _isRestoreInProgress() {
  const raw = PropertiesService.getScriptProperties().getProperty(
    BACKUP_CONFIG.PROPERTY_RESTORE_IN_PROGRESS,
  );
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return trimmed !== "" && trimmed !== "false";
}

function _setRestoreInProgress(startedAt) {
  PropertiesService.getScriptProperties().setProperty(
    BACKUP_CONFIG.PROPERTY_RESTORE_IN_PROGRESS,
    String(startedAt),
  );
}

function _clearRestoreInProgress() {
  PropertiesService.getScriptProperties().deleteProperty(
    BACKUP_CONFIG.PROPERTY_RESTORE_IN_PROGRESS,
  );
}

function _incompleteRestoreFailure(reason) {
  return {
    success: false,
    restoreInProgress: true,
    message:
      "Restore is incomplete (" +
      reason +
      "). The app is locked to prevent access to partial data. Run the restore again with the same backup file to complete recovery.",
  };
}

function _normaliseCellForComparison(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Unsupported non-finite numeric cell value.");
    }
    return value === 0 ? 0 : value;
  }
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error("Unsupported invalid Date cell value.");
    }
    return { type: "date", value: value.toISOString() };
  }
  throw new Error("Unsupported cell type: " + typeof value);
}

function _canonicaliseDecodedDataForVerify(data) {
  return _canonicalStringifyBackup({
    finances: {
      headers: CONFIG.HEADERS.slice(),
      rows: data.finances.map((row) => row.map(_normaliseCellForComparison)),
    },
    tags: {
      headers: CONFIG.TAGS_HEADERS.slice(),
      rows: data.tags.map((row) => row.map(_normaliseCellForComparison)),
    },
    splitTransactions: {
      headers: CONFIG.SPLIT_HEADERS.slice(),
      rows: data.splitTransactions.map((row) =>
        row.map(_normaliseCellForComparison),
      ),
    },
    openingBalance: _normaliseCellForComparison(data.openingBalance),
  });
}

// --- Private validation & warning collection -------------------------------

function _failValidation(message) {
  return { success: false, errors: [message] };
}

function _validateBackupJson(jsonText) {
  if (typeof jsonText !== "string" || jsonText.length === 0) {
    return _failValidation("Backup input must be a non-empty JSON string.");
  }
  if (_exceedsBackupSizeLimit(jsonText)) {
    return _failValidation("Backup file exceeds the 25 MiB size limit.");
  }
  if (jsonText.trim() === "") {
    return _failValidation("Backup input must be a non-empty JSON string.");
  }

  let envelope;
  try {
    envelope = JSON.parse(jsonText);
  } catch (error) {
    return _failValidation(
      "Invalid JSON: the backup file could not be parsed.",
    );
  }

  if (!_isPlainObject(envelope)) {
    return _failValidation(
      "Malformed backup envelope: expected a JSON object.",
    );
  }

  if (envelope.format !== BACKUP_CONFIG.FORMAT) {
    return _failValidation(
      'Unsupported backup format. Expected "' + BACKUP_CONFIG.FORMAT + '".',
    );
  }

  if (envelope.version !== BACKUP_CONFIG.VERSION) {
    return _failValidation(
      "Unsupported backup version: " +
        String(envelope.version) +
        ". Expected version " +
        BACKUP_CONFIG.VERSION +
        ".",
    );
  }

  const envelopeKeys = Object.keys(envelope);
  for (let i = 0; i < BACKUP_ENVELOPE_KEYS.length; i++) {
    if (!_hasOwn(envelope, BACKUP_ENVELOPE_KEYS[i])) {
      return _failValidation(
        "Malformed backup envelope: missing required field '" +
          BACKUP_ENVELOPE_KEYS[i] +
          "'.",
      );
    }
  }
  for (let i = 0; i < envelopeKeys.length; i++) {
    if (BACKUP_ENVELOPE_KEYS.indexOf(envelopeKeys[i]) === -1) {
      return _failValidation(
        "Malformed backup envelope: unknown field '" + envelopeKeys[i] + "'.",
      );
    }
  }

  const checksumResult = _verifyEnvelopeChecksum(envelope);
  if (!checksumResult.valid) {
    return _failValidation(checksumResult.error);
  }

  if (!_parseIsoUtcDate(envelope.exportedAt)) {
    return _failValidation(
      "Malformed backup envelope: exportedAt must be a valid ISO UTC timestamp.",
    );
  }

  const data = envelope.data;
  if (!_isPlainObject(data)) {
    return _failValidation("Malformed backup data: expected an object.");
  }

  const dataKeys = Object.keys(data);
  for (let i = 0; i < BACKUP_DATA_KEYS.length; i++) {
    if (!_hasOwn(data, BACKUP_DATA_KEYS[i])) {
      return _failValidation(
        "Missing backup data section: '" + BACKUP_DATA_KEYS[i] + "'.",
      );
    }
  }
  for (let i = 0; i < dataKeys.length; i++) {
    if (BACKUP_DATA_KEYS.indexOf(dataKeys[i]) === -1) {
      return _failValidation(
        "Unknown backup data section: '" + dataKeys[i] + "'.",
      );
    }
  }

  const errors = [];
  const finances = _validateSheetSection(
    "finances",
    data.finances,
    CONFIG.HEADERS,
    errors,
  );
  const tags = _validateSheetSection(
    "tags",
    data.tags,
    CONFIG.TAGS_HEADERS,
    errors,
  );
  const splitTransactions = _validateSheetSection(
    "splitTransactions",
    data.splitTransactions,
    CONFIG.SPLIT_HEADERS,
    errors,
  );

  if (splitTransactions) {
    const splitTypeIndex = CONFIG.SPLIT_HEADERS.indexOf("Split Type");
    for (let i = 0; i < splitTransactions.length; i++) {
      if (splitTransactions[i][splitTypeIndex] === CONFIG.SPLIT_TYPES.PENDING) {
        _pushError(
          errors,
          "splitTransactions row " +
            (i + 1) +
            " has Split Type PENDING, which is not permitted in backup data.",
        );
      }
    }
  }

  const decodedBalance = _decodeBackupCell(data.openingBalance);
  if (!decodedBalance.valid) {
    _pushError(
      errors,
      "openingBalance has an unsupported value: " + decodedBalance.reason + ".",
    );
  }

  if (errors.length > 0) {
    return { success: false, errors: errors };
  }

  return {
    success: true,
    envelope: envelope,
    decoded: {
      finances: finances,
      tags: tags,
      splitTransactions: splitTransactions,
      openingBalance: decodedBalance.value,
    },
  };
}

function _pushError(errors, message) {
  if (errors.length < BACKUP_MAX_SCHEMA_ERRORS) {
    errors.push(message);
  }
}

function _validateSheetSection(sectionName, section, expectedHeaders, errors) {
  if (!_isPlainObject(section)) {
    _pushError(errors, "Section '" + sectionName + "' must be an object.");
    return null;
  }

  const sectionKeys = Object.keys(section);
  for (let i = 0; i < BACKUP_SHEET_KEYS.length; i++) {
    if (!_hasOwn(section, BACKUP_SHEET_KEYS[i])) {
      _pushError(
        errors,
        "Section '" +
          sectionName +
          "' is missing '" +
          BACKUP_SHEET_KEYS[i] +
          "'.",
      );
      return null;
    }
  }
  for (let i = 0; i < sectionKeys.length; i++) {
    if (BACKUP_SHEET_KEYS.indexOf(sectionKeys[i]) === -1) {
      _pushError(
        errors,
        "Section '" +
          sectionName +
          "' contains unknown field '" +
          sectionKeys[i] +
          "'.",
      );
      return null;
    }
  }

  if (!Array.isArray(section.headers)) {
    _pushError(
      errors,
      "Section '" + sectionName + "' headers must be an array.",
    );
    return null;
  }

  if (!Array.isArray(section.rows)) {
    _pushError(errors, "Section '" + sectionName + "' rows must be an array.");
    return null;
  }

  const headerMismatch = _describeHeaderMismatch(
    sectionName,
    section.headers,
    expectedHeaders,
  );
  if (headerMismatch) {
    _pushError(errors, headerMismatch);
    return null;
  }

  const decodedRows = [];
  for (let r = 0; r < section.rows.length; r++) {
    const row = section.rows[r];
    if (!Array.isArray(row)) {
      _pushError(
        errors,
        sectionName + " row " + (r + 1) + " must be an array.",
      );
      continue;
    }
    if (row.length !== expectedHeaders.length) {
      _pushError(
        errors,
        sectionName +
          " row " +
          (r + 1) +
          " has width " +
          row.length +
          " (expected " +
          expectedHeaders.length +
          ").",
      );
      continue;
    }
    const decodedRow = new Array(expectedHeaders.length);
    for (let c = 0; c < row.length; c++) {
      const decoded = _decodeBackupCell(row[c]);
      if (!decoded.valid) {
        _pushError(
          errors,
          sectionName +
            " row " +
            (r + 1) +
            " column '" +
            expectedHeaders[c] +
            "': " +
            decoded.reason +
            ".",
        );
      } else {
        decodedRow[c] = decoded.value;
      }
    }
    decodedRows.push(decodedRow);
  }

  return decodedRows;
}

function _describeHeaderMismatch(sectionName, actual, expected) {
  if (actual.length === expected.length) {
    let allEqual = true;
    for (let i = 0; i < expected.length; i++) {
      if (actual[i] !== expected[i]) {
        allEqual = false;
        break;
      }
    }
    if (allEqual) return null;
  }

  const missing = expected.filter((h) => actual.indexOf(h) === -1);
  const extra = actual.filter((h) => expected.indexOf(h) === -1);
  if (missing.length > 0 || extra.length > 0) {
    const parts = [];
    if (missing.length > 0) parts.push("missing [" + missing.join(", ") + "]");
    if (extra.length > 0) parts.push("unknown [" + extra.join(", ") + "]");
    return (
      "Section '" +
      sectionName +
      "' has invalid headers (" +
      parts.join("; ") +
      ")."
    );
  }

  return (
    "Section '" +
    sectionName +
    "' headers are in the wrong order. Expected [" +
    expected.join(", ") +
    "]."
  );
}

function _isBlankCellValue(value) {
  return value === "" || value === null || value === undefined;
}

function _isWhitespaceOnlyString(value) {
  return typeof value === "string" && value !== "" && value.trim() === "";
}

function _parseOpeningBalanceNumber(value) {
  if (_isBlankCellValue(value)) return { empty: true, number: 0 };
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? { empty: false, number: value }
      : { empty: false, number: NaN };
  }
  if (typeof value === "string") {
    const stripped = value.replace(/,/g, "").trim();
    if (stripped === "") return { empty: true, number: 0 };
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(stripped)) {
      return { empty: false, number: NaN };
    }
    const parsed = Number(stripped);
    return Number.isFinite(parsed)
      ? { empty: false, number: parsed }
      : { empty: false, number: NaN };
  }
  return { empty: false, number: NaN };
}

function _parseRowAmount(value) {
  if (_isBlankCellValue(value)) return { present: false, number: 0 };
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? { present: true, number: value }
      : { present: true, number: NaN };
  }
  if (typeof value === "string") {
    const stripped = value.replace(/,/g, "").trim();
    if (stripped === "") return { present: false, number: 0 };
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(stripped)) {
      return { present: true, number: NaN };
    }
    const parsed = Number(stripped);
    return Number.isFinite(parsed)
      ? { present: true, number: parsed }
      : { present: true, number: NaN };
  }
  return { present: true, number: NaN };
}

function _computeRowNet(row, incomeIndex, expenseIndex) {
  const income = _parseRowAmount(row[incomeIndex]);
  const expense = _parseRowAmount(row[expenseIndex]);
  if (income.present === expense.present) {
    return { valid: false, net: NaN };
  }
  const amount = income.present ? income.number : -expense.number;
  if (!Number.isFinite(amount)) {
    return { valid: false, net: NaN };
  }
  return { valid: true, net: amount };
}

function _collectBackupWarnings(rawData, decoded, passkeyStatus) {
  const warnings = [];
  let totalWarnings = 0;

  const addWarning = (message) => {
    totalWarnings += 1;
    if (warnings.length < BACKUP_MAX_WARNINGS) {
      warnings.push(message);
    }
  };

  // 1. Opening balance check
  const parsedBalance = _parseOpeningBalanceNumber(rawData.openingBalance);
  if (!parsedBalance.empty && !Number.isFinite(parsedBalance.number)) {
    addWarning(
      "Opening balance is not a valid number and will be read as 0 by the app.",
    );
  }

  // 2. Tags sheet integrity and lookup sets
  const tripSet = new Set();
  const categorySet = new Set();
  const typeListSet = new Set();

  const tripCol = CONFIG.TAGS_HEADERS.indexOf("Trip/Event");
  const tripTypeCol = CONFIG.TAGS_HEADERS.indexOf("Type");
  const statusCol = CONFIG.TAGS_HEADERS.indexOf("Status");
  const categoryCol = CONFIG.TAGS_HEADERS.indexOf("Category");
  const typeListCol = CONFIG.TAGS_HEADERS.indexOf("Type List");

  for (let i = 0; i < decoded.tags.length; i++) {
    const row = decoded.tags[i];
    const trip = row[tripCol];
    const category = row[categoryCol];
    const typeList = row[typeListCol];

    if (_isWhitespaceOnlyString(trip)) {
      addWarning(
        "Tags row " + (i + 1) + " has a blank whitespace-only Trip/Event name.",
      );
    } else if (!_isBlankCellValue(trip)) {
      tripSet.add(String(trip));
    }

    if (_isWhitespaceOnlyString(category)) {
      addWarning(
        "Tags row " + (i + 1) + " has a blank whitespace-only Category name.",
      );
    } else if (!_isBlankCellValue(category)) {
      categorySet.add(String(category));
    }

    if (_isWhitespaceOnlyString(typeList)) {
      addWarning(
        "Tags row " + (i + 1) + " has a blank whitespace-only Type List entry.",
      );
    } else if (!_isBlankCellValue(typeList)) {
      typeListSet.add(String(typeList));
    }
  }

  for (let i = 0; i < decoded.tags.length; i++) {
    const row = decoded.tags[i];
    const trip = row[tripCol];
    const tripType = row[tripTypeCol];
    const status = row[statusCol];

    const hasTrip = !_isBlankCellValue(trip) && !_isWhitespaceOnlyString(trip);
    if (!hasTrip) {
      if (!_isBlankCellValue(tripType) || !_isBlankCellValue(status)) {
        addWarning(
          "Tags row " +
            (i + 1) +
            " has a Trip Type or Status without a Trip/Event tag.",
        );
      }
      continue;
    }

    if (!_isBlankCellValue(tripType)) {
      if (_isWhitespaceOnlyString(tripType)) {
        addWarning(
          "Tags row " +
            (i + 1) +
            " has a blank whitespace-only Type for Trip/Event '" +
            String(trip) +
            "'.",
        );
      } else if (!typeListSet.has(String(tripType))) {
        addWarning(
          "Tags row " +
            (i + 1) +
            " references missing Type '" +
            String(tripType) +
            "' for Trip/Event '" +
            String(trip) +
            "'.",
        );
      }
    }

    if (!_isBlankCellValue(status)) {
      if (CONFIG.TRIP_STATUSES.indexOf(String(status)) === -1) {
        addWarning(
          "Tags row " +
            (i + 1) +
            " has unknown Trip/Event status '" +
            String(status) +
            "' for '" +
            String(trip) +
            "'.",
        );
      }
    }
  }

  // 3. Finances tag references and split group references
  const finTripCol = CONFIG.HEADERS.indexOf("Trip/Event");
  const finCatCol = CONFIG.HEADERS.indexOf("Category");
  const finSplitIdCol = CONFIG.HEADERS.indexOf("Split Group ID");
  const financeSplitGroups = new Set();

  for (let i = 0; i < decoded.finances.length; i++) {
    const row = decoded.finances[i];
    const trip = row[finTripCol];
    const category = row[finCatCol];
    const splitId = row[finSplitIdCol];

    if (_isWhitespaceOnlyString(trip)) {
      addWarning(
        "Finances row " +
          (i + 1) +
          " has a blank whitespace-only Trip/Event tag.",
      );
    } else if (!_isBlankCellValue(trip) && !tripSet.has(String(trip))) {
      addWarning(
        "Finances row " +
          (i + 1) +
          " references missing Trip/Event tag '" +
          String(trip) +
          "'.",
      );
    }

    if (_isWhitespaceOnlyString(category)) {
      addWarning(
        "Finances row " +
          (i + 1) +
          " has a blank whitespace-only Category tag.",
      );
    } else if (
      !_isBlankCellValue(category) &&
      !categorySet.has(String(category))
    ) {
      addWarning(
        "Finances row " +
          (i + 1) +
          " references missing Category tag '" +
          String(category) +
          "'.",
      );
    }

    if (_isWhitespaceOnlyString(splitId)) {
      addWarning(
        "Finances row " +
          (i + 1) +
          " has a blank whitespace-only Split Group ID.",
      );
    } else if (!_isBlankCellValue(splitId)) {
      financeSplitGroups.add(String(splitId));
    }
  }

  // 4. Split Transactions tag references, group completeness & reconciliation
  const splitTripCol = CONFIG.SPLIT_HEADERS.indexOf("Trip/Event");
  const splitCatCol = CONFIG.SPLIT_HEADERS.indexOf("Category");
  const splitIdCol = CONFIG.SPLIT_HEADERS.indexOf("Split Group ID");
  const splitIncomeCol = CONFIG.SPLIT_HEADERS.indexOf("Income");
  const splitExpenseCol = CONFIG.SPLIT_HEADERS.indexOf("Expense");
  const splitTypeCol = CONFIG.SPLIT_HEADERS.indexOf("Split Type");

  const splitGroups = new Map();

  for (let i = 0; i < decoded.splitTransactions.length; i++) {
    const row = decoded.splitTransactions[i];
    const trip = row[splitTripCol];
    const category = row[splitCatCol];
    const groupIdRaw = row[splitIdCol];
    const splitType = row[splitTypeCol];

    if (_isWhitespaceOnlyString(trip)) {
      addWarning(
        "Split Transactions row " +
          (i + 1) +
          " has a blank whitespace-only Trip/Event tag.",
      );
    } else if (!_isBlankCellValue(trip) && !tripSet.has(String(trip))) {
      addWarning(
        "Split Transactions row " +
          (i + 1) +
          " references missing Trip/Event tag '" +
          String(trip) +
          "'.",
      );
    }

    if (_isWhitespaceOnlyString(category)) {
      addWarning(
        "Split Transactions row " +
          (i + 1) +
          " has a blank whitespace-only Category tag.",
      );
    } else if (
      !_isBlankCellValue(category) &&
      !categorySet.has(String(category))
    ) {
      addWarning(
        "Split Transactions row " +
          (i + 1) +
          " references missing Category tag '" +
          String(category) +
          "'.",
      );
    }

    if (_isBlankCellValue(groupIdRaw) || _isWhitespaceOnlyString(groupIdRaw)) {
      addWarning(
        "Split Transactions row " + (i + 1) + " is missing a Split Group ID.",
      );
      continue;
    }

    const groupId = String(groupIdRaw);
    let group = splitGroups.get(groupId);
    if (!group) {
      group = { sources: [], children: [], unknownTypes: [] };
      splitGroups.set(groupId, group);
    }

    if (splitType === CONFIG.SPLIT_TYPES.SOURCE) {
      group.sources.push(row);
    } else if (splitType === CONFIG.SPLIT_TYPES.CHILD) {
      group.children.push(row);
    } else {
      group.unknownTypes.push({ rowNumber: i + 1, splitType: splitType });
      addWarning(
        "Split Transactions row " +
          (i + 1) +
          " has unexpected Split Type '" +
          String(splitType) +
          "'.",
      );
    }
  }

  splitGroups.forEach((group, groupId) => {
    if (group.sources.length === 0) {
      addWarning("Split group '" + groupId + "' has no SOURCE row.");
    } else if (group.sources.length > 1) {
      addWarning(
        "Split group '" +
          groupId +
          "' has multiple (" +
          group.sources.length +
          ") SOURCE rows.",
      );
    }

    if (group.children.length === 0) {
      addWarning("Split group '" + groupId + "' has no CHILD rows.");
    }

    if (!financeSplitGroups.has(groupId)) {
      addWarning(
        "Split group '" + groupId + "' has no matching row in Finances.",
      );
    }

    if (group.sources.length === 1 && group.children.length > 0) {
      const sourceNet = _computeRowNet(
        group.sources[0],
        splitIncomeCol,
        splitExpenseCol,
      );
      let childrenSum = 0;
      let childrenValid = true;
      for (let c = 0; c < group.children.length; c++) {
        const childNet = _computeRowNet(
          group.children[c],
          splitIncomeCol,
          splitExpenseCol,
        );
        if (!childNet.valid) {
          childrenValid = false;
          break;
        }
        childrenSum += childNet.net;
      }

      if (!sourceNet.valid || !childrenValid) {
        addWarning(
          "Split group '" +
            groupId +
            "' has missing or invalid Income/Expense amounts.",
        );
      } else if (Math.abs(sourceNet.net - childrenSum) > 0.01) {
        addWarning(
          "Split group '" +
            groupId +
            "' child amounts (" +
            childrenSum.toFixed(2) +
            ") do not reconcile with SOURCE amount (" +
            sourceNet.net.toFixed(2) +
            ").",
        );
      }
    }
  });

  financeSplitGroups.forEach((groupId) => {
    if (!splitGroups.has(groupId)) {
      addWarning(
        "Finances references Split Group ID '" +
          groupId +
          "' which has no rows in Split Transactions.",
      );
    }
  });

  // 5. Destination passkey check
  if (!passkeyStatus || !passkeyStatus.any) {
    addWarning(
      "Destination spreadsheet has no passkeys configured. Backups exclude passkeys, so configure passkeys in the Config sheet.",
    );
  }

  if (totalWarnings > warnings.length) {
    warnings.push(
      "And " + (totalWarnings - warnings.length) + " more warning(s).",
    );
  }

  return warnings;
}
