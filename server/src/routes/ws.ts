// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: DreyMail's own names (env vars, identifiers, comments).
// Modified by samschultzponsys, 2026-11-13: desktop-app sessions ask for new-mail notifications.
// Modified by samschultzponsys, 2026-11-24: the hello carries the server's version (open pages notice an update).
// Modified by samschultzponsys, 2026-12-21: being in front of the app expires unless the page keeps saying so.
// Modified by samschultzponsys, 2026-12-21: being in front of one device no longer silences the others (activeDevices).

import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { isDevHostAllowed } from '../../../shared/devHosts.js';
import type { ClientEvent, ServerEvent } from '../../../shared/types.js';
import type { Config } from '../config.js';
import { serverVersion } from '../version.js';
import type { Store } from '../db.js';
import type { ImapPool } from '../imap/pool.js';
import type { Sessions } from '../auth/session.js';

/**
 * Cross-site WebSocket hijacking guard: the browser always sends Origin on WS upgrades.
 *
 * Production accepts exactly what it always has. In development the allowed origin may also follow
 * the request's Host, as long as that Host is one the dev setup serves (localhost, the base URL's
 * host or DREYMAIL_DEV_ALLOWED_HOST_SUFFIX), so one dev server works behind several proxied
 * hostnames/ports. The scheme is not compared there: behind a TLS-terminating proxy and Vite's
 * proxy the backend only ever sees plain http.
 */
export function isWsOriginAllowed(
  config: Pick<Config, 'production' | 'baseUrl' | 'devAllowedHostSuffix'>,
  origin: string | undefined,
  req: { protocol: string; host: string | undefined },
): boolean {
  if (!origin) return false;
  const allowedOrigin = config.baseUrl.origin;
  if (origin === allowedOrigin || (!config.production && /^https?:\/\/localhost(:\d+)?$/.test(origin)) || origin === `${req.protocol}://${req.host}`) {
    return true;
  }
  if (config.production) return false;
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false;
  return (
    !!req.host &&
    originUrl.host === req.host.toLowerCase() &&
    isDevHostAllowed(req.host, { hosts: [config.baseUrl.hostname], suffix: config.devAllowedHostSuffix })
  );
}

/** Whether a presence report made at `at` still counts (see PRESENCE_TTL_MS). */
export const isFresh = (at: number | undefined, now = Date.now()) => at !== undefined && now - at < PRESENCE_TTL_MS;

/** Parses a message from the browser; anything unexpected is ignored. */
export function parseClientEvent(data: unknown): ClientEvent | null {
  try {
    const ev = JSON.parse(String(data)) as Partial<ClientEvent>;
    if (ev?.type === 'presence' && typeof ev.active === 'boolean') {
      return {
        type: 'presence',
        active: ev.active,
        ...(ev.notifications === true ? { notifications: true } : {}),
        ...(typeof ev.endpoint === 'string' && ev.endpoint.length <= 2048 && /^https:\/\//.test(ev.endpoint) ? { endpoint: ev.endpoint } : {}),
      };
    }
  } catch {
    /* not JSON */
  }
  return null;
}

/**
 * How long a page's "I'm in front of the user" lasts (26.12.36). The page says it again every 30
 * seconds while someone is using it; a window left focused on a locked or unattended computer, or
 * an Android app put away without the page noticing, stops saying it, and phone notifications come
 * through again after this long. Before, one report lasted until the page sent another.
 */
export const PRESENCE_TTL_MS = 75_000;

/** The user's devices in use right now (26.12.38): their own notifications are skipped, no one else's. */
export interface ActiveDevices {
  /** The Android app is open and in use (its phone's notifications are skipped). */
  phone: boolean;
  /** Web Push subscriptions of browsers in use. */
  endpoints: ReadonlySet<string>;
}

export interface LiveSessions {
  activeDevices: (userId: string) => ActiveDevices;
}

/**
 * One WebSocket per browser session. While at least one is open for a user, the pool keeps an IDLE
 * connection per account on INBOX and forwards change notifications; the browser then re-fetches.
 * The browser reports whether it is in front of the user, so that device's own notification can be
 * skipped while it is being looked at.
 */
export async function registerWebSocket(
  app: FastifyInstance,
  config: Config,
  store: Store,
  sessions: Sessions,
  pool: ImapPool,
): Promise<LiveSessions> {
  const sockets = new Map<string, Set<WebSocket>>();
  /** When each socket last said it is in front of the user, and which device it is. */
  const active = new WeakMap<WebSocket, { at: number; phone: boolean; endpoint?: string }>();
  const phones = new WeakSet<WebSocket>();
  const notifying = new WeakSet<WebSocket>();

  pool.onEvent = (userId: string, event: ServerEvent) => {
    const payload = JSON.stringify(event);
    for (const ws of sockets.get(userId) ?? []) if (ws.readyState === ws.OPEN) ws.send(payload);
  };

  app.get('/api/ws', { websocket: true }, (socket, req) => {
    const origin = req.headers.origin;
    const session = sessions.read(req);
    const user = session ? store.getUser(session.uid) : null;
    const originOk = isWsOriginAllowed(config, origin, { protocol: req.protocol, host: req.headers.host });
    if (!user || !originOk) {
      socket.close(4401, 'unauthorized');
      return;
    }
    let set = sockets.get(user.id);
    if (!set) {
      set = new Set();
      sockets.set(user.id, set);
    }
    set.add(socket);
    // The Android app says so in its user agent.
    if (/DreyMailAndroid\//.test(req.headers['user-agent'] ?? '')) phones.add(socket);
    pool.watch(user.id);
    socket.send(JSON.stringify({ type: 'hello', version: serverVersion() } satisfies ServerEvent));

    const ping = setInterval(() => socket.ping(), 30_000);
    socket.on('close', () => {
      clearInterval(ping);
      set.delete(socket);
      if (set.size === 0) sockets.delete(user.id);
      if (notifying.delete(socket)) pool.setLiveNotify(user.id, false);
      pool.unwatch(user.id);
    });
    socket.on('message', (data) => {
      const ev = parseClientEvent(data);
      if (ev?.active) active.set(socket, { at: Date.now(), phone: phones.has(socket), ...(ev.endpoint ? { endpoint: ev.endpoint } : {}) });
      else if (ev) active.delete(socket);
      // Desktop app: report new mail to it, once per socket.
      if (ev?.notifications && !notifying.has(socket)) {
        notifying.add(socket);
        pool.setLiveNotify(user.id, true);
      }
    });
  });

  return {
    activeDevices: (userId) => {
      const out = { phone: false, endpoints: new Set<string>() };
      for (const ws of sockets.get(userId) ?? []) {
        const a = active.get(ws);
        if (ws.readyState !== ws.OPEN || !a || !isFresh(a.at)) continue;
        if (a.phone) out.phone = true;
        if (a.endpoint) out.endpoints.add(a.endpoint);
      }
      return out;
    },
  };
}
