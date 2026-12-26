// tests/backend/backup-ui.test.js
//
// Tests the bound-script menu registration, HtmlService sidebar host,
// Backup.gs callback delegation, static safety invariants of BackupUI.html,
// and simulated happy-dom sidebar behaviour against the backend harness.
//
// Note: the DOM tests below simulate BackupUI.html inside happy-dom with an
// in-memory google.script.run fake; they do not drive a real Google Sheets UI.
// Real Sheets verification remains a manual checklist step.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { createBackend } from "./harness.js";

const NOW = Date.UTC(2026, 11, 26, 10, 30, 0, 0);
const MARKER_KEY = "BACKUP_RESTORE_IN_PROGRESS";

const BACKUP_GS_URL = new URL(
  "../../google-apps-script/Backup.gs",
  import.meta.url,
);
const BACKUP_UI_URL = new URL(
  "../../google-apps-script/BackupUI.html",
  import.meta.url,
);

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

function createTestBackend(t, options = {}) {
  const backend = createBackend({ now: NOW, ...options });
  t.after(() => backend.close());
  return backend;
}

function snapshotBackend(backend) {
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

/**
 * Mounts BackupUI.html in happy-dom with a controllable google.script.run fake.
 * Supports both synchronous resolution (autoFlush: true) and queued resolution
 * (autoFlush: false) so tests can inspect in-flight disabled button states.
 */
function mountSidebar(t, handler, options = {}) {
  const html = fs.readFileSync(BACKUP_UI_URL, "utf8");
  const bodyMatch = /<body>([\s\S]*?)<\/body>/i.exec(html);
  assert.ok(bodyMatch, "BackupUI.html must contain a <body> element");
  const scriptMatches = [
    ...bodyMatch[1].matchAll(/<script>([\s\S]*?)<\/script>/gi),
  ];
  assert.equal(
    scriptMatches.length,
    1,
    "BackupUI.html must contain one inline <script> block",
  );
  const scriptSource = scriptMatches[0][1];
  const markupWithoutScript = bodyMatch[1].replace(
    /<script>[\s\S]*?<\/script>/gi,
    "",
  );

  const previousBody = document.body.innerHTML;
  document.body.innerHTML = markupWithoutScript;

  const calls = [];
  const pending = [];
  const autoFlush = options.autoFlush !== false;

  function makeRunner(successHandler, failureHandler) {
    const runner = {
      withSuccessHandler(fn) {
        return makeRunner(fn, failureHandler);
      },
      withFailureHandler(fn) {
        return makeRunner(successHandler, fn);
      },
    };
    for (const method of [
      "getBackupStatus",
      "downloadBackup",
      "previewBackupRestore",
      "applyBackupRestore",
    ]) {
      runner[method] = (...args) => {
        const entry = { method, args, successHandler, failureHandler };
        calls.push({ method, args });
        if (autoFlush) {
          resolveEntry(entry);
        } else {
          pending.push(entry);
        }
      };
    }
    return runner;
  }

  function resolveEntry(entry) {
    try {
      const outcome = handler(entry.method, entry.args);
      if (outcome && outcome.__transportError) {
        if (entry.failureHandler) {
          entry.failureHandler(outcome.__transportError);
        }
        return;
      }
      if (entry.successHandler) {
        entry.successHandler(outcome);
      }
    } catch (error) {
      if (entry.failureHandler) {
        entry.failureHandler(error);
      }
    }
  }

  const downloads = [];
  const revokedUrls = [];
  const timers = [];
  let blobCounter = 0;
  const blobsByUrl = new Map();

  const fakeUrl = {
    createObjectURL(blob) {
      blobCounter += 1;
      const url = `blob:test-${blobCounter}`;
      blobsByUrl.set(url, blob);
      return url;
    },
    revokeObjectURL(url) {
      revokedUrls.push(url);
    },
  };

  // Capture clicks on temporary download anchors created by BackupUI.html.
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    downloads.push({
      href: this.getAttribute("href"),
      download: this.getAttribute("download"),
      blob: blobsByUrl.get(this.getAttribute("href")) || null,
    });
  };

  class FakeFileReader {
    readAsText(file) {
      if (file && file._failRead) {
        if (typeof this.onerror === "function") this.onerror(new Error("read"));
        return;
      }
      this.result = file ? file._content : "";
      if (typeof this.onload === "function") this.onload();
    }
  }

  const fakeWindow = {
    google: { script: { run: makeRunner(null, null) } },
    setTimeout(fn) {
      timers.push(fn);
      return timers.length;
    },
  };

  const fileInput = document.getElementById("restore-file-input");
  let selectedFileValue = "";
  let selectedFiles = [];
  Object.defineProperty(fileInput, "value", {
    configurable: true,
    get() {
      return selectedFileValue;
    },
    set(next) {
      if (next !== "") {
        throw new Error(
          'Input elements of type "file" may only programmatically set the value to empty string.',
        );
      }
      selectedFileValue = "";
      selectedFiles = [];
    },
  });
  Object.defineProperty(fileInput, "files", {
    configurable: true,
    get() {
      return selectedFiles;
    },
  });

  t.after(() => {
    HTMLAnchorElement.prototype.click = origClick;
    document.body.innerHTML = previousBody;
  });

  const runSidebar = new Function(
    "window",
    "document",
    "Blob",
    "URL",
    "FileReader",
    scriptSource,
  );
  runSidebar(fakeWindow, document, Blob, fakeUrl, FakeFileReader);

  return {
    calls,
    downloads,
    revokedUrls,
    flushTimers() {
      while (timers.length > 0) {
        const fn = timers.shift();
        fn();
      }
    },
    flushNext() {
      const next = pending.shift();
      assert.ok(next, "Expected a pending google.script.run call");
      resolveEntry(next);
      return next.method;
    },
    get pendingCount() {
      return pending.length;
    },
    selectFile(content, { name = "backup.json", size, failRead = false } = {}) {
      const nextValue = `C:\\fakepath\\${name}`;
      // Match real browsers: picking the same path when input.value was not
      // cleared suppresses the change event.
      if (selectedFileValue === nextValue) {
        return;
      }
      const file = {
        name,
        size: size === undefined ? Buffer.byteLength(content, "utf8") : size,
        _content: content,
        _failRead: failRead,
      };
      selectedFileValue = nextValue;
      selectedFiles = [file];
      fileInput.dispatchEvent(new Event("change"));
    },
    typeConfirmation(value) {
      const input = document.getElementById("confirm-phrase-input");
      input.value = value;
      input.dispatchEvent(new Event("input"));
    },
  };
}

