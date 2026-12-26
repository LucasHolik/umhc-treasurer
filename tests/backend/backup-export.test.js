// tests/backend/backup-export.test.js
//
// Pins downloadBackup / Service_Backup.exportBackup and Service_Sheet's raw
// read-only snapshot: stored row order, Date and opening balance round-trips,
// PENDING split exclusion, missing/empty tabs, header mismatch refusal,
// non-finite/invalid cell rejection, secret/session/unrelated-tab exclusion,
// zero writes, 25 MiB UTF-8 byte limit, restore-marker refusal, single script
// lock coverage, and absence from the public JSONP API.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { createBackend } from "./harness.js";

const NOW = Date.UTC(2026, 11, 25, 19, 11, 49, 250); // 2026-12-25T19:11:49.250Z
const EXPECTED_EXPORTED_AT = "2026-12-25T19:11:49.250Z";
const EXPECTED_FILENAME = "umhc-treasurer-backup-2026-12-25T191149Z.json";
const FORMAT = "umhc-treasurer-backup";
const MARKER_KEY = "BACKUP_RESTORE_IN_PROGRESS";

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

function createTestBackend(t, options = {}) {
  const backend = createBackend({ now: NOW, ...options });
  t.after(() => backend.close());
  return backend;
}

test("downloadBackup is not exposed through the public JSONP API", (t) => {
  const backend = createTestBackend(t);

  assert.deepEqual(backend.request("downloadBackup", {}), {
    success: false,
    message: "Invalid action",
  });
  assert.deepEqual(backend.request("exportBackup", {}), {
    success: false,
    message: "Invalid action",
  });
});

test("exports raw row order, cell types, Dates, opening balance, and omits PENDING splits without sorting or modifying sheets", (t) => {
  const uploadedAt1 = new Date("2026-12-10T08:30:00.000Z");
  const uploadedAt2 = new Date("2026-12-20T14:45:12.500Z");
  const splitAt = new Date("2026-12-21T09:15:00.000Z");

  // Intentionally unsorted dates in Finances and unsorted names in Tags to
  // verify export preserves stored order rather than sorting or calling getData.
  const financesRows = [
    FINANCE_HEADERS.slice(),
    [
      "early.xlsx",
      uploadedAt1,
      "2026-12-01",
      "=literal formula text",
      "Zebra Trip",
      "Food",
      "",
      45.5,
      "Uploaded",
      "grp-1",
    ],
    [
      "later.xlsx",
      uploadedAt2,
      "2026-12-15",
      "Refund £12.00",
      "Alpha Trip",
      "Gear",
      12,
      "",
      "Manual",
      "",
    ],
    [true, "", "2026-12-05", false, "", "", 0, "", "", ""],
  ];

  const tagsRows = [
    TAG_HEADERS.slice(),
    ["Zebra Trip", "Alpine", "Active", "Food", "Alpine"],
    ["Alpha Trip", "Social", "Completed", "Gear", "Social"],
  ];

  const splitRows = [
    SPLIT_HEADERS.slice(),
    [
      "early.xlsx",
      uploadedAt1,
      "2026-12-01",
      "=literal formula text",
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
      "pending.xlsx",
      uploadedAt2,
      "2026-12-22",
      "Uncommitted pending source",
      "",
      "",
      "",
      99,
      "Uploaded",
      "grp-pending",
      "PENDING",
      splitAt,
    ],
    [
      "early.xlsx",
      uploadedAt1,
      "2026-12-01",
      "Hut fee",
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
      "pending.xlsx",
      uploadedAt2,
      "2026-12-22",
      "Uncommitted pending child",
      "",
      "",
      "",
      99,
      "Uploaded",
      "grp-pending",
      "PENDING",
      splitAt,
    ],
    [
      "early.xlsx",
      uploadedAt1,
      "2026-12-01",
      "Dinner",
      "Zebra Trip",
      "Food",
      "",
      15.5,
      "Uploaded",
      "grp-1",
      "CHILD",
      splitAt,
    ],
  ];

  const backend = createTestBackend(t, {
    sheets: {
      Finances: financesRows,
      Tags: tagsRows,
      "Split Transactions": splitRows,
    },
  });
  backend.sheets.setCell("Config", "C2", "1,250.50");

  const before = snapshotState(backend);
  const result = backend.run("downloadBackup");

  assert.equal(result.success, true);
  assert.equal(result.filename, EXPECTED_FILENAME);
  assert.equal(typeof result.json, "string");

  const parsed = JSON.parse(result.json);
  assert.equal(parsed.format, FORMAT);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.exportedAt, EXPECTED_EXPORTED_AT);

  const { checksum, ...withoutChecksum } = parsed;
  assert.equal(checksum, sha256Hex(withoutChecksum));

  assert.deepEqual(parsed.data, {
    finances: {
      headers: FINANCE_HEADERS,
      rows: [
        [
          "early.xlsx",
          { type: "date", value: uploadedAt1.toISOString() },
          "2026-12-01",
          "=literal formula text",
          "Zebra Trip",
          "Food",
          "",
          45.5,
          "Uploaded",
          "grp-1",
        ],
        [
          "later.xlsx",
          { type: "date", value: uploadedAt2.toISOString() },
          "2026-12-15",
          "Refund £12.00",
          "Alpha Trip",
          "Gear",
          12,
          "",
          "Manual",
          "",
        ],
        [true, "", "2026-12-05", false, "", "", 0, "", "", ""],
      ],
    },
    tags: {
      headers: TAG_HEADERS,
      rows: [
        ["Zebra Trip", "Alpine", "Active", "Food", "Alpine"],
        ["Alpha Trip", "Social", "Completed", "Gear", "Social"],
      ],
    },
    splitTransactions: {
      headers: SPLIT_HEADERS,
      rows: [
        [
          "early.xlsx",
          { type: "date", value: uploadedAt1.toISOString() },
          "2026-12-01",
          "=literal formula text",
          "Zebra Trip",
          "Food",
          "",
          45.5,
          "Uploaded",
          "grp-1",
          "SOURCE",
          { type: "date", value: splitAt.toISOString() },
        ],
        [
          "early.xlsx",
          { type: "date", value: uploadedAt1.toISOString() },
          "2026-12-01",
          "Hut fee",
          "Zebra Trip",
          "Food",
          "",
          30,
          "Uploaded",
          "grp-1",
          "CHILD",
          { type: "date", value: splitAt.toISOString() },
        ],
        [
          "early.xlsx",
          { type: "date", value: uploadedAt1.toISOString() },
          "2026-12-01",
          "Dinner",
          "Zebra Trip",
          "Food",
          "",
          15.5,
          "Uploaded",
          "grp-1",
          "CHILD",
          { type: "date", value: splitAt.toISOString() },
        ],
      ],
    },
    openingBalance: "1,250.50",
  });

  // Round-trips cleanly through previewBackupRestore with zero warnings.
  const preview = backend.run("previewBackupRestore", result.json);
  assert.deepEqual(preview, {
    success: true,
    preview: {
      format: FORMAT,
      version: 1,
      exportedAt: EXPECTED_EXPORTED_AT,
      counts: {
        finances: 3,
        tags: 2,
        splitTransactions: 3,
      },
      hasPasskeys: true,
    },
    warnings: [],
  });

  // Sheets and properties were neither sorted nor modified.
  assert.deepEqual(snapshotState(backend), before);
});

