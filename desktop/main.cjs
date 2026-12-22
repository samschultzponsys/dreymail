// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// DreyMail desktop app: your DreyMail server in its own window, with native notifications in each
// account's colour, a tray icon that keeps it running in the background, and update checks that
// know how this copy was installed (flatpak, deb, rpm or the Windows installer).
// Modified by samschultzponsys, 2026-11-30: deb and rpm installs update in one click (password through pkexec, then a restart).
// Modified by samschultzponsys, 2026-12-01: the flatpak updates in one click too (installed on the host through flatpak-spawn).
// Modified by samschultzponsys, 2026-12-03: a right-click menu (copy, paste, links, pictures, spelling).
// Modified by samschultzponsys, 2026-12-14: an update is offered once its file is attached; checks every 6 hours.
// Modified by samschultzponsys, 2026-12-14: "Run on this computer": the app runs DreyMail's server itself.
// Modified by samschultzponsys, 2026-12-14: its own page when the server can't be reached (no proxy error pages), retrying by itself.
// Modified by samschultzponsys, 2026-12-15: finds other copies of DreyMail left by earlier installs and offers to remove them.
// Modified by samschultzponsys, 2026-12-22: files copied in the file manager can be pasted into a message as attachments.
// Modified by samschultzponsys, 2026-12-22: downloads go straight into the Downloads folder (or a chosen one) unless set to ask.
'use strict';

const { app, BrowserWindow, Menu, Notification, Tray, clipboard, dialog, ipcMain, nativeImage, net, session, shell } = require('electron');
const { execFile, spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const update = require('./update.cjs');
const copies = require('./copies.cjs');
const { contextMenuTemplate } = require('./contextMenu.cjs');
const notify = require('./notify.cjs');
const dbus = require('./dbus.cjs');
const { LocalServer } = require('./localServer.cjs');
const { readClipboardFiles } = require('./clipboardFiles.cjs');
const downloads = require('./downloads.cjs');

const APP_ID = 'io.github.samschultzponsys.dreymail';
const SOURCE_URL = 'https://github.com/samschultzponsys/dreymail';
const ICON = path.join(__dirname, 'build', 'icon.png');

if (!app.requestSingleInstanceLock()) app.exit(0);
app.setAppUserModelId(APP_ID);

// dreymail://open?path=/… links ("Open this page in the app" on the web) open that page of the
// configured server here. Only paths: a link can never point the app at another site.
const LINK_SCHEME = 'dreymail';
if (process.defaultApp) {
  if (process.argv.length >= 2) app.setAsDefaultProtocolClient(LINK_SCHEME, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(LINK_SCHEME);
}
/** The server path a dreymail:// link in these arguments asks for, or null. */
function linkPath(argv) {
  const link = argv.find((a) => typeof a === 'string' && a.toLowerCase().startsWith(`${LINK_SCHEME}://`));
  if (!link) return null;
  try {
    const p = new URL(link).searchParams.get('path') || '/';
    return p.startsWith('/') && !p.startsWith('//') ? p : '/';
  } catch {
    return '/';
  }
}
function openLink(p) {
  focusWindow();
  const origin = serverOrigin();
  if (!win) return;
  if (localMode() && !local?.origin) {
    // Still starting: the page opens once it's signed in.
    startAfterSignIn = p;
    if (!local?.starting) showServer();
  }
  else if (origin) void win.loadURL(origin + p);
}

// ---- settings (server address) ----------------------------------------------------------------

const configFile = () => path.join(app.getPath('userData'), 'config.json');
function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configFile(), 'utf8'));
  } catch {
    return {};
  }
}
function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify(cfg, null, 2));
}
/** "Run on this computer" (26.12.17): DreyMail's server runs inside the app, nothing to connect to. */
const localMode = () => readConfig().mode === 'local';
let local = null;
function localServer() {
  local ??= new LocalServer({
    // Packaged: resources/server (electron-builder extraResources); from the source: desktop/server.
    serverDir: app.isPackaged ? path.join(process.resourcesPath, 'server') : path.join(__dirname, 'server'),
    dataDir: path.join(app.getPath('userData'), 'server'),
    savedPort: readConfig().localPort,
    onPort: (port) => writeConfig({ ...readConfig(), localPort: port }),
    onCrash: (detail) => {
      if (!win) return;
      void dialog
        .showMessageBox(win, { type: 'error', message: "DreyMail's mail engine keeps stopping", detail, buttons: ['Start it again', 'Show the log'] })
        .then(({ response }) => (response === 0 ? showServer() : void shell.openPath(local.logFile)));
    },
  });
  return local;
}
const serverUrl = () => {
  const cfg = readConfig();
  if (cfg.mode === 'local') return cfg.localPort ? `http://127.0.0.1:${cfg.localPort}` : null;
  return cfg.serverUrl || null;
};
const serverOrigin = () => {
  const u = serverUrl();
  return u ? new URL(u).origin : null;
};
const isServerPage = (url) => {
  try {
    return new URL(url).origin === serverOrigin();
  } catch {
    return false;
  }
};