// --- Bound-script menu & sidebar host tests --------------------------------

test("onOpen mounts the Backup and restore menu with one item and changes no sheet or property", (t) => {
  const backend = createTestBackend(t, {
    sheets: { Finances: null, Config: null },
  });
  const before = snapshotBackend(backend);

  const result = backend.run("onOpen");
  assert.equal(result, undefined);
  assert.deepEqual(backend.ui.menus, [
    {
      caption: "Backup and restore",
      items: [
        {
          caption: "Open backup and restore",
          functionName: "openBackupSidebar",
        },
      ],
    },
  ]);
  assert.deepEqual(backend.ui.sidebars, []);
  assert.deepEqual(backend.htmlService.calls, []);
  assert.deepEqual(snapshotBackend(backend), before);
});

test("onOpen still registers the menu when a restore marker is set", (t) => {
  const backend = createTestBackend(t);
  backend.properties.setProperty(MARKER_KEY, "2026-12-26T10:00:00.000Z");

  backend.run("onOpen");
  assert.equal(backend.ui.menus.length, 1);
  assert.equal(backend.ui.menus[0].caption, "Backup and restore");
  assert.equal(backend.ui.menus[0].items[0].functionName, "openBackupSidebar");
});

test("invoking the registered menu callback opens BackupUI.html in the Backup and restore sidebar", (t) => {
  const backend = createTestBackend(t);
  const expectedHtml = fs.readFileSync(BACKUP_UI_URL, "utf8");

  backend.run("onOpen");
  const callbackName = backend.ui.menus[0].items[0].functionName;
  const result = backend.run(callbackName);

  assert.equal(result, undefined);
  assert.deepEqual(backend.htmlService.calls, [
    { method: "createHtmlOutputFromFile", filename: "BackupUI" },
  ]);
  assert.equal(backend.ui.sidebars.length, 1);
  assert.equal(backend.ui.sidebars[0].title, "Backup and restore");
  assert.equal(backend.ui.sidebars[0].filename, "BackupUI");
  assert.equal(backend.ui.sidebars[0].content, expectedHtml);
});

