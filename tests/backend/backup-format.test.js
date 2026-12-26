// tests/backend/backup-format.test.js
//
// Pins the v1 backup format, independent SHA-256 checksum verification,
// strict structural validation, warning-only checks for imperfect databases,
// and read-only behaviour of getBackupStatus and previewBackupRestore.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { createBackend } from "./harness.js";

const NOW = 1_700_000_000_000;
const EXPORTED_AT = "2026-12-25T19:11:49.000Z";
const FORMAT = "umhc-treasurer-backup";
const MARKER_KEY = "BACKUP_RESTORE_IN_PROGRESS";
const MAX_BYTES = 25 * 1024 * 1024;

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

function signEnvelope(envelopeWithoutChecksum) {
  const canonical = JSON.stringify(canonicalise(envelopeWithoutChecksum));
  const checksum = createHash("sha256").update(canonical, "utf8").digest("hex");
  return { ...envelopeWithoutChecksum, checksum };
}

function makeBackup(dataOverrides = {}, envelopeOverrides = {}) {
  const data = {
    finances: { headers: FINANCE_HEADERS.slice(), rows: [] },
    tags: { headers: TAG_HEADERS.slice(), rows: [] },
    splitTransactions: { headers: SPLIT_HEADERS.slice(), rows: [] },
    openingBalance: 0,
    ...dataOverrides,
  };
  const envelope = {
    format: FORMAT,
    version: 1,
    exportedAt: EXPORTED_AT,
    data,
    ...envelopeOverrides,
  };
  return JSON.stringify(signEnvelope(envelope));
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

test("getBackupStatus reports false by default and true when the marker is set", (t) => {
  const backend = createTestBackend(t);
  const before = snapshotState(backend);

  assert.deepEqual(backend.run("getBackupStatus"), {
    restoreInProgress: false,
  });
  assert.deepEqual(snapshotState(backend), before);

  backend.properties.setProperty(MARKER_KEY, "1");
  assert.deepEqual(backend.run("getBackupStatus"), {
    restoreInProgress: true,
  });
  assert.deepEqual(backend.sheets.names(), before.names);
});

test("backup functions are not exposed through the public JSONP API", (t) => {
  const backend = createTestBackend(t);

  assert.deepEqual(backend.request("previewBackupRestore", {}), {
    success: false,
    message: "Invalid action",
  });
  assert.deepEqual(backend.request("getBackupStatus", {}), {
    success: false,
    message: "Invalid action",
  });
});

test("previewBackupRestore accepts a valid empty backup without touching sheets or properties", (t) => {
  const backend = createTestBackend(t);
  const before = snapshotState(backend);

  const result = backend.run("previewBackupRestore", makeBackup());

  assert.deepEqual(result, {
    success: true,
    preview: {
      format: FORMAT,
      version: 1,
      exportedAt: EXPORTED_AT,
      counts: {
        finances: 0,
        tags: 0,
        splitTransactions: 0,
      },
      hasPasskeys: true,
    },
    warnings: [],
  });
  assert.deepEqual(snapshotState(backend), before);
});

test("previewBackupRestore accepts a populated backup with every supported cell type including Date", (t) => {
  const backend = createTestBackend(t);
  const json = makeBackup({
    openingBalance: "1,250.50",
    tags: {
      headers: TAG_HEADERS.slice(),
      rows: [
        ["Winter Trip", "Alpine", "Active", "Food", "Alpine"],
        ["", "", "", "Gear", ""],
      ],
    },
    finances: {
      headers: FINANCE_HEADERS.slice(),
      rows: [
        [
          "statement.xlsx",
          { type: "date", value: "2026-12-20T10:15:30.000Z" },
          "2026-12-19",
          "Hut booking £45 - team’s gear",
          "Winter Trip",
          "Food",
          null,
          45.5,
          "Uploaded",
          "grp-1",
        ],
        [
          true,
          { type: "date", value: "2026-12-21T09:00:00Z" },
          "2026-12-21",
          false,
          "",
          "Gear",
          12,
          "",
          "Manual",
          "",
        ],
      ],
    },
    splitTransactions: {
      headers: SPLIT_HEADERS.slice(),
      rows: [
        [
          "statement.xlsx",
          { type: "date", value: "2026-12-20T10:15:30.000Z" },
          "2026-12-19",
          "Hut booking £45 - team’s gear",
          "Winter Trip",
          "Food",
          null,
          45.5,
          "Uploaded",
          "grp-1",
          "SOURCE",
          { type: "date", value: "2026-12-20T11:00:00.000Z" },
        ],
        [
          "statement.xlsx",
          { type: "date", value: "2026-12-20T10:15:30.000Z" },
          "2026-12-19",
          "Bunk fees",
          "Winter Trip",
          "Food",
          "",
          30,
          "Uploaded",
          "grp-1",
          "CHILD",
          { type: "date", value: "2026-12-20T11:00:00.000Z" },
        ],
        [
          "statement.xlsx",
          { type: "date", value: "2026-12-20T10:15:30.000Z" },
          "2026-12-19",
          "Dinner",
          "Winter Trip",
          "Food",
          "",
          15.5,
          "Uploaded",
          "grp-1",
          "CHILD",
          { type: "date", value: "2026-12-20T11:00:00.000Z" },
        ],
      ],
    },
  });

  const before = snapshotState(backend);
  const result = backend.run("previewBackupRestore", json);

  assert.deepEqual(result, {
    success: true,
    preview: {
      format: FORMAT,
      version: 1,
      exportedAt: EXPORTED_AT,
      counts: {
        finances: 2,
        tags: 2,
        splitTransactions: 3,
      },
      hasPasskeys: true,
    },
    warnings: [],
  });
  assert.deepEqual(snapshotState(backend), before);
});

test("checksum verification is independent of object key order and whitespace", (t) => {
  const backend = createTestBackend(t);
  const originalPayload = {
    format: FORMAT,
    version: 1,
    exportedAt: EXPORTED_AT,
    data: {
      finances: {
        headers: FINANCE_HEADERS.slice(),
        rows: [
          [
            "doc.xlsx",
            { type: "date", value: "2026-12-20T10:00:00.000Z" },
            "2026-12-20",
            "£10 café",
            "",
            "",
            10,
            "",
            "Uploaded",
            "",
          ],
        ],
      },
      tags: { headers: TAG_HEADERS.slice(), rows: [] },
      splitTransactions: { headers: SPLIT_HEADERS.slice(), rows: [] },
      openingBalance: 0,
    },
  };
  const { checksum } = signEnvelope(originalPayload);

  // Reorder keys at every nesting level and pretty-print with indentation.
  const reordered = {
    checksum: checksum.toUpperCase(),
    data: {
      openingBalance: originalPayload.data.openingBalance,
      splitTransactions: {
        rows: [],
        headers: SPLIT_HEADERS.slice(),
      },
      tags: {
        rows: [],
        headers: TAG_HEADERS.slice(),
      },
      finances: {
        rows: [
          [
            "doc.xlsx",
            { value: "2026-12-20T10:00:00.000Z", type: "date" },
            "2026-12-20",
            "£10 café",
            "",
            "",
            10,
            "",
            "Uploaded",
            "",
          ],
        ],
        headers: FINANCE_HEADERS.slice(),
      },
    },
    exportedAt: EXPORTED_AT,
    version: 1,
    format: FORMAT,
  };

  const result = backend.run(
    "previewBackupRestore",
    JSON.stringify(reordered, null, 2),
  );
  assert.equal(result.success, true);
  assert.equal(result.preview.counts.finances, 1);
});

test("rejects non-string, empty, and invalid JSON input", (t) => {
  const backend = createTestBackend(t);
  const before = snapshotState(backend);

  for (const bad of [null, undefined, 123, "", "   ", "{not json"]) {
    const res = backend.run("previewBackupRestore", bad);
    assert.equal(res.success, false);
    assert.ok(Array.isArray(res.errors) && res.errors.length > 0);
  }
  assert.deepEqual(snapshotState(backend), before);
});

test("rejects input exceeding the 25 MiB UTF-8 byte limit", (t) => {
  const backend = createTestBackend(t);

  const asciiOversized = " ".repeat(MAX_BYTES + 1);
  const asciiRes = backend.run("previewBackupRestore", asciiOversized);
  assert.equal(asciiRes.success, false);
  assert.match(asciiRes.message, /25 MiB/i);

  // 14 million 2-byte characters: character length < 25 MiB, byte length = 28 MiB.
  const multibyteOversized = "£".repeat(14 * 1024 * 1024);
  const multiRes = backend.run("previewBackupRestore", multibyteOversized);
  assert.equal(multiRes.success, false);
  assert.match(multiRes.message, /25 MiB/i);
});

test("rejects malformed envelopes, wrong format, unknown version, and invalid exportedAt", (t) => {
  const backend = createTestBackend(t);

  // Non-object JSON values
  for (const json of ["[]", "null", '"hello"', "42"]) {
    const res = backend.run("previewBackupRestore", json);
    assert.equal(res.success, false);
  }

  // Wrong format
  const wrongFormat = JSON.stringify(
    signEnvelope({
      format: "other-format",
      version: 1,
      exportedAt: EXPORTED_AT,
      data: {
        finances: { headers: FINANCE_HEADERS, rows: [] },
        tags: { headers: TAG_HEADERS, rows: [] },
        splitTransactions: { headers: SPLIT_HEADERS, rows: [] },
        openingBalance: 0,
      },
    }),
  );
  assert.equal(backend.run("previewBackupRestore", wrongFormat).success, false);

  // Unknown version
  const unknownVersion = JSON.stringify(
    signEnvelope({
      format: FORMAT,
      version: 2,
      exportedAt: EXPORTED_AT,
      data: {
        finances: { headers: FINANCE_HEADERS, rows: [] },
        tags: { headers: TAG_HEADERS, rows: [] },
        splitTransactions: { headers: SPLIT_HEADERS, rows: [] },
        openingBalance: 0,
      },
    }),
  );
  const versionRes = backend.run("previewBackupRestore", unknownVersion);
  assert.equal(versionRes.success, false);
  assert.match(versionRes.message, /version/i);

  // Extra top-level envelope field
  const extraField = makeBackup({}, { extra: "unexpected" });
  assert.equal(backend.run("previewBackupRestore", extraField).success, false);

  // Missing exportedAt
  const missingExported = JSON.stringify({
    format: FORMAT,
    version: 1,
    data: {},
    checksum: "a".repeat(64),
  });
  assert.equal(
    backend.run("previewBackupRestore", missingExported).success,
    false,
  );

  // Invalid exportedAt timestamps (non-UTC, date-only, impossible calendar date)
  for (const badDate of [
    "not-a-date",
    "2026-12-25",
    "2026-12-25T19:11:49+01:00",
    "2026-02-30T10:00:00Z",
  ]) {
    const res = backend.run(
      "previewBackupRestore",
      makeBackup({}, { exportedAt: badDate }),
    );
    assert.equal(res.success, false);
    assert.match(res.message, /exportedAt/i);
  }
});

test("rejects checksum mismatch when payload is altered", (t) => {
  const backend = createTestBackend(t);
  const parsed = JSON.parse(makeBackup({ openingBalance: 100 }));
  parsed.data.openingBalance = 999;

  const res = backend.run("previewBackupRestore", JSON.stringify(parsed));
  assert.equal(res.success, false);
  assert.match(res.message, /checksum/i);
});

test("rejects missing or unknown data sections", (t) => {
  const backend = createTestBackend(t);

  const missingSection = JSON.stringify(
    signEnvelope({
      format: FORMAT,
      version: 1,
      exportedAt: EXPORTED_AT,
      data: {
        finances: { headers: FINANCE_HEADERS, rows: [] },
        tags: { headers: TAG_HEADERS, rows: [] },
        openingBalance: 0,
      },
    }),
  );
  const missingRes = backend.run("previewBackupRestore", missingSection);
  assert.equal(missingRes.success, false);
  assert.match(missingRes.message, /splitTransactions/);

  const unknownSection = makeBackup({ secrets: { admin: "oops" } });
  const unknownRes = backend.run("previewBackupRestore", unknownSection);
  assert.equal(unknownRes.success, false);
  assert.match(unknownRes.message, /secrets/);
});

test("rejects missing, unknown, or reordered headers in any sheet section", (t) => {
  const backend = createTestBackend(t);

  // Missing header
  const missingHeader = makeBackup({
    finances: { headers: FINANCE_HEADERS.slice(0, -1), rows: [] },
  });
  assert.equal(
    backend.run("previewBackupRestore", missingHeader).success,
    false,
  );

  // Unknown header
  const unknownHeader = makeBackup({
    tags: { headers: [...TAG_HEADERS, "Extra"], rows: [] },
  });
  assert.equal(
    backend.run("previewBackupRestore", unknownHeader).success,
    false,
  );

  // Reordered headers
  const reordered = SPLIT_HEADERS.slice();
  [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
  const reorderedRes = backend.run(
    "previewBackupRestore",
    makeBackup({
      splitTransactions: { headers: reordered, rows: [] },
    }),
  );
  assert.equal(reorderedRes.success, false);
  assert.match(reorderedRes.message, /order/i);
});

test("rejects rows with the wrong width and PENDING split rows", (t) => {
  const backend = createTestBackend(t);

  const shortRow = makeBackup({
    finances: { headers: FINANCE_HEADERS, rows: [["only-one-cell"]] },
  });
  const shortRes = backend.run("previewBackupRestore", shortRow);
  assert.equal(shortRes.success, false);
  assert.match(shortRes.message, /width/i);

  const pendingSplitRow = new Array(SPLIT_HEADERS.length).fill("");
  pendingSplitRow[SPLIT_HEADERS.indexOf("Split Group ID")] = "grp-pending";
  pendingSplitRow[SPLIT_HEADERS.indexOf("Split Type")] = "PENDING";
  const pendingRes = backend.run(
    "previewBackupRestore",
    makeBackup({
      splitTransactions: { headers: SPLIT_HEADERS, rows: [pendingSplitRow] },
    }),
  );
  assert.equal(pendingRes.success, false);
  assert.match(pendingRes.message, /PENDING/);
});

test("rejects unsupported cell types and invalid tagged dates", (t) => {
  const backend = createTestBackend(t);

  const badCells = [
    { foo: "bar" },
    ["nested"],
    { type: "date", value: "2026-01-01" },
    { type: "date", value: "2026-02-30T00:00:00Z" },
    { type: "date", value: "2026-01-01T00:00:00Z", extra: true },
    { type: "number", value: 42 },
  ];

  for (const badCell of badCells) {
    const row = new Array(FINANCE_HEADERS.length).fill("");
    row[1] = badCell;
    const res = backend.run(
      "previewBackupRestore",
      makeBackup({
        finances: { headers: FINANCE_HEADERS, rows: [row] },
      }),
    );
    assert.equal(res.success, false);
  }

  // Unsupported object in openingBalance is also rejected
  const badBalanceRes = backend.run(
    "previewBackupRestore",
    makeBackup({ openingBalance: { nested: 1 } }),
  );
  assert.equal(badBalanceRes.success, false);
});

test("a backup of an imperfect database still validates with warnings and makes no writes", (t) => {
  const backend = createTestBackend(t);
  // Clear both destination passkeys to also trigger the no-passkeys warning.
  backend.sheets.setCell("Config", "A2", "");
  backend.sheets.setCell("Config", "B2", "");
  const before = snapshotState(backend);

  const dirtyJson = makeBackup({
    openingBalance: "not-a-number",
    tags: {
      headers: TAG_HEADERS,
      rows: [
        [
          "TripWithBadType",
          "GhostType",
          "MysteryStatus",
          "ValidCat",
          "RealType",
        ],
        ["   ", "", "", "", ""],
        ["", "RealType", "Active", "", ""],
      ],
    },
    finances: {
      headers: FINANCE_HEADERS,
      rows: [
        [
          "doc",
          "",
          "2026-12-01",
          "Missing tags",
          "GhostTrip",
          "GhostCat",
          "",
          50,
          "Uploaded",
          "orphan-fin-group",
        ],
        [
          "doc",
          "",
          "2026-12-02",
          "Reconcile mismatch",
          "",
          "ValidCat",
          "",
          100,
          "Uploaded",
          "bad-sum-group",
        ],
      ],
    },
    splitTransactions: {
      headers: SPLIT_HEADERS,
      rows: [
        // Group with no SOURCE and no matching Finances row
        [
          "doc",
          "",
          "2026-12-03",
          "Orphan child",
          "   ",
          "ValidCat",
          "",
          25,
          "Uploaded",
          "no-source-group",
          "CHILD",
          "",
        ],
        // Group with SOURCE but non-reconciling children
        [
          "doc",
          "",
          "2026-12-02",
          "Reconcile mismatch",
          "",
          "ValidCat",
          "",
          100,
          "Uploaded",
          "bad-sum-group",
          "SOURCE",
          "",
        ],
        [
          "doc",
          "",
          "2026-12-02",
          "Child 1",
          "",
          "ValidCat",
          "",
          40,
          "Uploaded",
          "bad-sum-group",
          "CHILD",
          "",
        ],
        [
          "doc",
          "",
          "2026-12-02",
          "Child 2",
          "",
          "ValidCat",
          "",
          30,
          "Uploaded",
          "bad-sum-group",
          "CHILD",
          "",
        ],
        // Group with SOURCE but no CHILD rows
        [
          "doc",
          "",
          "2026-12-04",
          "Source only",
          "",
          "",
          "",
          20,
          "Uploaded",
          "source-only-group",
          "SOURCE",
          "",
        ],
      ],
    },
  });

  const result = backend.run("previewBackupRestore", dirtyJson);

  assert.equal(result.success, true);
  assert.deepEqual(result.preview, {
    format: FORMAT,
    version: 1,
    exportedAt: EXPORTED_AT,
    counts: {
      finances: 2,
      tags: 3,
      splitTransactions: 5,
    },
    hasPasskeys: false,
  });

  const joined = result.warnings.join("\n");
  assert.match(joined, /Opening balance/i);
  assert.match(joined, /missing Type 'GhostType'/);
  assert.match(joined, /unknown Trip\/Event status 'MysteryStatus'/);
  assert.match(joined, /missing Trip\/Event tag 'GhostTrip'/);
  assert.match(joined, /missing Category tag 'GhostCat'/);
  assert.match(joined, /whitespace-only/);
  assert.match(joined, /without a Trip\/Event tag/);
  assert.match(
    joined,
    /'orphan-fin-group' which has no rows in Split Transactions/,
  );
  assert.match(joined, /'no-source-group' has no SOURCE row/);
  assert.match(joined, /'no-source-group' has no matching row in Finances/);
  assert.match(joined, /'bad-sum-group' child amounts .* do not reconcile/);
  assert.match(joined, /'source-only-group' has no CHILD rows/);
  assert.match(joined, /no passkeys configured/i);

  assert.deepEqual(snapshotState(backend), before);
});

test("previewBackupRestore warns when destination Config is empty without creating sheets", (t) => {
  const backend = createTestBackend(t, { sheets: { Config: [] } });
  const before = snapshotState(backend);

  const result = backend.run("previewBackupRestore", makeBackup());

  assert.equal(result.success, true);
  assert.equal(result.preview.hasPasskeys, false);
  assert.ok(
    result.warnings.some((w) => /no passkeys/i.test(w)),
    "warns when destination has no passkeys",
  );
  assert.deepEqual(snapshotState(backend), before);
});
