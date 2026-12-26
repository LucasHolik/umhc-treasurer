// tests/backend/backup-restore.test.js
//
// Pins applyBackupRestore / Service_Backup.restoreBackup, Service_Sheet's
// low-level restore writers and read-back verification, and the fail-closed
// restore guard in Code.gs and Service_AI.gs (D-027, D-028, D-029, D-030).

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { createBackend } from "./harness.js";

const NOW = Date.UTC(2026, 11, 26, 10, 0, 0, 0);
const FORMAT = "umhc-treasurer-backup";
const MARKER_KEY = "BACKUP_RESTORE_IN_PROGRESS";
const RESTORE_BLOCKED_MSG =
  "Database restore in progress. Please try again after the spreadsheet owner finishes.";

const FINANCE_HEADERS = [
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

const TAG_HEADERS = ["Trip/Event", "Type", "Status", "Category", "Type List"];

const SPLIT_HEADERS = [...FINANCE_HEADERS, "Split Type", "Split Date"];

function canonicalise(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonicalise);
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] !== undefined) {
      Object.defineProperty(out, key, {
        value: canonicalise(value[key]),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  return out;
}

function sha256Hex(value) {
  return createHash("sha256")
    .update(JSON.stringify(canonicalise(value)), "utf8")
    .digest("hex");
}

function buildBackupJson(dataOverrides = {}, envelopeOverrides = {}) {
  const data = {
    finances: { headers: FINANCE_HEADERS.slice(), rows: [] },
    tags: { headers: TAG_HEADERS.slice(), rows: [] },
    splitTransactions: { headers: SPLIT_HEADERS.slice(), rows: [] },
    openingBalance: 0,
    ...dataOverrides,
  };
  const body = {
    format: FORMAT,
    version: 1,
    exportedAt: "2026-12-25T19:11:49.000Z",
    data,
    ...envelopeOverrides,
  };
  const checksum = sha256Hex(body);
  return JSON.stringify({ ...body, checksum });
}

function createTestBackend(t, options = {}) {
  const backend = createBackend({ now: NOW, ...options });
  t.after(() => backend.close());
  return backend;
}

function snapshotState(backend) {
  const sheets = {};
  for (const name of backend.sheets.names()) {
    sheets[name] = backend.sheets.get(name);
  }
  return {
    names: backend.sheets.names(),
    sheets,
    properties: backend.properties.getProperties(),
  };
}

function configureAi(backend) {
  backend.properties.setProperty("AI_PROVIDER", "deepseek");
  backend.properties.setProperty("AI_MODEL", "deepseek-chat");
  backend.properties.setProperty("AI_API_KEY", "sk-test-secret-ai-key-999");
}

function assertAllProtectedActionsBlocked(
  backend,
  adminSession,
  viewerSession,
) {
  const blocked = { success: false, message: RESTORE_BLOCKED_MSG };

  // Reads (admin and viewer)
  assert.deepEqual(
    backend.request("getData", {}, { session: adminSession }),
    blocked,
  );
  assert.deepEqual(
    backend.request("getAppData", {}, { session: viewerSession }),
    blocked,
  );
  assert.deepEqual(
    backend.request("getOpeningBalance", {}, { session: viewerSession }),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "getSplitGroup",
      { groupId: "grp-1" },
      { session: viewerSession },
    ),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "getSplitHistory",
      { page: 1, pageSize: 10 },
      { session: viewerSession },
    ),
    blocked,
  );

  // Writes (admin)
  assert.deepEqual(
    backend.request("saveData", { data: [] }, { session: adminSession }),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "addTag",
      { type: "Category", value: "NewCat" },
      { session: adminSession },
    ),
    blocked,
  );
  assert.deepEqual(
    backend.request("updateExpenses", { data: [] }, { session: adminSession }),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "deleteTag",
      { type: "Category", value: "Food" },
      { session: adminSession },
    ),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "renameTag",
      { type: "Category", oldValue: "Food", newValue: "Meals" },
      { session: adminSession },
    ),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "processTagOperations",
      { operations: [] },
      { session: adminSession },
    ),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "saveOpeningBalance",
      { balance: 123 },
      { session: adminSession },
    ),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "splitTransaction",
      { data: { original: { row: 2 }, splits: [] } },
      { session: adminSession },
    ),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "revertSplit",
      { groupId: "grp-1" },
      { session: adminSession },
    ),
    blocked,
  );
  assert.deepEqual(
    backend.request(
      "editSplit",
      { groupId: "grp-1", data: { splits: [] } },
      { session: adminSession },
    ),
    blocked,
  );

  // AI tag suggestions (must not call provider)
  const callsBefore = backend.urlFetch.calls.length;
  assert.deepEqual(
    backend.request(
      "suggestTags",
      {
        rows: [
          {
            row: 2,
            description: "TESCO",
            amount: -10,
            missing: ["Category"],
          },
        ],
      },
      { session: adminSession },
    ),
    blocked,
  );
  assert.equal(backend.urlFetch.calls.length, callsBefore);

  // Login (admin and viewer)
  assert.deepEqual(backend.request("login", {}, { role: "admin" }), blocked);
  assert.deepEqual(backend.request("login", {}, { role: "viewer" }), blocked);

  // Backup export is also refused while restore is marked
  const exportRes = backend.run("downloadBackup");
  assert.equal(exportRes.success, false);
  assert.match(exportRes.message, /restore is in progress/i);

  // Ping stays available for both roles
  assert.deepEqual(backend.request("ping", {}, { session: adminSession }), {
    success: true,
    role: "admin",
  });
  assert.deepEqual(backend.request("ping", {}, { session: viewerSession }), {
    success: true,
    role: "viewer",
  });

  // Logout stays available
  assert.deepEqual(backend.request("logout", {}, { session: viewerSession }), {
    success: true,
  });
}

