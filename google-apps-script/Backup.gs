// google-apps-script/Backup.gs
//
// Thin top-level entry points invoked from the spreadsheet Backup and restore
// sidebar via google.script.run. No public JSONP actions are exposed in
// Code.gs, and all SpreadsheetApp access stays in Service_Sheet.gs (D-027).

function getBackupStatus() {
  return Service_Backup.getStatus();
}

function previewBackupRestore(jsonText) {
  return Service_Backup.previewRestore(jsonText);
}

function downloadBackup() {
  return Service_Backup.exportBackup();
}

function applyBackupRestore(jsonText, confirmation) {
  return Service_Backup.restoreBackup(jsonText, confirmation);
}