// ---- how this copy was installed --------------------------------------------------------------

const installKind = update.detectInstall(process.platform, process.execPath, {
  env: (name) => process.env[name],
  exists: (p) => fs.existsSync(p),
  owns: (tool, p) => {
    const args = tool === 'dpkg' ? ['-S', p] : ['-qf', p];
    try {
      return spawnSync(tool, args, { timeout: 3000, stdio: 'ignore' }).status === 0;
    } catch {
      return false;
    }
  },
});

// ---- window -------------------------------------------------------------------------------------

let win = null;
let tray = null;
let quitting = false;
/** When the window last lost focus: clicking the tray icon takes focus away first (Windows). */
let lastBlur = 0;

/** Minimize to the tray: minimizing hides the window (and its taskbar button) until the tray brings it back. */
const minimizeToTray = () => readConfig().minimizeToTray !== false;
function setMinimizeToTray(on) {
  writeConfig({ ...readConfig(), minimizeToTray: !!on });
  refreshTrayMenu();
  Menu.setApplicationMenu(buildMenu());
}

function showSetup() {
  const icon = nativeImage.createFromPath(ICON).resize({ width: 128 }).toDataURL();
  const cfg = readConfig();
  void win.loadFile(path.join(__dirname, 'setup.html'), {
    query: { icon, current: cfg.serverUrl || '', mode: cfg.mode === 'local' ? 'local' : cfg.serverUrl ? 'server' : '' },
  });
}

function showServer(startPath) {
  const local = localMode();
  const url = local ? null : serverUrl();
  if (!local && !url) return showSetup();
  // A loading screen at once (13.8); it stays up until the server's page arrives and replaces it.
  const icon = nativeImage.createFromPath(ICON).resize({ width: 192 }).toDataURL();
  const loading = win
    .loadFile(path.join(__dirname, 'loading.html'))
    .then(() => win.webContents.executeJavaScript(`document.getElementById('icon').src = ${JSON.stringify(icon)}`).catch(() => {}))
    .catch(() => {});
  if (!local) return void loading.finally(() => void win.loadURL(startPath ? new URL(url).origin + startPath : url));
  void Promise.all([loading, localServer().start()])
    .then(() => {
      if (startPath && startPath !== '/') startAfterSignIn = startPath;
      return win.loadURL(localServer().signInUrl());
    })
    .catch((err) => {
      void dialog
        .showMessageBox(win, {
          type: 'error',
          message: "DreyMail's mail engine didn't start",
          detail: err.message,
          buttons: ['Try again', 'Show the log', 'Connect to a server instead…'],
        })
        .then(({ response }) => {
          if (response === 0) showServer(startPath);
          else if (response === 1) void shell.openPath(localServer().logFile);
          else showSetup();
        });
    });
}
/** Answers from a reverse proxy or CDN with nothing behind it: DreyMail itself never sends these as pages. */
const gatewayStatus = (code) => code === 502 || code === 503 || code === 504 || (code >= 520 && code <= 530);

/**
 * The server can't be reached (26.12.18): DreyMail's own page instead of an error page (or the
 * reverse proxy's "502 Bad Gateway"). It counts down, then asks here to try again; a server that
 * answers is loaded, one that doesn't brings this page back with a longer wait.
 */
function showUnreachable(detail, attempt = 0) {
  const icon = nativeImage.createFromPath(ICON).resize({ width: 128 }).toDataURL();
  const server = serverUrl() || '';
  void win.loadFile(path.join(__dirname, 'unreachable.html'), { query: { icon, server, detail: detail || '', attempt: String(attempt) } });
}

/** Whether DreyMail (not only a proxy in front of it) answers at the configured address. */
async function serverAnswers() {
  const origin = serverOrigin();
  if (!origin) return { ok: false, detail: 'No server address is set.' };
  try {
    const res = await net.fetch(`${origin}/auth/methods`, { signal: AbortSignal.timeout(10_000), bypassCustomProtocolHandlers: true });
    if (gatewayStatus(res.status)) return { ok: false, detail: `The server in front of DreyMail answered ${res.status} (DreyMail isn't running behind it).` };
    return { ok: true };
  } catch (err) {
    return { ok: false, detail: err.name === 'TimeoutError' ? 'No answer within 10 seconds.' : err.message };
  }
}

/** A page to open once the on-device sign-in has landed on the inbox (a dreymail:// link). */
let startAfterSignIn = null;

