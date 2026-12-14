// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: DreyMail's own names (env vars, identifiers, comments).
// Modified by samschultzponsys, 2026-11-15: notification icon drawn in the mailbox's colour with its icon.
// Modified by samschultzponsys, 2026-11-15: your own picture as a mailbox icon.
// Modified by samschultzponsys, 2026-12-14: keeps a copy of the app itself, for when the server can't be reached.
// Modified by samschultzponsys, 2026-12-14: less work per request (mail requests skip the worker, files from the copy).

// DreyMail service worker: phone/desktop notifications, and (26.12.18) a copy of the app itself (its
// page and its files, never mail or anything from /api) for when the server can't be reached. The
// page always comes from the server when it answers; the copy is only used when it doesn't (no
// connection, or the reverse proxy saying 502/503/504 because DreyMail is down). The app then
// opens with the mail kept on this device (web/src/offline.ts).
// The payload formats are NotificationPayload and ClearPayload in server/src/push/notify.ts.

self.addEventListener('install', (event) => {
  // Requests to the server's API never pass through this worker where the browser can route
  // them itself (26.12.19): one less step on every click.
  if (event.addRoutes) {
    event.waitUntil(
      event
        .addRoutes([
          { condition: { urlPattern: new URLPattern({ pathname: '/api/*' }) }, source: 'network' },
          { condition: { urlPattern: new URLPattern({ pathname: '/auth/*' }) }, source: 'network' },
        ])
        .catch(() => {}),
    );
  }
  self.skipWaiting();
});
// The page the app was opened with came before this worker: keep a copy straight away.
self.addEventListener('activate', (event) => event.waitUntil(Promise.all([self.clients.claim(), refreshPage()])));

async function refreshPage() {
  try {
    const res = await fetch('/', { cache: 'no-cache', credentials: 'same-origin' });
    if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) await keepPage(res);
  } catch {
    /* offline now: kept next time */
  }
}

const SHELL = 'dreymail-page-v1';
const FILES = 'dreymail-files-v1';
const PAGE_KEY = '/__dreymail_page';
// The pictures the app shows from the top folder (its mark in the sidebar, the tab icon).
const BRAND = ['/brand-day.svg', '/brand-night.svg', '/favicon.svg'];
const gateway = (status) => status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/^\/(api|auth)(\/|$)/.test(url.pathname) || url.pathname === '/sw.js') return;
  if (req.mode === 'navigate') event.respondWith(page(event));
  else if (/^\/(assets|icons)\//.test(url.pathname) || BRAND.includes(url.pathname)) event.respondWith(file(req));
});

/** The app's page: from the server whenever it answers, else the copy kept from last time. */
async function page(event) {
  const req = event.request;
  const kept = async () => (await caches.open(SHELL)).match(PAGE_KEY);
  let res;
  try {
    res = await fetch(req);
  } catch (err) {
    const copy = await kept();
    if (copy) return copy;
    throw err;
  }
  if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
    event.waitUntil(keepPage(res.clone()).catch(() => {}));
    return res;
  }
  if (gateway(res.status) && !(res.headers.get('content-type') || '').includes('json')) return (await kept()) || res;
  return res;
}

// The page's files (each version has its own names): kept as they load, dropped once a new
// version's page no longer names them. A file under /assets never changes under its name, so the
// kept copy is used straight away (26.12.19); icons come from the server first.
async function file(req) {
  const cache = await caches.open(FILES);
  if (new URL(req.url).pathname.startsWith('/assets/')) {
    const copy = await cache.match(req);
    if (copy) return copy;
  }
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const copy = await cache.match(req);
    if (copy) return copy;
    throw err;
  }
}

