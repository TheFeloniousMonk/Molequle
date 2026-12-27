// The data folder is created once, when the server starts, and never again
// while it runs. If it goes missing, the project folder was most likely moved
// or renamed: creating it again would start a second, nearly empty data folder
// at the old path, and the world's saves would go there unnoticed.

const fs = require('fs');
const path = require('path');

const missing = new Set();   // folders already reported as missing

/** Log a failed write. A missing folder is explained once, not on every retry. */
function reportSaveError(what, filePath, err) {
  const dir = path.dirname(filePath);
  if (err.code !== 'ENOENT' || fs.existsSync(dir)) {
    console.warn(`${what} save error:`, err.message);
    return;
  }
  if (missing.has(dir)) return;
  missing.add(dir);
  console.error(
    `NOT SAVING: the data folder is gone: ${dir}\n` +
    '  Was the Molequle folder moved or renamed while the server was running?\n' +
    '  Put it back at that path and saving continues. If you stop the server first,\n' +
    '  whatever happened since the last save is lost.'
  );
}

/** Call after a successful write: says so if the folder had been missing. */
function reportSaved(filePath) {
  const dir = path.dirname(filePath);
  if (missing.delete(dir)) console.log(`Saving again: the data folder is back at ${dir}`);
}

module.exports = { reportSaveError, reportSaved };