/** The local server's sign-in page means the session ended (or "Sign out"): sign in again by itself. */
function onLocalPage(url) {
  if (!localMode() || !isServerPage(url)) return;
  const p = new URL(url).pathname.replace(/\/+$/, '');
  if (p === '/login') {
    void win.loadURL(localServer().signInUrl());
  } else if (startAfterSignIn && p === '') {
    const next = startAfterSignIn;
    startAfterSignIn = null;
    void win.loadURL(serverOrigin() + next);
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 500,
    title: 'DreyMail',
    icon: ICON,
    backgroundColor: '#141517',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
      // A mail app in the tray must keep hearing about new mail: no slowing down while hidden.
      backgroundThrottling: false,
    },
  });

  // Only the server's own pages and the setup page load here; everything else opens in the browser.
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('dreymail-setup://')) {
      e.preventDefault();
      const target = new URL(url);
      if (target.hostname === 'retry') {
        const attempt = Number(target.searchParams.get('attempt')) || 0;
        void serverAnswers().then((r) => (r.ok ? showServer() : showUnreachable(r.detail, attempt)));
        return;
      }
      if (target.hostname === 'setup') return void showSetup();
      if (target.hostname === 'local') {
        writeConfig({ ...readConfig(), mode: 'local' });
        showServer();
        return;
      }
      const chosen = target.searchParams.get('url');
      if (chosen) {
        writeConfig({ ...readConfig(), mode: 'server', serverUrl: chosen });
        // Connected to a server: the one on this computer isn't needed (its mail stays for later).
        void local?.stop();
        showServer();
      }
      return;
    }
    // The window itself only navigates for the app and its sign-in (an OIDC provider and back);
    // links in mail open as new windows, which go to the browser (setWindowOpenHandler). The
    // bridge answers the server's own pages only, never the provider's.
    if (/^https?:/i.test(url)) return;
    e.preventDefault();
    openExternal(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isServerPage(url)) void win.loadURL(url);
    else openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('context-menu', (_e, params) => showContextMenu(params));
  win.webContents.on('did-navigate', (_e, url, code) => {
    // The reverse proxy's error page (DreyMail is down behind it), with no copy of the app kept here
    // to open instead (the app's service worker opens that copy when there is one).
    if (!localMode() && isServerPage(url) && gatewayStatus(code)) return void showUnreachable(`The server in front of DreyMail answered ${code}.`);
    onLocalPage(url);
  });
  win.webContents.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (isMainFrame) onLocalPage(url);
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3: aborted (e.g. a redirect)
    // On this computer: the engine stopped; it starts again by itself, then the page comes back.
    if (localMode() && isServerPage(url) && !local?.child) return void setTimeout(() => showServer(), 3000);
    // The server's own pages get DreyMail's page with Try again; anything else (a sign-in provider)
    // keeps the message box.
    if (isServerPage(url)) return void showUnreachable(desc);
    void dialog
      .showMessageBox(win, {
        type: 'error',
        message: `Couldn't reach ${url}`,
        detail: `${desc}. Check your connection.`,
        buttons: ['Try again', 'Change server…'],
      })
      .then(({ response }) => (response === 0 ? showServer() : showSetup()));
  });

  // The mouse's back button (Windows) goes back too.
  win.on('app-command', (_e, cmd) => {
    if (cmd === 'browser-backward') goBack();
  });
  win.on('blur', () => {
    lastBlur = Date.now();
  });
  win.on('minimize', () => {
    if (tray && minimizeToTray()) win.hide();
  });
  win.on('close', (e) => {
    // With a tray icon, closing keeps DreyMail running so notifications keep coming.
    if (tray && !quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  showServer();
}

/** The right-click menu (26.12.8; built in contextMenu.cjs). The page's own menus take the click first. */
function showContextMenu(params) {
  const wc = win.webContents;
  const items = contextMenuTemplate(params, {
    replaceMisspelling: (w) => wc.replaceMisspelling(w),
    addToDictionary: (w) => wc.session.addWordToSpellCheckerDictionary(w),
    openLink: (url) => openExternal(url),
    copyText: (t) => clipboard.writeText(t),
    copyImage: (x, y) => wc.copyImageAt(x, y),
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    goBack: () => wc.navigationHistory.goBack(),
    goForward: () => wc.navigationHistory.goForward(),
    reload: () => wc.reload(),
  });
  if (items.length) Menu.buildFromTemplate(items).popup({ window: win, frame: params.frame ?? undefined });
}

function openExternal(url) {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
}

function goBack() {
  const history = win?.webContents.navigationHistory;
  if (history?.canGoBack()) history.goBack();
  else if (win) showServer();
}

function focusWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** The tray icon flips the window: in front → to the tray; hidden, minimized or behind others → in front. */
function toggleWindow() {
  if (!win) return;
  const inFront = win.isVisible() && !win.isMinimized() && (win.isFocused() || Date.now() - lastBlur < 400);
  if (inFront) win.hide();
  else focusWindow();
}

// ---- notifications ------------------------------------------------------------------------------

const shownNotifications = new Map();

ipcMain.on('dreymail:info', (e) => {
  e.returnValue = { version: update.displayVersion(app.getVersion()), installKind, minimizeToTray: minimizeToTray(), downloads: downloadInfo() };
});

// ---- downloads (26.12.48) ---------------------------------------------------------------------
// Files go straight into the Downloads folder (or the folder chosen in Settings), named so nothing
// is overwritten; or, if set so (or the folder can't be written to), the app asks where to save.

function downloadInfo() {
  const s = downloads.downloadSettings(readConfig());
  const downloadsDir = app.getPath('downloads');
  return { ask: s.ask, folder: s.folder || downloadsDir, isDefault: !s.folder, writable: downloads.targetFolder(s, downloadsDir) !== null };
}
function setDownloadSettings(change) {
  const cfg = readConfig();
  writeConfig({ ...cfg, downloads: { ...downloads.downloadSettings(cfg), ...change } });
  return downloadInfo();
}
function onDownload(_e, item) {
  const s = downloads.downloadSettings(readConfig());
  const folder = downloads.targetFolder(s, app.getPath('downloads'));
  if (!s.ask && folder) {
    item.setSavePath(downloads.uniquePath(folder, item.getFilename()));
    return;
  }
  // Asked: the dialog opens in the chosen folder.
  item.setSaveDialogOptions({ defaultPath: path.join(folder ?? app.getPath('downloads'), downloads.safeName(item.getFilename())) });
}

ipcMain.handle('dreymail:downloads', (e, change) => {
  if (!isServerPage(e.senderFrame.url)) return null;
  if (change && typeof change === 'object' && typeof change.ask === 'boolean') return setDownloadSettings({ ask: change.ask });
  if (change && change.reset === true) return setDownloadSettings({ folder: '' });
  return downloadInfo();
});
ipcMain.handle('dreymail:downloads-choose', async (e) => {
  if (!isServerPage(e.senderFrame.url)) return null;
  const r = await dialog.showOpenDialog(win, { title: 'Save downloaded files in', defaultPath: downloadInfo().folder, properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return downloadInfo();
  return setDownloadSettings({ folder: r.filePaths[0] });
});
ipcMain.on('dreymail:downloads-open', (e) => {
  if (!isServerPage(e.senderFrame.url)) return;
  const folder = downloads.targetFolder(downloads.downloadSettings(readConfig()), app.getPath('downloads'));
  if (folder) void shell.openPath(folder);
});

ipcMain.on('dreymail:minimize-to-tray', (e, on) => {
  if (isServerPage(e.senderFrame.url)) setMinimizeToTray(on);
});

// Flatpak: straight to the desktop's notification service. Electron's own notifications only
// showed there while the window was in front (KDE Plasma dropped the rest). First over our own
// long-lived D-Bus connection, which also hears clicks (KDE Plasma sends a click only to the
// connection that showed the notification); if that can't be had, through `gdbus` as before.
const busNotifier =
  installKind === 'flatpak' ? dbus.createBusNotifier({ appName: 'DreyMail', desktopEntry: APP_ID, log: (m) => notifyLog({ error: m }) }) : null;
const directNotifier =
  installKind === 'flatpak'
    ? notify.createNotifier({ execFile, spawn, appName: 'DreyMail', desktopEntry: APP_ID, log: (m) => notifyLog({ error: m }) })
    : null;

function notifyLog(entry) {
  // Troubleshooting: DREYMAIL_NOTIFY_LOG=/path/file records each notification (title, body, colour icon or not, how it was shown).
  if (process.env.DREYMAIL_NOTIFY_LOG) {
    try {
      fs.appendFileSync(process.env.DREYMAIL_NOTIFY_LOG, JSON.stringify(entry) + '\n');
    } catch {
      /* troubleshooting only */
    }
  }
}

/** The icon as a PNG file the desktop can read (the flatpak's own files and /tmp are invisible to it). */
function iconFile(image) {
  try {
    const png = image.toPNG();
    const dir = path.join(app.getPath('userData'), 'notification-icons');
    const file = path.join(dir, `${crypto.createHash('sha256').update(png).digest('hex').slice(0, 32)}.png`);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, png);
    }
    return file;
  } catch {
    return '';
  }
}

ipcMain.on('dreymail:notify', (e, n) => {
  if (!isServerPage(e.senderFrame.url)) return;
  const colourIcon = /^data:image\/(png|jpeg);base64,/.test(n.icon);
  const icon = colourIcon ? nativeImage.createFromDataURL(n.icon) : nativeImage.createFromPath(ICON);
  const open = () => {
    focusWindow();
    win?.webContents.send('dreymail:open', n.url);
  };
  const viaElectron = () => {
    if (!Notification.isSupported()) return;
    shownNotifications.get(n.tag)?.close();
    const note = new Notification({ title: n.title || 'DreyMail', body: n.body, icon });
    note.on('click', open);
    note.on('close', () => shownNotifications.delete(n.tag));
    shownNotifications.set(n.tag, note);
    note.show();
  };
  const entry = { title: n.title, body: n.body, tag: n.tag, url: n.url, colourIcon, focused: !!win?.isFocused(), visible: !!win?.isVisible() };
  if (!directNotifier) {
    notifyLog({ ...entry, via: 'electron' });
    viaElectron();
    return;
  }
  const shown = { tag: n.tag, title: n.title || 'DreyMail', body: n.body, iconPath: iconFile(icon.isEmpty() ? nativeImage.createFromPath(ICON) : icon), onClick: open };
  void (async () => {
    if (busNotifier && (await busNotifier.show(shown))) return notifyLog({ ...entry, via: 'dbus' });
    if (await directNotifier.show(shown)) return notifyLog({ ...entry, via: 'gdbus (dbus failed)' });
    notifyLog({ ...entry, via: 'electron (dbus and gdbus failed)' });
    viaElectron();
  })();
});

// Files copied in the file manager, pasted into a message (26.12.44): only what is on the clipboard.
ipcMain.handle('dreymail:clipboard-files', (e) => {
  if (!isServerPage(e.senderFrame.url)) return [];
  try {
    return readClipboardFiles(clipboard);
  } catch {
    return [];
  }
});

ipcMain.on('dreymail:change-server', (e) => {
  if (isServerPage(e.senderFrame.url)) showSetup();
});

ipcMain.on('dreymail:check-updates', (e) => {
  if (isServerPage(e.senderFrame.url)) void checkForUpdates(true);
});

// ---- updates ------------------------------------------------------------------------------------

let updateTimer = null;
/** Check again later (one check waiting at a time). */
function scheduleUpdateCheck(ms) {
  if (updateTimer) clearTimeout(updateTimer);
  updateTimer = setTimeout(() => {
    updateTimer = null;
    void checkForUpdates(false);
  }, ms);
}

async function checkForUpdates(manual) {
  const latest = await update.fetchLatest();
  const current = update.displayVersion(app.getVersion());
  if (!latest) {
    if (manual) void dialog.showMessageBox(win, { type: 'warning', message: "Couldn't check for updates", detail: 'GitHub could not be reached. Try again later.' });
    return;
  }
  const version = update.displayVersion(latest.tag_name);
  if (!update.isNewer(latest.tag_name, app.getVersion())) {
    if (manual) void dialog.showMessageBox(win, { type: 'info', message: `DreyMail ${current} is up to date.`, detail: `Installed as: ${installKind}.` });
    return;
  }
  // Published but this install's file not attached yet (it's still being built): offering it now
  // could only give a command for a file that isn't there. Look again in a few minutes (26.12.17).
  if (!update.packageReady(latest, installKind, process.arch)) {
    scheduleUpdateCheck(10 * 60_000);
    if (manual) {
      void dialog.showMessageBox(win, {
        type: 'info',
        message: `DreyMail ${version} is on its way`,
        detail: `It was just released and its ${installKind} file is still being built (usually 10 to 20 minutes). DreyMail looks again by itself and offers it once it's ready.`,
      });
    }
    return;
  }
  const how = update.upgradeInstructions(installKind, latest.tag_name, process.arch);
  const url = update.downloadUrl(latest, installKind, process.arch);
  const detail = [
    `You have ${current} (${installKind}).`,
    '',
    how.text,
    ...(how.command ? ['', how.command] : []),
    ...(how.fallback ? ['', how.fallback.text, '', how.fallback.command] : []),
  ].join('\n');

  if (installKind === 'windows') {
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      message: `DreyMail ${version} is available`,
      detail,
      buttons: ['Download and install', 'Release notes', 'Later'],
      defaultId: 0,
      cancelId: 2,
    });
    if (response === 0) await installWindowsUpdate(url, update.assetName('windows', latest.tag_name, process.arch));
    if (response === 1) openExternal(latest.html_url || update.RELEASES_PAGE);
    return;
  }

  // deb and rpm (26.11.7) and the flatpak (26.12.2): download, install (deb/rpm ask for the
  // password through pkexec), restart. Like Windows, no terminal; the command stays as the fallback.
  const asset = update.installAsset(latest, installKind, process.arch);
  if (asset && canSelfInstall()) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      message: `DreyMail ${version} is available`,
      detail:
        installKind === 'flatpak'
          ? `You have ${current}.\n\nDreyMail downloads the update, installs it over this one and restarts. Your settings stay.`
          : `You have ${current}.\n\nDreyMail downloads the update, asks for your password to install it, and restarts. Your settings stay.`,
      buttons: ['Install update', 'Copy command instead', 'Release notes', 'Later'],
      defaultId: 0,
      cancelId: 3,
    });
    if (response === 0) await installLinuxUpdate(asset, version, how);
    if (response === 1) {
      clipboard.writeText(how.command);
      // The flatpak's command downloads by itself; the deb and rpm need the file first.
      if (installKind !== 'flatpak') openExternal(url);
    }
    if (response === 2) openExternal(latest.html_url || update.RELEASES_PAGE);
    return;
  }

  // Flatpak: one command does it all (copied), or download by hand and copy the shorter command.
  if (how.fallback) {
    const buttons = ['Copy command', 'Download instead', 'Release notes', 'Later'];
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      message: `DreyMail ${version} is available`,
      detail: `${detail}\n\n"Copy command" puts the first command on your clipboard; paste it into a terminal. "Download instead" opens the download and copies the second one.`,
      buttons,
      defaultId: 0,
      cancelId: 3,
    });
    if (response === 0) clipboard.writeText(how.command);
    if (response === 1) {
      clipboard.writeText(how.fallback.command);
      openExternal(url);
    }
    if (response === 2) openExternal(latest.html_url || update.RELEASES_PAGE);
    return;
  }

  const buttons = how.command ? ['Download and copy command', 'Release notes', 'Later'] : ['Open release page', 'Later'];
  const { response } = await dialog.showMessageBox(win, {
    type: 'info',
    message: `DreyMail ${version} is available`,
    detail: how.command ? `${detail}\n\n"Download and copy command" opens the download and puts the command on your clipboard.` : detail,
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1,
  });
  if (response === 0) {
    if (how.command) clipboard.writeText(how.command);
    openExternal(how.command ? url : latest.html_url || update.RELEASES_PAGE);
  } else if (response === 1 && how.command) {
    openExternal(latest.html_url || update.RELEASES_PAGE);
  }
}

