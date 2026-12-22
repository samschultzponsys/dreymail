// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Where downloaded files go (26.12.48): straight into a folder (the Downloads folder unless one was
// chosen), or asked each time. Saving straight into a folder is the default.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

/** The settings as kept in the app's config: { ask, folder } ('' means the Downloads folder). */
function downloadSettings(cfg) {
  const d = cfg && typeof cfg.downloads === 'object' && cfg.downloads ? cfg.downloads : {};
  return { ask: d.ask === true, folder: typeof d.folder === 'string' ? d.folder : '' };
}

function writableDir(dir) {
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The folder files go into: the chosen one if it is still there and can be written to, else the
 * Downloads folder; null if neither can be written to (then the app asks where to save).
 */
function targetFolder(settings, downloadsDir, canWrite = writableDir) {
  if (settings.folder && path.isAbsolute(settings.folder) && canWrite(settings.folder)) return settings.folder;
  return downloadsDir && canWrite(downloadsDir) ? downloadsDir : null;
}

/** A file name safe on every system: no folders, no characters Windows refuses, not empty. */
function safeName(name) {
  const base = path.basename(String(name || '').replace(/\\/g, '/'));
  const clean = base
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/[. ]+$/, '')
    .trim();
  return clean && clean !== '.' && clean !== '..' ? clean.slice(0, 200) : 'download';
}

/** A path in `dir` for `name` that doesn't overwrite a file: "name.pdf", then "name (1).pdf" … */
function uniquePath(dir, name, exists = fs.existsSync) {
  const safe = safeName(name);
  const ext = path.extname(safe);
  const stem = ext ? safe.slice(0, -ext.length) : safe;
  let candidate = path.join(dir, safe);
  for (let n = 1; exists(candidate) && n < 10000; n++) candidate = path.join(dir, `${stem} (${n})${ext}`);
  return candidate;
}

module.exports = { downloadSettings, targetFolder, safeName, uniquePath, writableDir };
