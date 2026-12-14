// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Offline (26.12.18): whether the DreyMail server can be reached right now. Every request says
// so: one that can't reach the server (no connection, or the reverse proxy in front of it
// answering 502/503/504 because DreyMail is down) turns it on, any answer from DreyMail turns it
// off. While it's on, the app shows the mail kept on this device and keeps trying.

import { useSyncExternalStore } from 'react';

let offline = false;
const listeners = new Set<() => void>();

export function isOffline() {
  return offline;
}

export function setOffline(on: boolean) {
  if (on === offline) return;
  offline = on;
  for (const fn of listeners) fn();
}

export function onOfflineChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useOffline(): boolean {
  return useSyncExternalStore(onOfflineChange, isOffline, isOffline);
}

/**
 * Thrown when DreyMail wasn't reached: no answer at all (no connection, the address doesn't
 * answer), or only the reverse proxy or CDN in front of it, with nothing behind it.
 */
export class OfflineError extends Error {}

/**
 * Proxy answers that mean DreyMail is down: 502, 503, 504 and Cloudflare's 520-530, when they
 * aren't DreyMail's own (DreyMail's errors are JSON; it answers 502 when a mail server fails).
 */
export const GATEWAY_STATUS = (status: number) => status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);

/** True for an error that means the server couldn't be reached, as opposed to the server saying no. */
export function unreachable(err: unknown): boolean {
  return err instanceof OfflineError;
}