test("reads legacy B1/B2 opening balance without mutating the Config layout", (t) => {
  const backend = createTestBackend(t, {
    sheets: {
      Config: [
        ["Passkey", "Initial Balance", ""],
        ["admin-secret", 425.75, ""],
      ],
    },
  });
  const before = snapshotState(backend);

  const result = backend.run("downloadBackup");

  assert.equal(result.success, true);
  const parsed = JSON.parse(result.json);
  assert.equal(parsed.data.openingBalance, 425.75);
  assert.equal(result.json.includes("admin-secret"), false);
  assert.deepEqual(snapshotState(backend), before);
});

test("exports an empty database cleanly and validates through previewBackupRestore", (t) => {
  const backend = createTestBackend(t);
  const before = snapshotState(backend);

  const result = backend.run("downloadBackup");

  assert.equal(result.success, true);
  assert.equal(result.filename, EXPECTED_FILENAME);

  const parsed = JSON.parse(result.json);
  assert.deepEqual(parsed.data, {
    finances: { headers: FINANCE_HEADERS, rows: [] },
    tags: { headers: TAG_HEADERS, rows: [] },
    splitTransactions: { headers: SPLIT_HEADERS, rows: [] },
    openingBalance: 0,
  });

  const preview = backend.run("previewBackupRestore", result.json);
  assert.deepEqual(preview, {
    success: true,
    preview: {
      format: FORMAT,
      version: 1,
      exportedAt: EXPECTED_EXPORTED_AT,
      counts: { finances: 0, tags: 0, splitTransactions: 0 },
      hasPasskeys: true,
    },
    warnings: [],
  });
  assert.deepEqual(snapshotState(backend), before);
});