test("applyBackupRestore is not exposed through the public JSONP API", (t) => {
  const backend = createTestBackend(t);

  assert.deepEqual(backend.request("applyBackupRestore", {}), {
    success: false,
    message: "Invalid action",
  });
  assert.deepEqual(backend.request("restoreBackup", {}), {
    success: false,
    message: "Invalid action",
  });
});

test("round trip exports, modifies the sheet, restores exact order/Dates/formats, and re-exports equal canonical data", (t) => {
  const uploadedAt1 = new Date("2026-11-01T08:15:30.250Z");
  const uploadedAt2 = new Date("2026-12-10T14:20:00.000Z");
  const splitAt = new Date("2026-12-11T09:00:00.500Z");

  // Unsorted Finances dates and unsorted Tags names prove restore uses
  // low-level writers rather than saveData/_sortSheetByDate or tag sorters.
  const sourceBackend = createTestBackend(t, {
    sheets: {
      Finances: [
        FINANCE_HEADERS.slice(),
        [
          "jan.xlsx",
          uploadedAt1,
          "2026-01-10",
          "Earlier row kept first",
          "Zebra Trip",
          "Food",
          "",
          45.5,
          "Uploaded",
          "grp-1",
        ],
        [
          "dec.xlsx",
          uploadedAt2,
          "2026-12-20",
          "Later row kept second",
          "Alpha Trip",
          "Gear",
          120,
          "",
          "Manual",
          "",
        ],
        [true, "", "2026-05-03", false, "", "", 0, "", "", ""],
      ],
      Tags: [
        TAG_HEADERS.slice(),
        ["Zebra Trip", "Alpine", "Active", "Food", "Alpine"],
        ["Alpha Trip", "Social", "Completed", "Gear", "Social"],
      ],
      "Split Transactions": [
        SPLIT_HEADERS.slice(),
        [
          "jan.xlsx",
          uploadedAt1,
          "2026-01-10",
          "Earlier row kept first",
          "Zebra Trip",
          "Food",
          "",
          45.5,
          "Uploaded",
          "grp-1",
          "SOURCE",
          splitAt,
        ],
        [
          "jan.xlsx",
          uploadedAt1,
          "2026-01-10",
          "Part A",
          "Zebra Trip",
          "Food",
          "",
          30,
          "Uploaded",
          "grp-1",
          "CHILD",
          splitAt,
        ],
        [
          "jan.xlsx",
          uploadedAt1,
          "2026-01-10",
          "Part B",
          "Zebra Trip",
          "Food",
          "",
          15.5,
          "Uploaded",
          "grp-1",
          "CHILD",
          splitAt,
        ],
      ],
    },
  });
  sourceBackend.sheets.setCell("Config", "C2", "1,250.50");

  const exported = sourceBackend.run("downloadBackup");
  assert.equal(exported.success, true);

  // Heavily mutate the sheet before restoring: add surplus rows, surplus
  // columns, PENDING split rows, stale data, and a different opening balance.
  sourceBackend.sheets.set("Finances", [
    [...FINANCE_HEADERS, "Extra1", "Extra2"],
    [
      "stale.xlsx",
      new Date("2026-12-24T00:00:00.000Z"),
      "2026-12-24",
      "Stale row",
      "",
      "",
      "",
      999,
      "Manual",
      "",
      "surplus-col-1",
      "surplus-col-2",
    ],
    ["stale2", "", "2026-12-23", "Extra row 1", "", "", 1, "", "", "", "", ""],
    ["stale3", "", "2026-12-22", "Extra row 2", "", "", 2, "", "", "", "", ""],
    ["stale4", "", "2026-12-21", "Extra row 3", "", "", 3, "", "", "", "", ""],
  ]);
  sourceBackend.sheets.set("Tags", [
    [...TAG_HEADERS, "ExtraTagCol"],
    ["Stale Trip", "", "", "Stale Cat", "", "extra"],
    ["Stale Trip 2", "", "", "", "", ""],
    ["Stale Trip 3", "", "", "", "", ""],
  ]);
  sourceBackend.sheets.set("Split Transactions", [
    [...SPLIT_HEADERS, "ExtraSplitCol"],
    [
      "pending.xlsx",
      uploadedAt2,
      "2026-12-22",
      "Stale pending row",
      "",
      "",
      "",
      50,
      "Uploaded",
      "grp-pending",
      "PENDING",
      splitAt,
      "extra",
    ],
  ]);
  sourceBackend.sheets.setCell("Config", "C2", 99999);
  sourceBackend.sheets.set("Private Notes", [
    ["Owner Note"],
    ["Keep this untouched"],
  ]);

  const acquisitionsBefore = sourceBackend.helpers.getScriptLockAcquisitions();
  const restored = sourceBackend.run(
    "applyBackupRestore",
    exported.json,
    "RESTORE",
  );

  assert.equal(restored.success, true);
  assert.deepEqual(restored.restored, {
    finances: 3,
    tags: 2,
    splitTransactions: 3,
  });
  assert.deepEqual(restored.warnings, []);
  assert.equal(
    sourceBackend.helpers.getScriptLockAcquisitions(),
    acquisitionsBefore + 1,
    "restore uses a single script lock acquisition",
  );
  assert.equal(sourceBackend.helpers.isScriptLockHeld(), false);
  assert.equal(sourceBackend.helpers.getScriptLockDepth(), 0);
  assert.deepEqual(sourceBackend.run("getBackupStatus"), {
    restoreInProgress: false,
  });
  assert.equal(sourceBackend.properties.getProperty(MARKER_KEY), null);

  // Surplus rows, surplus columns, and PENDING rows are gone.
  const finRows = sourceBackend.sheets.get("Finances");
  assert.equal(finRows.length, 4);
  assert.equal(finRows[0].length, FINANCE_HEADERS.length);
  assert.equal(finRows[1][2], "2026-01-10");
  assert.equal(finRows[2][2], "2026-12-20");
  assert.ok(finRows[1][1] instanceof Date);
  assert.equal(finRows[1][1].toISOString(), uploadedAt1.toISOString());
  assert.equal(sourceBackend.sheets.numberFormat("Finances", "C2"), "@");
  assert.equal(
    sourceBackend.sheets.numberFormat("Split Transactions", "C2"),
    "@",
  );

  const tagRows = sourceBackend.sheets.get("Tags");
  assert.equal(tagRows.length, 3);
  assert.equal(tagRows[0].length, TAG_HEADERS.length);
  assert.equal(tagRows[1][0], "Zebra Trip");
  assert.equal(tagRows[2][0], "Alpha Trip");

  const splitRows = sourceBackend.sheets.get("Split Transactions");
  assert.equal(splitRows.length, 4);
  assert.equal(splitRows[0].length, SPLIT_HEADERS.length);
  assert.ok(
    splitRows.every((row) => row[10] !== "PENDING"),
    "pre-existing PENDING rows are removed",
  );

  // Unrelated tabs and passkeys are preserved.
  assert.deepEqual(sourceBackend.sheets.get("Private Notes"), [
    ["Owner Note"],
    ["Keep this untouched"],
  ]);
  assert.equal(sourceBackend.sheets.cell("Config", "A2"), "admin-pass");
  assert.equal(sourceBackend.sheets.cell("Config", "B2"), "viewer-pass");
  assert.equal(sourceBackend.sheets.cell("Config", "C2"), "1,250.50");

  // Re-export produces equal canonical data.
  const reExported = sourceBackend.run("downloadBackup");
  assert.equal(reExported.success, true);
  assert.deepEqual(
    JSON.parse(reExported.json).data,
    JSON.parse(exported.json).data,
  );
});

