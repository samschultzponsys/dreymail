// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The only things the loaded web app can ask of the desktop app (window.dreymailDesktop).
// Modified by samschultzponsys, 2026-12-22: the files copied in the file manager, for pasting as attachments.
// Modified by samschultzponsys, 2026-12-22: where downloaded files go (straight into a folder, or asked).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const info = ipcRenderer.sendSync('dreymail:info');

contextBridge.exposeInMainWorld('dreymailDesktop', {
  version: info.version,
  installKind: info.installKind,
  notify: (n) => {
    if (!n || typeof n !== 'object') return;
    const s = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    ipcRenderer.send('dreymail:notify', {
      title: s(n.title, 200),
      body: s(n.body, 1000),
      tag: s(n.tag, 200),
      url: s(n.url, 2000),
      icon: s(n.icon, 200000),
    });
  },
  onOpen: (cb) => {
    ipcRenderer.removeAllListeners('dreymail:open');
    ipcRenderer.on('dreymail:open', (_e, url) => cb(String(url)));
  },
  checkForUpdates: () => ipcRenderer.send('dreymail:check-updates'),
  /** Minimizing hides the window to the tray (as it was when the page loaded; kept by the app). */
  minimizeToTray: !!info.minimizeToTray,
  setMinimizeToTray: (on) => ipcRenderer.send('dreymail:minimize-to-tray', !!on),
  changeServer: () => ipcRenderer.send('dreymail:change-server'),
  /** The files now copied in the file manager (26.12.44): [{ name, type, data }]. */
  clipboardFiles: () => ipcRenderer.invoke('dreymail:clipboard-files'),
  /** Where downloaded files go (26.12.48): { ask, folder, isDefault, writable }, as when the page loaded. */
  downloads: info.downloads ?? null,
  /** Changes it: { ask } or { reset: true } (back to the Downloads folder); resolves to the new settings. */
  setDownloads: (change) => ipcRenderer.invoke('dreymail:downloads', change && typeof change === 'object' ? { ask: typeof change.ask === 'boolean' ? change.ask : undefined, reset: change.reset === true } : null),
  /** Asks for a folder; resolves to the new settings. */
  chooseDownloadFolder: () => ipcRenderer.invoke('dreymail:downloads-choose'),
  openDownloadFolder: () => ipcRenderer.send('dreymail:downloads-open'),
});