/** The root helper the deb and rpm install, run through pkexec (polkit asks for the password). */
const UPDATE_HELPER = path.join(process.resourcesPath || '', 'dreymail-update-helper');
function canSelfInstall() {
  // The flatpak installs its update on the host through flatpak-spawn (permission
  // --talk-name=org.freedesktop.Flatpak, 26.12.2); no password, it's your own (--user) install.
  if (installKind === 'flatpak') return fs.existsSync('/usr/bin/flatpak-spawn');
  if (installKind !== 'deb' && installKind !== 'rpm') return false;
  try {
    fs.accessSync(UPDATE_HELPER, fs.constants.X_OK);
  } catch {
    return false;
  }
  return ['/usr/bin/pkexec', '/bin/pkexec'].some((p) => fs.existsSync(p));
}

/** Whether this flatpak is installed for the user (the usual) or system-wide, from /.flatpak-info. */
function flatpakScope() {
  try {
    const info = fs.readFileSync('/.flatpak-info', 'utf8');
    const appPath = /^app-path=(.*)$/m.exec(info)?.[1] ?? '';
    return appPath && !appPath.includes('/.local/share/flatpak/') ? '--system' : '--user';
  } catch {
    return '--user';
  }
}

let installing = false;
async function installLinuxUpdate(asset, version, how) {
  if (installing) return;
  installing = true;
  // The flatpak's /tmp is its own; its cache folder (~/.var/app/…/cache) is the same path outside.
  const base = installKind === 'flatpak' ? process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.var', 'app', APP_ID, 'cache') : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, 'dreymail-update-'));
  const file = path.join(dir, asset.name);
  const fallback = !how.command
    ? ''
    : installKind === 'flatpak'
      ? `\n\nYou can also install it yourself: run this in a terminal\n${how.command}`
      : `\n\nYou can also install it yourself: download ${asset.name} and run\n${how.command}`;
  try {
    win?.setProgressBar(2); // indeterminate while downloading
    const res = await fetch(asset.url);
    if (!res.ok) throw new Error(`The download failed (HTTP ${res.status}).`);
    const data = Buffer.from(await res.arrayBuffer());
    if (crypto.createHash('sha256').update(data).digest('hex') !== asset.sha256) throw new Error("The download doesn't match the release's checksum. Nothing was installed.");
    fs.writeFileSync(file, data, { mode: 0o644 });
    win?.setProgressBar(-1);
    const run = (cmd, args) =>
      new Promise((resolve) => {
        execFile(cmd, args, { timeout: 15 * 60_000 }, (err, stdout, stderr) =>
          resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(stderr || stdout || (err && err.message) || '').trim() }),
        );
      });
    if (installKind === 'flatpak') {
      const result = await run('flatpak-spawn', ['--host', 'flatpak', 'install', flatpakScope(), '--reinstall', '-y', '--noninteractive', file]);
      if (result.code !== 0)
        throw new Error(
          /org\.freedesktop\.Flatpak|not allowed|Portal call failed|ServiceUnknown/i.test(result.out)
            ? 'This copy of DreyMail may not install updates by itself yet (that arrived in 26.12.2). Install this update with the command once; later ones install with a click.'
            : result.out || 'The update could not be installed.',
        );
      fs.rmSync(dir, { recursive: true, force: true });
      await dialog.showMessageBox(win, { type: 'info', message: `DreyMail ${version} is installed`, detail: 'DreyMail restarts now.', buttons: ['Restart'] });
      // The new version starts from outside once this one has closed.
      await run('flatpak-spawn', ['--host', 'setsid', '-f', 'sh', '-c', `sleep 2; exec flatpak run ${APP_ID} >/dev/null 2>&1`]);
      quitting = true;
      app.exit(0);
      return;
    }
    const result = await run('pkexec', [UPDATE_HELPER, file, asset.sha256]);
    // 126: the password prompt was dismissed; 127: not authorized.
    if (result.code === 126 || result.code === 127) return;
    if (result.code !== 0) throw new Error(result.out || 'The update could not be installed.');
    fs.rmSync(dir, { recursive: true, force: true });
    await dialog.showMessageBox(win, { type: 'info', message: `DreyMail ${version} is installed`, detail: 'DreyMail restarts now.', buttons: ['Restart'] });
    quitting = true;
    app.relaunch();
    app.exit(0);
  } catch (err) {
    void dialog.showMessageBox(win, { type: 'error', message: "Couldn't install the update", detail: `${err.message}${fallback}` });
  } finally {
    win?.setProgressBar(-1);
    installing = false;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function installWindowsUpdate(url, fileName) {
  try {
    const res = await fetch(url);
    if (!res.ok || !fileName) throw new Error(`download failed (${res.status})`);
    const file = path.join(os.tmpdir(), fileName);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    spawn(file, [], { detached: true, stdio: 'ignore' }).unref();
    quitting = true;
    app.quit();
  } catch (err) {
    void dialog.showMessageBox(win, { type: 'error', message: "Couldn't download the update", detail: `${err.message}\n\nDownload it from ${update.RELEASES_PAGE}` });
  }
}

// ---- other copies of DreyMail (26.12.27) --------------------------------------------------------

/** Runs a command, resolving { code, out } (never rejects). */
function runCommand(cmd, args, timeout = 60_000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(stdout || '').trim() || String(stderr || (err && err.message) || '').trim() }),
    );
  });
}