test("restores valid v1 equivalents (null blanks and ISO UTC timestamps without milliseconds)", (t) => {
  const backend = createTestBackend(t);
  const backupJson = buildBackupJson({
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: [
        [
          "doc.xlsx",
          { type: "date", value: "2026-12-01T10:00:00Z" },
          "2026-12-01",
          "Null blanks",
          null,
          null,
          null,
          25,
          "Uploaded",
          null,
        ],
      ],
    },
    splitTransactions: {
      headers: SPLIT_HEADERS.slice(),
      rows: [
        [
          "doc.xlsx",
          { type: "date", value: "2026-12-01T10:00:00.5Z" },
          "2026-12-01",
          "Half-second timestamp",
          null,
          null,
          null,
          25,
          "Uploaded",
          "grp-eq",
          "SOURCE",
          { type: "date", value: "2026-12-02T00:00:00Z" },
        ],
      ],
    },
    openingBalance: null,
  });

  const result = backend.run("applyBackupRestore", backupJson, "RESTORE");

  assert.equal(result.success, true);
  assert.equal(backend.run("getBackupStatus").restoreInProgress, false);
  assert.equal(backend.sheets.cell("Finances", "E2"), "");
  assert.equal(
    backend.sheets.cell("Finances", "B2").toISOString(),
    "2026-12-01T10:00:00.000Z",
  );
  assert.equal(
    backend.sheets.cell("Split Transactions", "B2").toISOString(),
    "2026-12-01T10:00:00.500Z",
  );
  assert.equal(backend.sheets.cell("Config", "C2"), "");
});