test("menu and sidebar entry points are not exposed through the public JSONP API", (t) => {
  const backend = createTestBackend(t);

  for (const action of [
    "onOpen",
    "openBackupSidebar",
    "mountBackupMenu",
    "showBackupSidebar",
    "getBackupStatus",
    "downloadBackup",
    "previewBackupRestore",
    "applyBackupRestore",
  ]) {
    assert.deepEqual(backend.request(action, {}), {
      success: false,
      message: "Invalid action",
    });
  }
});

test("Backup.gs delegates UI host calls without touching SpreadsheetApp or HtmlService directly", () => {
  const backupGs = fs.readFileSync(BACKUP_GS_URL, "utf8");
  const withoutComments = backupGs
    .replace(/\/\/[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");

  assert.equal(
    /\bSpreadsheetApp\b/.test(withoutComments),
    false,
    "Backup.gs must not call SpreadsheetApp directly",
  );
  assert.equal(
    /\bHtmlService\b/.test(withoutComments),
    false,
    "Backup.gs must not call HtmlService directly",
  );
  assert.equal(
    /\bDriveApp\b/.test(withoutComments),
    false,
    "Backup.gs must not touch DriveApp",
  );
});

test("Backup.gs callbacks reflect status, download, preview, and restore end-to-end", (t) => {
  const backend = createTestBackend(t, {
    sheets: {
      Finances: [
        FINANCE_HEADERS.slice(),
        [
          "bank.xlsx",
          new Date("2026-12-20T09:00:00.000Z"),
          "2026-12-19",
          "Hut booking",
          "Snowdon",
          "Accommodation",
          "",
          120,
          "Uploaded",
          "",
        ],
      ],
      Tags: [
        TAG_HEADERS.slice(),
        ["Snowdon", "Weekend", "Active", "Accommodation", "Weekend"],
      ],
      "Split Transactions": [SPLIT_HEADERS.slice()],
    },
  });

  assert.deepEqual(backend.run("getBackupStatus"), {
    restoreInProgress: false,
  });

  const exported = backend.run("downloadBackup");
  assert.equal(exported.success, true);
  assert.equal(typeof exported.json, "string");
  assert.match(
    exported.filename,
    /^umhc-treasurer-backup-\d{4}-\d{2}-\d{2}T\d{6}Z\.json$/,
  );

  const preview = backend.run("previewBackupRestore", exported.json);
  assert.equal(preview.success, true);
  assert.deepEqual(preview.preview.counts, {
    finances: 1,
    tags: 1,
    splitTransactions: 0,
  });

  // Simulate an interrupted restore leaving the marker set.
  const errorMock = t.mock.method(console, "error", () => {});
  backend.helpers.failNextWrite("Tags", "setValues");
  const failedRestore = backend.run(
    "applyBackupRestore",
    exported.json,
    "RESTORE",
  );
  assert.equal(failedRestore.success, false);
  assert.equal(failedRestore.restoreInProgress, true);
  assert.equal(errorMock.mock.callCount(), 1);
  assert.deepEqual(backend.run("getBackupStatus"), {
    restoreInProgress: true,
  });
  assert.equal(backend.run("downloadBackup").success, false);

  // Rerunning the same backup completes recovery and clears the marker.
  const recovered = backend.run("applyBackupRestore", exported.json, "RESTORE");
  assert.equal(recovered.success, true);
  assert.deepEqual(backend.run("getBackupStatus"), {
    restoreInProgress: false,
  });
});

// --- Static invariants of BackupUI.html ------------------------------------

test("BackupUI.html is self-contained, uses no innerHTML or external requests, and has no em dashes", () => {
  const html = fs.readFileSync(BACKUP_UI_URL, "utf8");

  assert.equal(/<script[^>]+src=/i.test(html), false, "No external scripts");
  assert.equal(/<link\b/i.test(html), false, "No external stylesheet links");
  assert.equal(/@import\b/i.test(html), false, "No CSS @import");
  assert.equal(/https?:\/\//i.test(html), false, "No external URLs");
  assert.equal(/\bfetch\s*\(/i.test(html), false, "No fetch() calls");
  assert.equal(/\bXMLHttpRequest\b/i.test(html), false, "No XMLHttpRequest");
  assert.equal(/\bDriveApp\b/.test(html), false, "No DriveApp usage");
  assert.equal(/\binnerHTML\b/.test(html), false, "No innerHTML usage");
  assert.equal(/\bouterHTML\b/.test(html), false, "No outerHTML usage");
  assert.equal(
    /\binsertAdjacentHTML\b/.test(html),
    false,
    "No insertAdjacentHTML usage",
  );
  assert.equal(/\bdocument\.write\b/.test(html), false, "No document.write");
  assert.equal(html.includes("\u2014"), false, "No em dashes");

  for (const fnName of [
    "getBackupStatus",
    "downloadBackup",
    "previewBackupRestore",
    "applyBackupRestore",
  ]) {
    assert.ok(
      html.includes(`.${fnName}(`),
      `BackupUI.html must call ${fnName} via google.script.run`,
    );
  }
});

// --- Simulated happy-dom sidebar behaviour tests ---------------------------

test("sidebar checks getBackupStatus on load, disables controls while loading, and shows plaintext warning", (t) => {
  const backend = createTestBackend(t);
  const ui = mountSidebar(t, (method, args) => backend.run(method, ...args), {
    autoFlush: false,
  });

  assert.equal(ui.calls.length, 1);
  assert.equal(ui.calls[0].method, "getBackupStatus");
  assert.equal(document.getElementById("download-btn").disabled, true);
  assert.equal(document.getElementById("restore-file-input").disabled, true);
  assert.equal(document.getElementById("confirm-restore-btn").disabled, true);
  assert.match(document.body.textContent, /plaintext financial/i);

  ui.flushNext();
  assert.equal(document.getElementById("status-banner").hidden, true);
  assert.equal(document.getElementById("download-btn").disabled, false);
  assert.equal(document.getElementById("restore-file-input").disabled, false);
  assert.equal(document.getElementById("confirm-restore-btn").disabled, true);
});

test("sidebar locks download and warns prominently when restoreInProgress is true on load, while allowing restore", (t) => {
  const backend = createTestBackend(t);
  backend.properties.setProperty(MARKER_KEY, "2026-12-26T10:00:00.000Z");

  mountSidebar(t, (method, args) => backend.run(method, ...args));

  const banner = document.getElementById("status-banner");
  assert.equal(banner.hidden, false);
  assert.match(banner.textContent, /locked/i);
  assert.match(banner.textContent, /same backup file/i);
  assert.equal(document.getElementById("download-btn").disabled, true);
  assert.equal(document.getElementById("restore-file-input").disabled, false);
});

test("sidebar reports status transport failure distinctly and lets the owner retry status check", (t) => {
  let failFirst = true;
  mountSidebar(t, (method) => {
    assert.equal(method, "getBackupStatus");
    if (failFirst) {
      failFirst = false;
      return { __transportError: new Error("Network offline") };
    }
    return { restoreInProgress: false };
  });

  const banner = document.getElementById("status-banner");
  assert.equal(banner.hidden, false);
  assert.match(banner.textContent, /Network offline/);
  assert.equal(document.getElementById("download-btn").disabled, true);
  assert.equal(document.getElementById("retry-status-btn").disabled, false);

  document.getElementById("retry-status-btn").click();
  assert.equal(banner.hidden, true);
  assert.equal(document.getElementById("download-btn").disabled, false);
});

test("download button disables all controls while in flight and saves a local Blob with the server filename", async (t) => {
  const backend = createTestBackend(t, {
    sheets: {
      Finances: [
        FINANCE_HEADERS.slice(),
        [
          "bank.xlsx",
          new Date("2026-12-20T09:00:00.000Z"),
          "2026-12-19",
          "Coach deposit",
          "Ben Nevis",
          "Transport",
          "",
          250,
          "Uploaded",
          "",
        ],
      ],
      Tags: [
        TAG_HEADERS.slice(),
        ["Ben Nevis", "Trip", "Active", "Transport", "Trip"],
      ],
      "Split Transactions": [SPLIT_HEADERS.slice()],
    },
  });

  const ui = mountSidebar(t, (method, args) => backend.run(method, ...args), {
    autoFlush: false,
  });
  ui.flushNext(); // getBackupStatus

  document.getElementById("download-btn").click();
  assert.equal(ui.pendingCount, 1);
  assert.equal(document.getElementById("download-btn").disabled, true);
  assert.equal(document.getElementById("restore-file-input").disabled, true);
  assert.equal(document.getElementById("confirm-restore-btn").disabled, true);

  assert.equal(ui.flushNext(), "downloadBackup");
  assert.equal(ui.downloads.length, 1);
  assert.equal(
    ui.downloads[0].download,
    "umhc-treasurer-backup-2026-12-26T103000Z.json",
  );
  assert.ok(ui.downloads[0].blob instanceof Blob);
  const downloadedText = await ui.downloads[0].blob.text();
  const parsed = JSON.parse(downloadedText);
  assert.equal(parsed.format, "umhc-treasurer-backup");
  assert.equal(parsed.data.finances.rows.length, 1);

  ui.flushTimers();
  assert.deepEqual(ui.revokedUrls, [ui.downloads[0].href]);
  assert.equal(document.getElementById("download-btn").disabled, false);
  assert.match(
    document.getElementById("download-feedback").textContent,
    /umhc-treasurer-backup-2026-12-26T103000Z\.json/,
  );
});

test("download distinguishes structured { success: false } rejections from Apps Script transport failures", (t) => {
  let mode = "structured";
  mountSidebar(t, (method) => {
    if (method === "getBackupStatus") return { restoreInProgress: false };
    if (method === "downloadBackup") {
      if (mode === "structured") {
        return {
          success: false,
          message:
            "Cannot export backup: sheet 'Finances' has mismatched headers.",
        };
      }
      return { __transportError: new Error("Execution timed out") };
    }
    throw new Error(`Unexpected method: ${method}`);
  });

  const feedback = document.getElementById("download-feedback");
  document.getElementById("download-btn").click();
  assert.match(feedback.textContent, /Backup refused by server/);
  assert.match(feedback.textContent, /mismatched headers/);

  mode = "transport";
  document.getElementById("download-btn").click();
  assert.match(feedback.textContent, /Apps Script request failed/);
  assert.match(feedback.textContent, /Execution timed out/);
});

test("restore preview renders counts, warnings safely via textContent, requires exact RESTORE, and prompts reload on success", (t) => {
  const backend = createTestBackend(t, {
    sheets: {
      Finances: [
        FINANCE_HEADERS.slice(),
        [
          "bank.xlsx",
          new Date("2026-12-20T09:00:00.000Z"),
          "2026-12-19",
          "Meals",
          "<img src=x onerror=alert(1)>",
          "Food",
          "",
          30,
          "Uploaded",
          "",
        ],
      ],
      Tags: [TAG_HEADERS.slice()],
      "Split Transactions": [SPLIT_HEADERS.slice()],
    },
  });
  // Export creates a valid backup whose Finances row references a tag absent
  // from Tags (with HTML-looking characters), producing a warning on preview.
  const exported = backend.run("downloadBackup");
  assert.equal(exported.success, true);

  // Modify the live sheet so we can verify restore replaces it.
  backend.sheets.set("Finances", [FINANCE_HEADERS.slice()]);

  const ui = mountSidebar(t, (method, args) => backend.run(method, ...args), {
    autoFlush: false,
  });
  ui.flushNext(); // getBackupStatus

  ui.selectFile(exported.json);
  assert.equal(document.getElementById("download-btn").disabled, true);
  assert.equal(document.getElementById("restore-file-input").disabled, true);

  assert.equal(ui.flushNext(), "previewBackupRestore");
  assert.equal(document.getElementById("restore-preview").hidden, false);
  assert.equal(
    document.getElementById("preview-exported-at").textContent,
    "2026-12-26T10:30:00.000Z",
  );
  assert.equal(
    document.getElementById("preview-finances-count").textContent,
    "1",
  );
  assert.equal(document.getElementById("preview-tags-count").textContent, "0");
  assert.equal(
    document.getElementById("preview-splits-count").textContent,
    "0",
  );
  assert.equal(document.getElementById("preview-warnings").hidden, false);
  assert.match(
    document.getElementById("preview-warnings-list").textContent,
    /<img src=x onerror=alert\(1\)>/,
  );
  assert.equal(
    document.getElementById("preview-warnings-list").querySelector("img"),
    null,
    "Warning text must be rendered via textContent, never parsed as HTML",
  );
  assert.match(
    document.getElementById("restore-preview").textContent.replace(/\s+/g, " "),
    /replaces all data.*Passkeys and unrelated tabs are preserved/i,
  );

  // Confirm button stays disabled until exact "RESTORE" is typed.
  const confirmBtn = document.getElementById("confirm-restore-btn");
  assert.equal(confirmBtn.disabled, true);
  ui.typeConfirmation("restore");
  assert.equal(confirmBtn.disabled, true);
  ui.typeConfirmation("RESTORE ");
  assert.equal(confirmBtn.disabled, true);
  ui.typeConfirmation("RESTORE");
  assert.equal(confirmBtn.disabled, false);

  // While restore is running, both sections' buttons are disabled.
  confirmBtn.click();
  assert.equal(document.getElementById("download-btn").disabled, true);
  assert.equal(confirmBtn.disabled, true);
  assert.equal(document.getElementById("restore-file-input").disabled, true);
  assert.equal(document.getElementById("cancel-preview-btn").disabled, true);

  assert.equal(ui.flushNext(), "applyBackupRestore");
  assert.equal(document.getElementById("restore-preview").hidden, true);
  assert.equal(document.getElementById("download-btn").disabled, false);
  const feedbackText = document.getElementById("restore-feedback").textContent;
  assert.match(feedbackText, /Database restored and verified/);
  assert.match(feedbackText, /Reload the main UMHC Treasurer web app/i);
  assert.equal(backend.sheets.get("Finances").length, 2);
});

test("invalid, oversized, or cancelled restore selections keep the confirm flow blocked and change nothing", (t) => {
  const backend = createTestBackend(t);
  const exported = backend.run("downloadBackup");
  const before = snapshotBackend(backend);

  const ui = mountSidebar(t, (method, args) => backend.run(method, ...args));

  // Oversized file is rejected before sending to previewBackupRestore.
  const callsBeforeOversized = ui.calls.length;
  ui.selectFile("{}", { size: 25 * 1024 * 1024 + 1 });
  assert.equal(ui.calls.length, callsBeforeOversized);
  assert.equal(document.getElementById("restore-preview").hidden, true);
  assert.match(
    document.getElementById("restore-feedback").textContent,
    /25 MiB/,
  );

  // Invalid JSON shows structured validation errors and keeps preview hidden.
  ui.selectFile("{not valid json");
  assert.equal(document.getElementById("restore-preview").hidden, true);
  assert.equal(document.getElementById("confirm-restore-btn").disabled, true);
  assert.match(
    document.getElementById("restore-feedback").textContent,
    /Invalid JSON/i,
  );

  // Cancelling a valid preview hides it and clears confirmation without restoring.
  ui.selectFile(exported.json);
  assert.equal(document.getElementById("restore-preview").hidden, false);
  ui.typeConfirmation("RESTORE");
  assert.equal(document.getElementById("confirm-restore-btn").disabled, false);
  document.getElementById("cancel-preview-btn").click();
  assert.equal(document.getElementById("restore-preview").hidden, true);
  assert.equal(document.getElementById("confirm-phrase-input").value, "");
  assert.equal(document.getElementById("confirm-restore-btn").disabled, true);
  assert.deepEqual(snapshotBackend(backend), before);
});

test("restore structured failure reports marker set, disables download, and allows retrying the same file", (t) => {
  const backend = createTestBackend(t, {
    sheets: {
      Finances: [
        FINANCE_HEADERS.slice(),
        [
          "bank.xlsx",
          new Date("2026-12-20T09:00:00.000Z"),
          "2026-12-19",
          "Gear",
          "Snowdon",
          "Equipment",
          "",
          60,
          "Uploaded",
          "",
        ],
      ],
      Tags: [
        TAG_HEADERS.slice(),
        ["Snowdon", "Trip", "Active", "Equipment", "Trip"],
      ],
      "Split Transactions": [SPLIT_HEADERS.slice()],
    },
  });
  const exported = backend.run("downloadBackup");
  assert.equal(exported.success, true);

  const ui = mountSidebar(t, (method, args) => backend.run(method, ...args));

  ui.selectFile(exported.json);
  ui.typeConfirmation("RESTORE");

  // Inject a write failure during restore so the backend leaves the marker set.
  const errorMock = t.mock.method(console, "error", () => {});
  backend.helpers.failNextWrite("Tags", "setValues");
  document.getElementById("confirm-restore-btn").click();

  assert.equal(errorMock.mock.callCount(), 1);
  const feedbackText = document.getElementById("restore-feedback").textContent;
  assert.match(feedbackText, /Restore failed/);
  assert.match(feedbackText, /Restore marker status: set/i);
  assert.match(feedbackText, /same backup file/i);
  assert.equal(/data is unchanged/i.test(feedbackText), false);
  assert.equal(document.getElementById("status-banner").hidden, false);
  assert.equal(document.getElementById("download-btn").disabled, true);
  assert.equal(document.getElementById("restore-preview").hidden, false);
  assert.equal(document.getElementById("confirm-phrase-input").value, "");
  assert.equal(document.getElementById("confirm-restore-btn").disabled, true);

  // Rerun the same loaded backup to recover.
  ui.typeConfirmation("RESTORE");
  document.getElementById("confirm-restore-btn").click();
  assert.equal(document.getElementById("status-banner").hidden, true);
  assert.equal(document.getElementById("download-btn").disabled, false);
  assert.match(
    document.getElementById("restore-feedback").textContent,
    /Reload the main UMHC Treasurer web app/i,
  );
});

test("restore transport failure queries getBackupStatus and honestly reports marker state without claiming data is unchanged", (t) => {
  let markerSet = false;
  let statusFails = false;

  const ui = mountSidebar(t, (method) => {
    if (method === "getBackupStatus") {
      if (statusFails) {
        return { __transportError: new Error("Status check dropped") };
      }
      return { restoreInProgress: markerSet };
    }
    if (method === "previewBackupRestore") {
      return {
        success: true,
        preview: {
          exportedAt: "2026-12-26T10:30:00.000Z",
          counts: { finances: 2, tags: 1, splitTransactions: 0 },
          hasPasskeys: true,
        },
        warnings: [],
      };
    }
    if (method === "applyBackupRestore") {
      return { __transportError: new Error("Script execution timed out") };
    }
    throw new Error(`Unexpected method: ${method}`);
  });

  // Case 1: transport failure where server left marker set.
  ui.selectFile('{"stub":true}');
  ui.typeConfirmation("RESTORE");
  markerSet = true;
  document.getElementById("confirm-restore-btn").click();

  let feedbackText = document.getElementById("restore-feedback").textContent;
  assert.match(feedbackText, /Apps Script error/);
  assert.match(feedbackText, /Script execution timed out/);
  assert.match(feedbackText, /Restore marker status: set/i);
  assert.match(feedbackText, /same backup file/i);
  assert.equal(document.getElementById("download-btn").disabled, true);

  // Case 2: transport failure where marker is not set (must not claim unchanged).
  markerSet = false;
  ui.typeConfirmation("RESTORE");
  document.getElementById("confirm-restore-btn").click();

  feedbackText = document.getElementById("restore-feedback").textContent;
  assert.match(feedbackText, /Restore marker status: not set/i);
  assert.match(feedbackText, /Do not assume the spreadsheet is unchanged/i);

  // Case 3: transport failure where follow-up status check also fails.
  statusFails = true;
  ui.typeConfirmation("RESTORE");
  document.getElementById("confirm-restore-btn").click();

  feedbackText = document.getElementById("restore-feedback").textContent;
  assert.match(feedbackText, /Restore marker status: unknown/i);
  assert.match(feedbackText, /Status check dropped/);
  assert.match(feedbackText, /Do not assume the spreadsheet is unchanged/i);
  assert.equal(document.getElementById("download-btn").disabled, true);
});

test("structured restore failure without restoreInProgress queries getBackupStatus to report true marker state", (t) => {
  const ui = mountSidebar(t, (method) => {
    if (method === "getBackupStatus") {
      return { restoreInProgress: true };
    }
    if (method === "previewBackupRestore") {
      return {
        success: true,
        preview: {
          exportedAt: "2026-12-26T10:30:00.000Z",
          counts: { finances: 1, tags: 0, splitTransactions: 0 },
          hasPasskeys: true,
        },
        warnings: [],
      };
    }
    if (method === "applyBackupRestore") {
      // Models Service_Lock returning "System is busy" without restoreInProgress.
      return {
        success: false,
        message: "System is busy. Please try again.",
      };
    }
    throw new Error(`Unexpected method: ${method}`);
  });

  ui.selectFile('{"stub":true}');
  ui.typeConfirmation("RESTORE");
  document.getElementById("confirm-restore-btn").click();

  const feedbackText = document.getElementById("restore-feedback").textContent;
  assert.match(feedbackText, /Restore failed/);
  assert.match(feedbackText, /System is busy/);
  assert.match(feedbackText, /Restore marker status: set/i);
  assert.equal(document.getElementById("download-btn").disabled, true);
});

test("preview error paths reset the file input so re-selecting the same file works without renaming", (t) => {
  const responses = [
    { __transportError: new Error("Transient network drop") },
    { success: false, errors: ["Invalid JSON: unexpected token"] },
    null,
    { success: true, preview: {} },
    {
      success: true,
      preview: {
        exportedAt: "2026-12-26T10:30:00.000Z",
        counts: { finances: 3, tags: 2, splitTransactions: 1 },
        hasPasskeys: true,
      },
      warnings: [],
    },
  ];
  let previewCalls = 0;

  const ui = mountSidebar(t, (method) => {
    if (method === "getBackupStatus") {
      return { restoreInProgress: false };
    }
    if (method === "previewBackupRestore") {
      previewCalls += 1;
      return responses.shift();
    }
    throw new Error(`Unexpected method: ${method}`);
  });

  const fileInput = document.getElementById("restore-file-input");
  const feedback = document.getElementById("restore-feedback");
  const previewBox = document.getElementById("restore-preview");
  const sameName = "same-backup.json";

  // 1. Oversized file rejected client-side.
  ui.selectFile("{}", { name: sameName, size: 25 * 1024 * 1024 + 1 });
  assert.equal(previewCalls, 0);
  assert.equal(fileInput.value, "");
  assert.equal(previewBox.hidden, true);
  assert.match(feedback.textContent, /25 MiB/);

  // 2. Browser FileReader failure.
  ui.selectFile("{}", { name: sameName, failRead: true });
  assert.equal(previewCalls, 0);
  assert.equal(fileInput.value, "");
  assert.equal(previewBox.hidden, true);
  assert.match(feedback.textContent, /Could not read file/);

  // 3. Apps Script transport failure on previewBackupRestore.
  ui.selectFile('{"stub":true}', { name: sameName });
  assert.equal(previewCalls, 1);
  assert.equal(fileInput.value, "");
  assert.equal(previewBox.hidden, true);
  assert.match(feedback.textContent, /Transient network drop/);

  // 4. Structured { success: false } validation failure.
  ui.selectFile("{bad", { name: sameName });
  assert.equal(previewCalls, 2);
  assert.equal(fileInput.value, "");
  assert.equal(previewBox.hidden, true);
  assert.match(feedback.textContent, /Invalid JSON/);

  // 5. Unexpected non-object response from previewBackupRestore.
  ui.selectFile('{"stub":true}', { name: sameName });
  assert.equal(previewCalls, 3);
  assert.equal(fileInput.value, "");
  assert.equal(previewBox.hidden, true);
  assert.match(feedback.textContent, /Unexpected response/);

  // 6. Incomplete preview object without counts.
  ui.selectFile('{"stub":true}', { name: sameName });
  assert.equal(previewCalls, 4);
  assert.equal(fileInput.value, "");
  assert.equal(previewBox.hidden, true);
  assert.match(feedback.textContent, /incomplete preview/i);

  // 7. Re-selecting the exact same filename now succeeds and keeps value while previewed.
  ui.selectFile('{"stub":true}', { name: sameName });
  assert.equal(previewCalls, 5);
  assert.equal(previewBox.hidden, false);
  assert.equal(fileInput.value, `C:\\fakepath\\${sameName}`);
  assert.equal(
    document.getElementById("preview-finances-count").textContent,
    "3",
  );
});
