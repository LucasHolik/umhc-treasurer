// google-apps-script/Backup.gs
//
// Thin top-level entry points for the bound-script Backup and restore menu,
// sidebar host, and google.script.run callbacks. No public JSONP actions are
// exposed in Code.gs, and all SpreadsheetApp access stays in Service_Sheet.gs
// (D-027).

function onOpen() {
  Service_Sheet.mountBackupMenu("openBackupSidebar");
}

function openBackupSidebar() {
  Service_Sheet.showBackupSidebar();
}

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