test("restores into missing app tabs and an empty or missing Config tab", (t) => {
  const backupJson = buildBackupJson({
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: [
        [
          "fresh.xlsx",
          "",
          "2026-12-01",
          "First expense",
          "Winter Trip",
          "Food",
          "",
          18.5,
          "Manual",
          "",
        ],
      ],
    },
    tags: {
      headers: TAG_HEADERS.slice(),
      rows: [["Winter Trip", "Alpine", "Active", "Food", "Alpine"]],
    },
    openingBalance: 350,
  });

  // 1. All tabs missing (fresh spreadsheet)
  const freshBackend = createTestBackend(t, {
    sheets: { Finances: null, Config: null },
  });
  const freshRes = freshBackend.run(
    "applyBackupRestore",
    backupJson,
    "RESTORE",
  );

  assert.equal(freshRes.success, true);
  assert.deepEqual(freshRes.restored, {
    finances: 1,
    tags: 1,
    splitTransactions: 0,
  });
  assert.ok(
    freshRes.warnings.some((w) => /no passkeys/i.test(w)),
    "warns when destination spreadsheet has no passkeys",
  );
  assert.equal(freshBackend.run("getBackupStatus").restoreInProgress, false);
  assert.deepEqual(freshBackend.sheets.get("Config"), [
    ["Passkey", "View Only Passkey", "Initial Balance"],
    ["", "", 350],
  ]);
  assert.deepEqual(freshBackend.sheets.get("Split Transactions"), [
    SPLIT_HEADERS,
  ]);

  // 2. Empty Config tab (0 rows)
  const emptyConfigBackend = createTestBackend(t, {
    sheets: { Finances: [], Config: [] },
  });
  const emptyRes = emptyConfigBackend.run(
    "applyBackupRestore",
    backupJson,
    "RESTORE",
  );
  assert.equal(emptyRes.success, true);
  assert.deepEqual(emptyConfigBackend.sheets.get("Config"), [
    ["Passkey", "View Only Passkey", "Initial Balance"],
    ["", "", 350],
  ]);
});

test("restoring an empty backup removes all stale rows from app tabs while keeping passkeys and unrelated tabs", (t) => {
  const adminSecret = "admin-keep-123";
  const viewerSecret = "viewer-keep-456";
  const backend = createTestBackend(t, {
    secrets: { admin: adminSecret, viewer: viewerSecret },
    sheets: {
      Finances: [
        FINANCE_HEADERS.slice(),
        ["old.xlsx", "", "2026-01-01", "Old row", "", "", "", 10, "", ""],
      ],
      Tags: [TAG_HEADERS.slice(), ["Old Trip", "", "Active", "Old Cat", ""]],
      "Split Transactions": [
        SPLIT_HEADERS.slice(),
        [
          "old.xlsx",
          "",
          "2026-01-01",
          "Old split",
          "",
          "",
          "",
          10,
          "",
          "g1",
          "SOURCE",
          "",
        ],
      ],
      "Club Notes": [["Heading"], ["Keep me"]],
    },
  });
  backend.sheets.setCell("Config", "C2", 500);

  const emptyBackup = buildBackupJson({ openingBalance: 0 });
  const res = backend.run("applyBackupRestore", emptyBackup, "RESTORE");

  assert.equal(res.success, true);
  assert.deepEqual(res.restored, {
    finances: 0,
    tags: 0,
    splitTransactions: 0,
  });
  assert.deepEqual(backend.sheets.get("Finances"), [FINANCE_HEADERS]);
  assert.deepEqual(backend.sheets.get("Tags"), [TAG_HEADERS]);
  assert.deepEqual(backend.sheets.get("Split Transactions"), [SPLIT_HEADERS]);
  assert.equal(backend.sheets.cell("Config", "A2"), adminSecret);
  assert.equal(backend.sheets.cell("Config", "B2"), viewerSecret);
  assert.equal(backend.sheets.cell("Config", "C2"), 0);
  assert.deepEqual(backend.sheets.get("Club Notes"), [
    ["Heading"],
    ["Keep me"],
  ]);

  // Both passkeys still log in cleanly after restore.
  assert.equal(backend.login("admin").role, "admin");
  assert.equal(backend.login("viewer").role, "viewer");
});

test("migrates a legacy Config layout without losing admin passkey or turning old balance into a viewer passkey", (t) => {
  const adminSecret = "legacy-admin-pass";
  const backend = createTestBackend(t, {
    secrets: { admin: adminSecret },
    sheets: {
      Config: [
        ["Passkey", "Initial Balance", ""],
        [adminSecret, "1,200.00", ""],
      ],
    },
  });

  const backupJson = buildBackupJson({ openingBalance: 750.25 });

  // E-110: preview on un-migrated legacy Config must not mistake B2 for viewer passkey
  // (admin passkey is present, so hasPasskeys is true via admin only).
  const preview = backend.run("previewBackupRestore", backupJson);
  assert.equal(preview.success, true);
  assert.equal(preview.preview.hasPasskeys, true);

  // Legacy sheet with NO admin passkey and string balance in B2 reports hasPasskeys: false.
  const noAdminLegacy = createTestBackend(t, {
    sheets: {
      Config: [
        ["Passkey", "Initial Balance", ""],
        ["", "1,200.00", ""],
      ],
    },
  });
  const noAdminPreview = noAdminLegacy.run("previewBackupRestore", backupJson);
  assert.equal(noAdminPreview.success, true);
  assert.equal(noAdminPreview.preview.hasPasskeys, false);

  const res = backend.run("applyBackupRestore", backupJson, "RESTORE");
  assert.equal(res.success, true);

  assert.deepEqual(backend.sheets.get("Config"), [
    ["Passkey", "View Only Passkey", "Initial Balance"],
    [adminSecret, "", 750.25],
  ]);

  // Admin still logs in; the old legacy balance string in B2 cannot log in as viewer.
  assert.equal(backend.login("admin").role, "admin");
  assert.deepEqual(
    backend.request("login", {}, { role: "viewer", secret: "1,200.00" }),
    { success: false, message: "Unauthorized" },
  );
  assert.deepEqual(backend.request("getOpeningBalance"), {
    success: true,
    balance: 750.25,
  });
});