test("missing or empty tabs export as empty datasets without creating sheets", (t) => {
  const backendMissing = createTestBackend(t, {
    sheets: { Finances: null, Config: null },
  });
  const missingResult = backendMissing.run("downloadBackup");

  assert.equal(missingResult.success, true);
  assert.deepEqual(backendMissing.sheets.names(), []);
  assert.deepEqual(JSON.parse(missingResult.json).data, {
    finances: { headers: FINANCE_HEADERS, rows: [] },
    tags: { headers: TAG_HEADERS, rows: [] },
    splitTransactions: { headers: SPLIT_HEADERS, rows: [] },
    openingBalance: "",
  });

  const preview = backendMissing.run(
    "previewBackupRestore",
    missingResult.json,
  );
  assert.equal(preview.success, true);
  assert.equal(preview.preview.hasPasskeys, false);
  assert.deepEqual(backendMissing.sheets.names(), []);

  // Existing tabs with 0 rows are also treated as empty without writing headers.
  const backendEmpty = createTestBackend(t, {
    sheets: {
      Finances: [],
      Tags: [],
      "Split Transactions": [],
      Config: [],
    },
  });
  const beforeEmpty = snapshotState(backendEmpty);
  const emptyResult = backendEmpty.run("downloadBackup");

  assert.equal(emptyResult.success, true);
  assert.deepEqual(JSON.parse(emptyResult.json).data, {
    finances: { headers: FINANCE_HEADERS, rows: [] },
    tags: { headers: TAG_HEADERS, rows: [] },
    splitTransactions: { headers: SPLIT_HEADERS, rows: [] },
    openingBalance: "",
  });
  assert.deepEqual(snapshotState(backendEmpty), beforeEmpty);
});

test("refuses export with a message naming the tab when any app tab has mismatched headers", (t) => {
  const cases = [
    {
      tab: "Finances",
      rows: [FINANCE_HEADERS.slice(0, -1)],
    },
    {
      tab: "Finances",
      rows: [[...FINANCE_HEADERS, "Extra Column"]],
    },
    {
      tab: "Tags",
      rows: [["Trip/Event", "Status", "Type", "Category", "Type List"]],
    },
    {
      tab: "Split Transactions",
      rows: [SPLIT_HEADERS.map((h) => (h === "Split Type" ? "Kind" : h))],
    },
    {
      tab: "Finances",
      rows: [new Array(FINANCE_HEADERS.length).fill(""), ["data"]],
    },
  ];

  for (const testCase of cases) {
    const backend = createTestBackend(t, {
      sheets: { [testCase.tab]: testCase.rows },
    });
    const before = snapshotState(backend);
    const res = backend.run("downloadBackup");

    assert.equal(res.success, false);
    assert.equal(res.filename, undefined);
    assert.equal(res.json, undefined);
    assert.ok(
      res.message.includes(testCase.tab),
      `expected error message "${res.message}" to name tab "${testCase.tab}"`,
    );
    assert.deepEqual(snapshotState(backend), before);
  }
});

test("fails cleanly on non-finite numbers, invalid Dates, or unsupported cell values and releases the lock", (t) => {
  const badFinances = [
    NaN,
    Infinity,
    -Infinity,
    new Date("invalid"),
    { unsupported: true },
  ];

  for (const badValue of badFinances) {
    const backend = createTestBackend(t, {
      sheets: {
        Finances: [
          FINANCE_HEADERS.slice(),
          ["doc", "", "2026-12-01", "Bad row", "", "", badValue, "", "", ""],
        ],
      },
    });
    const errorLog = t.mock.method(console, "error", () => {});

    const res = backend.run("downloadBackup");

    assert.equal(res.success, false);
    assert.equal(res.filename, undefined);
    assert.equal(res.json, undefined);
    assert.ok(typeof res.message === "string" && res.message.length > 0);
    assert.equal(errorLog.mock.callCount(), 1);
    assert.equal(backend.helpers.isScriptLockHeld(), false);
    assert.equal(backend.helpers.getScriptLockDepth(), 0);
    errorLog.mock.restore();
  }

  // Non-finite opening balance also fails rather than serialising as null.
  const badBalanceBackend = createTestBackend(t);
  badBalanceBackend.sheets.setCell("Config", "C2", Number.POSITIVE_INFINITY);
  const balanceErrorLog = t.mock.method(console, "error", () => {});

  const balanceRes = badBalanceBackend.run("downloadBackup");
  assert.equal(balanceRes.success, false);
  assert.equal(balanceRes.json, undefined);
  assert.match(balanceRes.message, /opening balance/i);
  assert.equal(balanceErrorLog.mock.callCount(), 1);
  assert.equal(badBalanceBackend.helpers.isScriptLockHeld(), false);
});