async function findOtherCopies() {
  if (process.platform === 'win32') {
    const found = await copies.findWindowsCopies((cmd, args) => runCommand(cmd, args, 15_000));
    return copies.otherCopies(found, { platform: 'win32', dir: path.dirname(process.execPath) });
  }
  if (process.platform !== 'linux') return [];
  const self = copies.selfKind(installKind, installKind === 'flatpak' ? flatpakScope() : null);
  if (!self) return [];
  // From the flatpak, the host is asked (needs flatpak-spawn; 26.12.2's permission).
  if (installKind === 'flatpak' && !fs.existsSync('/usr/bin/flatpak-spawn')) return [];
  const found = await copies.findLinuxCopies((cmd, args) => runCommand(cmd, args, 15_000), installKind === 'flatpak');
  return copies.otherCopies(found, { platform: 'linux', kind: self });
}

let checkingCopies = false;
async function checkOtherCopies(manual) {
  if (checkingCopies || !win) return;
  checkingCopies = true;
  try {
    const others = await findOtherCopies();
    const signature = others.map((c) => `${c.kind}:${c.version}:${c.location || ''}`).sort().join('|');
    if (!others.length) {
      if (manual) void dialog.showMessageBox(win, { type: 'info', message: 'No other copies of DreyMail', detail: 'This is the only DreyMail installed on this computer.' });
      return;
    }
    // "Not now" is remembered for this same set of copies; asked again if it changes, or from the menu.
    if (!manual && readConfig().otherCopiesDismissed === signature) return;
    const list = others.map((c) => `• ${copies.describe(c)}`).join('\n');
    const passwords = others.some((c) => c.kind === 'rpm' || c.kind === 'deb' || c.kind === 'flatpak-system' || c.kind === 'windows-machine');
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message: others.length === 1 ? 'Another copy of DreyMail is installed' : `${others.length} other copies of DreyMail are installed`,
      detail:
        `Besides this one (${update.displayVersion(app.getVersion())}), this computer has:\n${list}\n\n` +
        'They were left by earlier installs that weren\'t upgraded in place, so DreyMail can show up more than once in your apps. ' +
        'Remove them? This copy stays, with its settings; your mail is on your server and isn\'t touched.' +
        (passwords ? '\n\nRemoving some of them asks for your password.' : ''),
      buttons: ['Remove them', 'Not now'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) {
      writeConfig({ ...readConfig(), otherCopiesDismissed: signature });
      return;
    }
    const failed = [];
    for (const c of others) {
      let cmd = process.platform === 'win32' ? copies.windowsRemoveCommand(c) : copies.linuxRemoveCommand(c.kind);
      if (!cmd) {
        failed.push(`${copies.describe(c)}: DreyMail doesn't know how to remove it`);
        continue;
      }
      if (process.platform === 'linux' && installKind === 'flatpak') cmd = ['flatpak-spawn', '--host', ...cmd];
      const result = await runCommand(cmd[0], cmd.slice(1), 10 * 60_000);
      // 126/127 from pkexec: the password prompt was dismissed or refused.
      if (result.code !== 0) failed.push(`${copies.describe(c)}: ${result.code === 126 || result.code === 127 ? 'not removed (no password given)' : result.out.split('\n').slice(-3).join(' ') || 'it could not be removed'}`);
    }
    const left = await findOtherCopies().catch(() => others);
    writeConfig({ ...readConfig(), otherCopiesDismissed: undefined });
    if (!left.length) {
      void dialog.showMessageBox(win, { type: 'info', message: 'The other copies are removed', detail: 'This is now the only DreyMail on this computer.' });
    } else {
      void dialog.showMessageBox(win, {
        type: 'warning',
        message: 'Some copies are still installed',
        detail: `${(failed.length ? failed : left.map((c) => copies.describe(c))).join('\n')}\n\nTry again from DreyMail → Remove other copies…, or remove them with your system's software manager.`,
      });
    }
  } catch (err) {
    if (manual) void dialog.showMessageBox(win, { type: 'error', message: "Couldn't look for other copies", detail: String(err && err.message ? err.message : err) });
  } finally {
    checkingCopies = false;
  }
}