test("formula-leading strings and literal leading-apostrophe strings stay literal text and round-trip cleanly", (t) => {
  const formulaAndQuoted = [
    "=SUM(A1:A2)",
    "+1+1",
    "-Misc",
    "@cmd",
    "\tTabbed",
    "\rCarriage",
    "\nNewline",
    "'90s Party",
    "'=already-quoted",
    "'",
  ];

  const financeRows = formulaAndQuoted.map((text, idx) => [
    text,
    "",
    "2026-12-0" + ((idx % 9) + 1),
    text,
    "",
    "",
    "",
    idx + 1,
    "Manual",
    "",
  ]);

  const backupJson = buildBackupJson({
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: financeRows,
    },
    tags: {
      headers: TAG_HEADERS.slice(),
      rows: [
        ["=FormulaTrip", "", "Active", "-DashCat", ""],
        ["'QuotedTrip", "", "Active", "'QuotedCat", ""],
      ],
    },
    splitTransactions: {
      headers: SPLIT_HEADERS.slice(),
      rows: [
        [
          "doc",
          "",
          "2026-12-01",
          '=HYPERLINK("http://evil")',
          "",
          "",
          "",
          10,
          "Uploaded",
          "grp-f",
          "SOURCE",
          "",
        ],
        [
          "doc",
          "",
          "2026-12-01",
          "'LiteralQuote",
          "",
          "",
          "",
          10,
          "Uploaded",
          "grp-f",
          "CHILD",
          "",
        ],
      ],
    },
    openingBalance: "=1+1",
  });

  const backend = createTestBackend(t);
  const res = backend.run("applyBackupRestore", backupJson, "RESTORE");

  assert.equal(res.success, true);
  assert.equal(backend.run("getBackupStatus").restoreInProgress, false);

  // Every formula-leading and leading-apostrophe string was escaped on write
  // and stored as literal text (never a formula).
  for (let i = 0; i < formulaAndQuoted.length; i++) {
    const rowNum = i + 2;
    const expected = formulaAndQuoted[i];
    assert.equal(backend.sheets.cell("Finances", `D${rowNum}`), expected);
    assert.equal(
      backend.sheets.formula("Finances", `D${rowNum}`),
      "",
      `Finances!D${rowNum} must not be stored as a formula`,
    );
    assert.equal(
      backend.sheets.rawInput("Finances", `D${rowNum}`),
      "'" + expected,
      `Finances!D${rowNum} must be written with a protective leading apostrophe`,
    );
  }

  assert.equal(backend.sheets.cell("Tags", "A2"), "=FormulaTrip");
  assert.equal(backend.sheets.formula("Tags", "A2"), "");
  assert.equal(backend.sheets.rawInput("Tags", "A2"), "'=FormulaTrip");
  assert.equal(backend.sheets.cell("Tags", "A3"), "'QuotedTrip");
  assert.equal(backend.sheets.rawInput("Tags", "A3"), "''QuotedTrip");

  assert.equal(
    backend.sheets.cell("Split Transactions", "D2"),
    '=HYPERLINK("http://evil")',
  );
  assert.equal(backend.sheets.formula("Split Transactions", "D2"), "");
  assert.equal(
    backend.sheets.cell("Split Transactions", "D3"),
    "'LiteralQuote",
  );
  assert.equal(
    backend.sheets.rawInput("Split Transactions", "D3"),
    "''LiteralQuote",
  );

  assert.equal(backend.sheets.cell("Config", "C2"), "=1+1");
  assert.equal(backend.sheets.formula("Config", "C2"), "");
  assert.equal(backend.sheets.rawInput("Config", "C2"), "'=1+1");

  // Re-exporting produces the exact same canonical data.
  const exported = backend.run("downloadBackup");
  assert.equal(exported.success, true);
  assert.deepEqual(JSON.parse(exported.json).data, JSON.parse(backupJson).data);
});

test("invalid file or wrong confirmation makes no sheet change, takes no lock, and sets no marker", (t) => {
  const backend = createTestBackend(t, {
    sheets: {
      Finances: [
        FINANCE_HEADERS.slice(),
        ["orig.xlsx", "", "2026-12-01", "Original", "", "", "", 10, "", ""],
      ],
    },
  });
  const validBackup = buildBackupJson({ openingBalance: 999 });
  const before = snapshotState(backend);
  const locksBefore = backend.helpers.getScriptLockAcquisitions();

  // Wrong confirmation phrases
  for (const badConfirm of [
    "",
    "restore",
    "RESTORE ",
    " RESTORE",
    "YES",
    null,
    undefined,
    123,
  ]) {
    const res = backend.run("applyBackupRestore", validBackup, badConfirm);
    assert.equal(res.success, false);
    assert.match(res.message, /RESTORE/);
  }

  // Invalid backup inputs with exact confirmation
  const tampered = JSON.parse(validBackup);
  tampered.data.openingBalance = 12345; // breaks checksum
  const pendingBackup = buildBackupJson({
    splitTransactions: {
      headers: SPLIT_HEADERS.slice(),
      rows: [
        [
          "doc",
          "",
          "2026-12-01",
          "Pending",
          "",
          "",
          "",
          5,
          "Uploaded",
          "g1",
          "PENDING",
          "",
        ],
      ],
    },
  });

  for (const badJson of [
    "",
    "{not valid json",
    JSON.stringify(tampered),
    buildBackupJson({}, { version: 2 }),
    pendingBackup,
  ]) {
    const res = backend.run("applyBackupRestore", badJson, "RESTORE");
    assert.equal(res.success, false);
    assert.ok(Array.isArray(res.errors) && res.errors.length > 0);
  }

  assert.equal(backend.helpers.getScriptLockAcquisitions(), locksBefore);
  assert.deepEqual(backend.run("getBackupStatus"), {
    restoreInProgress: false,
  });
  assert.deepEqual(snapshotState(backend), before);

  // If a marker is already set, invalid inputs or wrong confirmation leave it set.
  backend.properties.setProperty(MARKER_KEY, "2026-12-25T18:00:00.000Z");
  assert.equal(
    backend.run("applyBackupRestore", validBackup, "WRONG").success,
    false,
  );
  assert.equal(
    backend.run("applyBackupRestore", "{bad", "RESTORE").success,
    false,
  );
  assert.equal(backend.run("getBackupStatus").restoreInProgress, true);
});