async function keepPage(res) {
  const html = await res.clone().text();
  const shell = await caches.open(SHELL);
  const before = await shell.match(PAGE_KEY);
  const changed = !before || (await before.text()) !== html;
  await shell.put(PAGE_KEY, res);
  const named = new Set([...html.matchAll(/["'(](\/assets\/[^"'()\s?#]+)/g)].map((m) => m[1]).concat(BRAND));
  const files = await caches.open(FILES);
  // The same page with all its files kept already: nothing to do (26.12.19; reading the app's
  // scripts again on every visit was work for nothing).
  if (!changed) {
    let all = true;
    for (const p of named) if (!(await files.match(p))) all = false;
    if (all) return;
  }
  if (changed) {
    // A new version: its own files stay (and the icons), the old version's go.
    for (const key of await files.keys()) {
      const p = new URL(key.url).pathname;
      if (p.startsWith('/assets/') && !named.has(p) && !(await isNewer(files, key))) await files.delete(key);
    }
  }
  // The files the page names, and the parts of the app they load later (a dialog, the editor):
  // about a megabyte in all, so everything opens without the server.
  for (const p of [...named]) {
    if (!p.endsWith('.js')) continue;
    const r = (await files.match(p)) || (await fetch(p).catch(() => null));
    const text = r && r.ok ? await r.clone().text() : '';
    for (const m of text.matchAll(/["'`](?:\.?\/)?(assets\/[^"'`\s]+\.(?:js|css))["'`]/g)) named.add('/' + m[1]);
    for (const m of text.matchAll(/["'`]\.\/([^"'`\s/]+\.(?:js|css))["'`]/g)) named.add('/assets/' + m[1]);
  }
  for (const p of named) {
    if (await files.match(p)) continue;
    try {
      const r = await fetch(p);
      if (r.ok) await files.put(p, r);
    } catch {
      /* fetched when the page loads it */
    }
  }
}

/** Kept within the last day: a file the new version loaded itself (a part of it opened later). */
async function isNewer(cache, key) {
  const res = await cache.match(key);
  const date = Date.parse(res?.headers.get('date') || '');
  return Number.isFinite(date) && Date.now() - date < 86_400_000;
}

function sameOriginPath(url) {
  try {
    const u = new URL(url, self.location.origin);
    return u.origin === self.location.origin ? u.pathname + u.search : '/';
  } catch {
    return '/';
  }
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    /* show a generic notification below */
  }
  const setBadge = async () => {
    if (typeof data.badge === 'number' && 'setAppBadge' in self.navigator) {
      await (data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(() => {});
    }
  };
  // The mail was read (or moved away) elsewhere: close its notifications (ClearPayload).
  if (data.type === 'clear') {
    const tags = new Set(Array.isArray(data.tags) ? data.tags : []);
    event.waitUntil(
      (async () => {
        for (const n of await self.registration.getNotifications()) if (tags.has(n.tag)) n.close();
        await setBadge();
      })(),
    );
    return;
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'New mail';
  event.waitUntil(
    (async () => {
      // Browsers require a visible notification for every push, so always show one.
      await self.registration.showNotification(title, {
        body: typeof data.body === 'string' ? data.body : '',
        tag: typeof data.tag === 'string' ? data.tag : undefined,
        icon: (await mailboxPicture(data.iconImage)) || (await mailboxIcon(data.color, data.iconPath)) || '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        data: { url: sameOriginPath(data.url || '/') },
      });
      await setBadge();
    })(),
  );
});

/** The mailbox's uploaded picture (a same-origin URL) as a data: URL, or null (DreyMail). */
async function mailboxPicture(url) {
  try {
    if (typeof url !== 'string' || !/^\/api\/accounts\/[\w-]+\/icon\?v=\d+$/.test(url)) return null;
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok || !/^image\/(png|jpeg|webp)$/.test(res.headers.get('content-type') || '')) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${res.headers.get('content-type')};base64,${btoa(bin)}`;
  } catch {
    return null;
  }
}

/**
 * The mailbox's icon on its colour, as a PNG data: URL (DreyMail), drawn like the app draws it
 * (web/src/desktop.ts). Null where the browser can't draw in a service worker, or for a mailbox
 * without an icon: the app icon is shown then.
 */
async function mailboxIcon(color, path) {
  try {
    if (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) return null;
    if (typeof path !== 'string' || path.length > 4000 || !/^[MmLlHhVvCcSsQqTtAaZz0-9 .,\-]+$/.test(path)) return null;
    if (typeof OffscreenCanvas === 'undefined' || typeof Path2D === 'undefined') return null;
    const size = 192;
    const canvas = new OffscreenCanvas(size, size);
    const g = canvas.getContext('2d');
    g.fillStyle = color;
    g.beginPath();
    if (g.roundRect) g.roundRect(0, 0, size, size, size * 0.22);
    else g.rect(0, 0, size, size);
    g.fill();
    // Navy or white, whichever reads better on the colour.
    const [r, gr, b] = [1, 3, 5].map((i) => {
      const c = parseInt(color.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const lum = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
    const scale = (size * 0.58) / 24;
    g.translate((size - 24 * scale) / 2, (size - 24 * scale) / 2);
    g.scale(scale, scale);
    g.strokeStyle = (lum + 0.05) / (0.0118 + 0.05) >= 1.05 / (lum + 0.05) ? '#141b34' : '#ffffff';
    g.lineWidth = 2;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.stroke(new Path2D(path));
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:image/png;base64,${btoa(bin)}`;
  } catch {
    return null;
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (existing) {
        await existing.focus();
        // The app listens for this and navigates without a reload (see web/src/push.ts).
        existing.postMessage({ type: 'open', url });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});

// The push service rotated the subscription: register the new one with the server.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const res = await fetch('/api/push', { credentials: 'same-origin' });
      if (!res.ok) return;
      const { publicKey } = await res.json();
      const sub =
        event.newSubscription ||
        (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }));
      await fetch('/api/push/subscriptions', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-dreymail': '1' },
        body: JSON.stringify(sub.toJSON()),
      });
    })(),
  );
});