// ---- menus and tray -----------------------------------------------------------------------------

function buildMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'DreyMail',
      submenu: [
        { label: 'Change server…', click: () => { focusWindow(); showSetup(); } },
        { label: 'Check for updates…', click: () => void checkForUpdates(true) },
        { label: 'Remove other copies…', click: () => void checkOtherCopies(true) },
        { label: 'Minimize to the tray', type: 'checkbox', checked: minimizeToTray(), click: (item) => setMinimizeToTray(item.checked) },
        { type: 'separator' },
        { role: 'reload' },
        // A way back if the window ever shows another site (e.g. a link that opened in place).
        { label: 'Back', accelerator: 'Alt+Left', click: goBack },
        { label: 'Back to DreyMail', accelerator: 'CmdOrCtrl+Shift+H', click: () => { focusWindow(); showServer(); } },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => { quitting = true; app.quit(); } },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Source code', click: () => openExternal(SOURCE_URL) },
        { label: 'Release notes', click: () => openExternal(update.RELEASES_PAGE) },
        {
          label: 'About DreyMail',
          click: () =>
            void dialog.showMessageBox(win, {
              type: 'info',
              message: `DreyMail ${update.displayVersion(app.getVersion())}`,
              detail: `Installed as: ${installKind}.\n\nCopyright (C) 2026 samschultzponsys. Licensed under the GNU AGPL v3.0 only.\n\nSource code: ${SOURCE_URL}`,
            }),
        },
      ],
    },
  ]);
}