test("a backup of a dirty database restores with warnings and clears the marker", (t) => {
  const dirtyBackup = buildBackupJson({
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: [
        [
          "dirty.xlsx",
          "",
          "2026-12-01",
          "Missing tags row",
          "Ghost Trip",
          "Ghost Category",
          "",
          50,
          "Uploaded",
          "grp-orphan-fin",
        ],
      ],
    },
    tags: {
      headers: TAG_HEADERS.slice(),
      rows: [["Real Trip", "Missing Type", "WeirdStatus", "Real Cat", ""]],
    },
    splitTransactions: {
      headers: SPLIT_HEADERS.slice(),
      rows: [
        [
          "dirty.xlsx",
          "",
          "2026-12-01",
          "Unreconciled source",
          "",
          "",
          "",
          100,
          "Uploaded",
          "grp-bad-sum",
          "SOURCE",
          "",
        ],
        [
          "dirty.xlsx",
          "",
          "2026-12-01",
          "Short child",
          "",
          "",
          "",
          60,
          "Uploaded",
          "grp-bad-sum",
          "CHILD",
          "",
        ],
      ],
    },
    openingBalance: "not-a-number",
  });

  const backend = createTestBackend(t);
  const res = backend.run("applyBackupRestore", dirtyBackup, "RESTORE");

  assert.equal(res.success, true);
  assert.deepEqual(res.restored, {
    finances: 1,
    tags: 1,
    splitTransactions: 2,
  });
  assert.ok(res.warnings.length >= 4, "surfaces dirty-data warnings");
  assert.equal(backend.run("getBackupStatus").restoreInProgress, false);

  // Unparseable opening balance is restored verbatim and read as 0 by the app (E-004).
  assert.equal(backend.sheets.cell("Config", "C2"), "not-a-number");
  assert.deepEqual(backend.request("getOpeningBalance"), {
    success: true,
    balance: 0,
  });
});

test("returns System is busy without setting marker or writing when another execution holds the script lock", (t) => {
  const backend = createTestBackend(t);
  const backupJson = buildBackupJson({ openingBalance: 888 });
  const before = snapshotState(backend);

  backend.helpers.holdScriptLock();
  try {
    const res = backend.run("applyBackupRestore", backupJson, "RESTORE");
    assert.deepEqual(res, {
      success: false,
      message: "System is busy. Please try again.",
    });
  } finally {
    backend.helpers.releaseScriptLock();
  }

  assert.equal(backend.run("getBackupStatus").restoreInProgress, false);
  assert.deepEqual(snapshotState(backend), before);
});

test("midway write failure fails closed, logs no row values or secrets, blocks public actions, and recovers on retry", (t) => {
  const adminSecret = "admin-secret-never-log";
  const viewerSecret = "viewer-secret-never-log";
  const rowSecretText = "Sensitive Donor Description 12345";

  const backend = createTestBackend(t, {
    secrets: { admin: adminSecret, viewer: viewerSecret },
    sheets: {
      Finances: [
        FINANCE_HEADERS.slice(),
        ["old.xlsx", "", "2026-01-01", "Old row", "", "", "", 10, "", ""],
      ],
      Tags: [TAG_HEADERS.slice(), ["Old Trip", "", "Active", "Food", ""]],
    },
  });
  configureAi(backend);
  const adminSession = backend.login("admin");
  const viewerSession = backend.login("viewer");

  const backupJson = buildBackupJson({
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: [
        [
          "new.xlsx",
          "",
          "2026-12-01",
          rowSecretText,
          "Recovered Trip",
          "Food",
          "",
          75,
          "Uploaded",
          "",
        ],
      ],
    },
    tags: {
      headers: TAG_HEADERS.slice(),
      rows: [["Recovered Trip", "", "Active", "Food", ""]],
    },
    openingBalance: 400,
  });

  // Fail midway: Finances is replaced, then Tags setValues throws.
  backend.helpers.failNextWrite("Tags", "setValues");
  const errorLog = t.mock.method(console, "error", () => {});

  const failed = backend.run("applyBackupRestore", backupJson, "RESTORE");

  assert.equal(failed.success, false);
  assert.equal(failed.restoreInProgress, true);
  assert.match(failed.message, /incomplete/i);
  assert.match(failed.message, /same backup file/i);
  assert.equal(backend.helpers.isScriptLockHeld(), false);
  assert.equal(backend.helpers.getScriptLockDepth(), 0);
  assert.deepEqual(backend.run("getBackupStatus"), {
    restoreInProgress: true,
  });

  // Neither the error log nor the return message leaks row values or secrets.
  const combinedOutput =
    JSON.stringify(failed) +
    " " +
    errorLog.mock.calls.map((c) => c.arguments.join(" ")).join(" ");
  for (const forbidden of [
    adminSecret,
    viewerSecret,
    rowSecretText,
    "sk-test-secret-ai-key-999",
    "Recovered Trip",
  ]) {
    assert.equal(
      combinedOutput.includes(forbidden),
      false,
      `failure output/logs must not leak "${forbidden}"`,
    );
  }
  errorLog.mock.restore();

  // Public API fails closed on all protected actions; ping and logout work;
  // preview still works; downloadBackup is refused.
  assertAllProtectedActionsBlocked(backend, adminSession, viewerSession);
  const previewWhileLocked = backend.run("previewBackupRestore", backupJson);
  assert.equal(previewWhileLocked.success, true);

  // Re-running the same restore recovers completely and clears the marker.
  const recovered = backend.run("applyBackupRestore", backupJson, "RESTORE");
  assert.equal(recovered.success, true);
  assert.deepEqual(recovered.restored, {
    finances: 1,
    tags: 1,
    splitTransactions: 0,
  });
  assert.deepEqual(backend.run("getBackupStatus"), {
    restoreInProgress: false,
  });

  // Normal operations work again after recovery.
  assert.equal(backend.login("admin").role, "admin");
  const appData = backend.request("getAppData");
  assert.equal(appData.success, true);
  assert.equal(appData.data.openingBalance, 400);
  assert.equal(appData.data.expenses.length, 1);
  assert.equal(appData.data.expenses[0].Description, rowSecretText);
  assert.equal(backend.run("downloadBackup").success, true);
});