test("excludes passkey values, AI Script Properties, sessions, and unrelated tabs without clearing passkey cells", (t) => {
  const adminSecret = "admin-pass-secret-9f8e7d";
  const viewerSecret = "viewer-pass-secret-1a2b3c";
  const aiSecret = "sk-live-secret-ai-key-xyz";
  const unrelatedContent = "do-not-export-this-note";

  const backend = createTestBackend(t, {
    secrets: { admin: adminSecret, viewer: viewerSecret },
    sheets: {
      "Private Notes": [["Note"], [unrelatedContent]],
    },
  });
  backend.properties.setProperty("AI_PROVIDER", "deepseek");
  backend.properties.setProperty("AI_MODEL", "deepseek-chat");
  backend.properties.setProperty("AI_API_KEY", aiSecret);
  backend.properties.setProperty("AI_BASE_URL", "https://example.invalid/v1");

  const adminSession = backend.login("admin");
  const viewerSession = backend.login("viewer");
  backend.cache.put("custom_session_entry", "cached-session-secret", 600);

  const before = snapshotState(backend);
  const result = backend.run("downloadBackup");

  assert.equal(result.success, true);

  for (const secret of [
    adminSecret,
    viewerSecret,
    aiSecret,
    "AI_API_KEY",
    "AI_PROVIDER",
    "AI_MODEL",
    "AI_BASE_URL",
    adminSession.sessionId,
    adminSession.sessionKey,
    viewerSession.sessionId,
    viewerSession.sessionKey,
    "cached-session-secret",
    "Private Notes",
    unrelatedContent,
  ]) {
    assert.equal(
      result.json.includes(secret),
      false,
      `exported JSON must not include "${secret}"`,
    );
  }

  // Passkey cells remain intact in Config and nothing was cleared or rewritten.
  assert.equal(backend.sheets.cell("Config", "A2"), adminSecret);
  assert.equal(backend.sheets.cell("Config", "B2"), viewerSecret);
  assert.deepEqual(snapshotState(backend), before);
});

test("rejects export when serialised JSON exceeds the 25 MiB UTF-8 byte limit", (t) => {
  // 14 rows of 1 MiB of 2-byte UTF-8 characters ("£") is ~14 MiB in string
  // length (< 25 MiB) but > 28 MiB in UTF-8 bytes (> 25 MiB).
  const bigCell = "£".repeat(1024 * 1024);
  const rows = [FINANCE_HEADERS.slice()];
  for (let i = 0; i < 14; i++) {
    rows.push(["doc", "", "2026-12-01", bigCell, "", "", "", 1, "", ""]);
  }

  const backend = createTestBackend(t, {
    sheets: { Finances: rows },
  });

  const res = backend.run("downloadBackup");

  assert.equal(res.success, false);
  assert.equal(res.filename, undefined);
  assert.equal(res.json, undefined);
  assert.match(res.message, /25 MiB/i);
  assert.equal(backend.helpers.isScriptLockHeld(), false);
});

test("refuses export while a restore marker is set in Script Properties", (t) => {
  const backend = createTestBackend(t);

  backend.properties.setProperty(MARKER_KEY, "1");
  const before = snapshotState(backend);
  const blocked = backend.run("downloadBackup");

  assert.equal(blocked.success, false);
  assert.equal(blocked.filename, undefined);
  assert.equal(blocked.json, undefined);
  assert.match(blocked.message, /restore is in progress/i);
  assert.deepEqual(snapshotState(backend), before);

  // "false" or cleared marker allows export again.
  backend.properties.setProperty(MARKER_KEY, "false");
  assert.equal(backend.run("downloadBackup").success, true);

  backend.properties.deleteProperty(MARKER_KEY);
  assert.equal(backend.run("downloadBackup").success, true);
});

test("takes one script lock for the whole export and checks the restore marker inside that lock", (t) => {
  const backend = createTestBackend(t, {
    sheets: {
      Finances: [
        FINANCE_HEADERS.slice(),
        ["doc", "", "2026-12-01", "Item", "", "", "", 10, "", ""],
      ],
      Tags: [TAG_HEADERS.slice(), ["Trip", "", "Active", "Cat", ""]],
      "Split Transactions": [SPLIT_HEADERS.slice()],
    },
  });

  const acquisitionsBefore = backend.helpers.getScriptLockAcquisitions();
  const res = backend.run("downloadBackup");

  assert.equal(res.success, true);
  assert.equal(
    backend.helpers.getScriptLockAcquisitions(),
    acquisitionsBefore + 1,
    "a full multi-tab export uses exactly one script lock acquisition",
  );
  assert.equal(backend.helpers.isScriptLockHeld(), false);
  assert.equal(backend.helpers.getScriptLockDepth(), 0);

  // If another execution holds the lock AND the restore marker is set,
  // export must wait/fail on the lock ("System is busy") rather than reading
  // the restore marker before acquiring the lock.
  backend.properties.setProperty(MARKER_KEY, "1");
  backend.helpers.holdScriptLock();
  const busyRes = backend.run("downloadBackup");

  assert.deepEqual(busyRes, {
    success: false,
    message: "System is busy. Please try again.",
  });
  assert.equal(
    backend.helpers.getScriptLockAcquisitions(),
    acquisitionsBefore + 1,
  );
  backend.helpers.releaseScriptLock();
});
