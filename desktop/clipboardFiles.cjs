// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Files copied in the file manager, pasted into a message (26.12.44). The web page only sees their
// paths as text, so the desktop app reads them: only the files now on the clipboard, regular files,
// at most 20 and 100 MB together.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

const MAX_FILES = 20;
const MAX_BYTES = 100 * 1024 * 1024;

const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', jxl: 'image/jxl', svg: 'image/svg+xml', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', html: 'text/html', htm: 'text/html', md: 'text/markdown', json: 'application/json', xml: 'application/xml', ics: 'text/calendar', eml: 'message/rfc822',
  zip: 'application/zip', gz: 'application/gzip', '7z': 'application/x-7z-compressed', tar: 'application/x-tar',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
};

function typeOf(file) {
  return TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
}

/** Paths from clipboard text: file:// addresses (uri-list, GNOME's "copy"/"cut" list) or absolute paths. */
function pathsFromText(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\0/g, '').trim();
    if (!line || line.startsWith('#') || line === 'copy' || line === 'cut') continue;
    if (/^file:\/\//i.test(line)) {
      try {
        out.push(fileURLToPath(line));
      } catch {
        /* not a local file */
      }
    } else if (path.isAbsolute(line)) out.push(line);
  }
  return [...new Set(out)];
}

/** What the clipboard says was copied, from whichever format this system's file manager uses. */
function clipboardPaths(clipboard) {
  const tries = [
    () => clipboard.read('x-special/gnome-copied-files'),
    () => clipboard.read('text/uri-list'),
    () => clipboard.read('public.file-url'),
    () => clipboard.read('NSFilenamesPboardType').match(/<string>([^<]+)<\/string>/g)?.map((s) => s.replace(/<\/?string>/g, '')).join('\n') ?? '',
    () => clipboard.readBuffer('FileNameW').toString('utf16le'),
    () => clipboard.readText(),
  ];
  for (const t of tries) {
    let text = '';
    try {
      text = t() || '';
    } catch {
      continue;
    }
    const paths = pathsFromText(text);
    if (paths.length) return paths;
  }
  return [];
}

/** The copied files' contents (regular files only, within the limits). */
function readFiles(paths, fsImpl = fs) {
  const out = [];
  let total = 0;
  for (const p of paths.slice(0, MAX_FILES)) {
    let st;
    try {
      st = fsImpl.statSync(p);
    } catch {
      continue;
    }
    if (!st.isFile() || total + st.size > MAX_BYTES) continue;
    total += st.size;
    out.push({ name: path.basename(p), type: typeOf(p), data: fsImpl.readFileSync(p) });
  }
  return out;
}

function readClipboardFiles(clipboard) {
  return readFiles(clipboardPaths(clipboard));
}

module.exports = { pathsFromText, clipboardPaths, readFiles, readClipboardFiles, typeOf };