test("failure after the last write but before verification leaves marker set and recovers on retry", (t) => {
  const backend = createTestBackend(t);
  configureAi(backend);
  const adminSession = backend.login("admin");
  const viewerSession = backend.login("viewer");

  const backupJson = buildBackupJson({
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: [
        [
          "doc.xlsx",
          "",
          "2026-12-05",
          "After-last-write",
          "",
          "",
          "",
          12,
          "",
          "",
        ],
      ],
    },
    openingBalance: 222.5,
  });

  // Config!C2 setValue is the final write before read-back verification.
  backend.helpers.failNextWrite("Config", "setValue", { when: "after" });
  const errorLog = t.mock.method(console, "error", () => {});

  const failed = backend.run("applyBackupRestore", backupJson, "RESTORE");
  errorLog.mock.restore();

  assert.equal(failed.success, false);
  assert.equal(failed.restoreInProgress, true);
  assert.match(failed.message, /incomplete/i);
  assert.equal(backend.run("getBackupStatus").restoreInProgress, true);
  // The cell write itself had applied, yet verification never ran so the
  // marker MUST stay set and block public traffic.
  assert.equal(backend.sheets.cell("Config", "C2"), 222.5);
  assertAllProtectedActionsBlocked(backend, adminSession, viewerSession);

  // Second restore with the same file verifies and clears the marker.
  const recovered = backend.run("applyBackupRestore", backupJson, "RESTORE");
  assert.equal(recovered.success, true);
  assert.equal(backend.run("getBackupStatus").restoreInProgress, false);
  assert.deepEqual(backend.request("getOpeningBalance"), {
    success: true,
    balance: 222.5,
  });
});

test("verification mismatch fails closed without clearing marker and does not log row values", (t) => {
  const backend = createTestBackend(t);
  const adminSession = backend.login("admin");

  // A trailing all-blank row is valid JSON schema but cannot be observed by
  // Sheets' getLastRow(), so read-back verification detects the mismatch.
  const mismatchBackup = buildBackupJson({
    tags: {
      headers: TAG_HEADERS.slice(),
      rows: [["", "", "", "", ""]],
    },
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: [
        ["doc", "", "2026-12-01", "Private Row Text", "", "", "", 5, "", ""],
      ],
    },
  });

  const errorLog = t.mock.method(console, "error", () => {});
  const failed = backend.run("applyBackupRestore", mismatchBackup, "RESTORE");

  assert.equal(failed.success, false);
  assert.equal(failed.restoreInProgress, true);
  assert.match(failed.message, /did not match/i);
  assert.equal(backend.run("getBackupStatus").restoreInProgress, true);

  const logged = errorLog.mock.calls
    .map((c) => c.arguments.join(" "))
    .join(" ");
  assert.equal(logged.includes("Private Row Text"), false);
  errorLog.mock.restore();

  assert.deepEqual(backend.request("getData", {}, { session: adminSession }), {
    success: false,
    message: RESTORE_BLOCKED_MSG,
  });

  // Restoring a clean backup clears the marker.
  const cleanBackup = buildBackupJson({ openingBalance: 10 });
  const recovered = backend.run("applyBackupRestore", cleanBackup, "RESTORE");
  assert.equal(recovered.success, true);
  assert.equal(backend.run("getBackupStatus").restoreInProgress, false);
});