function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 22, height: 22 }));
  } catch {
    tray = null;
    return;
  }
  tray.setToolTip('DreyMail');
  refreshTrayMenu();
  // A click on the icon shows or hides the window. Some Linux desktops only open the menu on a
  // click, so the menu has "Show / hide DreyMail" too.
  tray.on('click', toggleWindow);
}

function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show / hide DreyMail', click: toggleWindow },
      { label: 'Back to DreyMail', click: () => { focusWindow(); showServer(); } },
      { label: 'Minimize to the tray', type: 'checkbox', checked: minimizeToTray(), click: (item) => setMinimizeToTray(item.checked) },
      { label: 'Check for updates…', click: () => void checkForUpdates(true) },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit(); } },
    ]),
  );
}

// ---- start ----------------------------------------------------------------------------------------

app.on('second-instance', (_event, argv) => {
  focusWindow();
  const p = linkPath(argv);
  if (p) openLink(p);
});
app.on('open-url', (event, url) => {
  event.preventDefault();
  const p = linkPath([url]);
  if (p && app.isReady()) openLink(p);
});
let serverStopped = false;
app.on('before-quit', (e) => {
  quitting = true;
  // The server on this computer closes its databases before the app goes.
  if (local?.child && !serverStopped) {
    e.preventDefault();
    serverStopped = true;
    void local.stop().finally(() => app.quit());
  }
  directNotifier?.stop();
  busNotifier?.stop();
});
app.on('window-all-closed', () => {
  if (!tray) app.quit();
});

app.whenReady().then(() => {
  // The web app asks for nothing beyond copying to the clipboard; notifications go through the bridge.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    cb(isServerPage(wc.getURL()) && permission === 'clipboard-sanitized-write');
  });
  session.defaultSession.on('will-download', onDownload);
  Menu.setApplicationMenu(buildMenu());
  createWindow();
  createTray();
  // Started by a dreymail:// link.
  const startPath = linkPath(process.argv);
  if (startPath && startPath !== '/') openLink(startPath);
  // Check for a newer release on every start (quietly: only says something when there is one), and
  // every 6 hours while it runs (it often lives in the tray for days) (26.12.17).
  setTimeout(() => void checkForUpdates(false), 8000);
  // Other copies of DreyMail left from earlier installs (26.12.27): offered for removal.
  setTimeout(() => void checkOtherCopies(false), 15000);
  setInterval(() => void checkForUpdates(false), 6 * 3600_000);
});