test("pre-existing restore marker with partial corrupted data is accepted by restore and recovers cleanly", (t) => {
  const backend = createTestBackend(t, {
    sheets: {
      // Simulate a broken half-restored spreadsheet with mismatched headers.
      Finances: [
        ["Wrong", "Headers"],
        ["half", "written"],
      ],
      Tags: [["Corrupt"]],
    },
  });
  const adminSession = backend.login("admin");
  backend.properties.setProperty(MARKER_KEY, "2026-12-25T18:00:00.000Z");

  assert.equal(backend.run("getBackupStatus").restoreInProgress, true);
  assert.deepEqual(
    backend.request("getAppData", {}, { session: adminSession }),
    { success: false, message: RESTORE_BLOCKED_MSG },
  );

  // Blocked login must not run Config layout migration while marker is set.
  const legacyBlocked = createTestBackend(t, {
    secrets: { admin: "legacy-admin" },
    sheets: {
      Config: [
        ["Passkey", "Initial Balance", ""],
        ["legacy-admin", 500, ""],
      ],
    },
  });
  legacyBlocked.properties.setProperty(MARKER_KEY, "2026-12-25T18:00:00.000Z");
  assert.deepEqual(legacyBlocked.request("login", {}, { role: "admin" }), {
    success: false,
    message: RESTORE_BLOCKED_MSG,
  });
  assert.deepEqual(legacyBlocked.sheets.get("Config"), [
    ["Passkey", "Initial Balance"],
    ["legacy-admin", 500],
  ]);

  const backupJson = buildBackupJson({
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: [
        [
          "clean.xlsx",
          "",
          "2026-12-12",
          "Clean row",
          "Clean Trip",
          "Food",
          "",
          33,
          "Uploaded",
          "",
        ],
      ],
    },
    tags: {
      headers: TAG_HEADERS.slice(),
      rows: [["Clean Trip", "", "Active", "Food", ""]],
    },
    openingBalance: 150,
  });

  const recovered = backend.run("applyBackupRestore", backupJson, "RESTORE");
  assert.equal(recovered.success, true);
  assert.equal(backend.run("getBackupStatus").restoreInProgress, false);

  const appData = backend.request("getAppData", {}, { session: adminSession });
  assert.equal(appData.success, true);
  assert.equal(appData.data.expenses.length, 1);
  assert.equal(appData.data.openingBalance, 150);
});

test("requests waiting on the script lock behind a failed restore cannot pass an earlier marker check", (t) => {
  const backupJson = buildBackupJson({
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: [
        [
          "partial.xlsx",
          "",
          "2026-12-15",
          "Partial row that must never be served",
          "",
          "",
          "",
          99,
          "Uploaded",
          "",
        ],
      ],
    },
    tags: {
      headers: TAG_HEADERS.slice(),
      rows: [["Trip", "", "Active", "Food", ""]],
    },
    openingBalance: 500,
  });

  const cases = [
    {
      name: "getAppData",
      run: (backend, session) => backend.request("getAppData", {}, { session }),
      expectedMessage: RESTORE_BLOCKED_MSG,
    },
    {
      name: "getData",
      run: (backend, session) => backend.request("getData", {}, { session }),
      expectedMessage: RESTORE_BLOCKED_MSG,
    },
    {
      name: "getOpeningBalance",
      run: (backend, session) =>
        backend.request("getOpeningBalance", {}, { session }),
      expectedMessage: RESTORE_BLOCKED_MSG,
    },
    {
      name: "saveOpeningBalance",
      run: (backend, session) =>
        backend.request("saveOpeningBalance", { balance: 777 }, { session }),
      expectedMessage: RESTORE_BLOCKED_MSG,
    },
    {
      name: "login",
      run: (backend) => backend.request("login", {}, { role: "admin" }),
      expectedMessage: RESTORE_BLOCKED_MSG,
    },
    {
      name: "suggestTags",
      run: (backend, session) =>
        backend.request(
          "suggestTags",
          {
            rows: [
              {
                row: 2,
                description: "TESCO",
                amount: -5,
                missing: ["Category"],
              },
            ],
          },
          { session },
        ),
      expectedMessage: RESTORE_BLOCKED_MSG,
    },
    {
      name: "downloadBackup",
      run: (backend) => backend.run("downloadBackup"),
      expectedMessage: "Cannot export backup while a restore is in progress.",
    },
  ];

  for (const testCase of cases) {
    const backend = createTestBackend(t);
    configureAi(backend);
    const adminSession = backend.login("admin");

    // Marker is clear when the request begins. Right before the request
    // acquires the script lock, a concurrent restore runs, overwrites Finances,
    // fails on Tags, leaves the marker set, and releases the lock.
    assert.equal(backend.run("getBackupStatus").restoreInProgress, false);
    backend.helpers.beforeNextLockAcquire(() => {
      backend.helpers.failNextWrite("Tags", "setValues");
      const errorLog = t.mock.method(console, "error", () => {});
      const restoreRes = backend.run(
        "applyBackupRestore",
        backupJson,
        "RESTORE",
      );
      errorLog.mock.restore();
      assert.equal(restoreRes.success, false);
      assert.equal(backend.run("getBackupStatus").restoreInProgress, true);
    });

    const response = testCase.run(backend, adminSession);

    assert.equal(
      response.success,
      false,
      `${testCase.name} must fail when a queued failing restore leaves the marker set`,
    );
    assert.equal(response.message, testCase.expectedMessage);
    assert.equal(backend.urlFetch.calls.length, 0);
    assert.equal(
      backend.sheets.cell("Config", "C2"),
      0,
      `${testCase.name} must not modify Config after the failed restore`,
    );
  }
});
