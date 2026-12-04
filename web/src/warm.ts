// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

/**
 * Messages likely opened next (DreyMail 14.0): the server fetches their content into its cache
 * ahead, so opening them doesn't wait for the mail server. Asked in small batches, each message
 * at most once every few minutes.
 */
import type { QueryClient } from '@tanstack/react-query';
import type { ConversationRow } from '../../shared/threads';
import type { MessageRef } from '../../shared/types';
import { api } from './api';
import { refKey, toRef } from './util';

const AGAIN_MS = 5 * 60_000;
const asked = new Map<string, number>();
let queue: MessageRef[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export function warm(refs: MessageRef[]) {
  const now = Date.now();
  for (const r of refs) {
    const k = refKey(r);
    if ((asked.get(k) ?? 0) > now - AGAIN_MS) continue;
    asked.set(k, now);
    queue.push(r);
  }
  if (asked.size > 2000) for (const [k, at] of asked) if (at < now - AGAIN_MS) asked.delete(k);
  if (!queue.length || timer) return;
  timer = setTimeout(() => {
    timer = null;
    const batch = queue.splice(0, 10);
    queue = [];
    void api.warmMessages(batch).catch(() => undefined);
  }, 60);
}

/** What opening a row shows: its newest message and the unread ones (at most four). */
export function rowRefs(row: ConversationRow): MessageRef[] {
  const newest = row.thread.at(-1) ?? row;
  const unread = row.thread.filter((m) => !m.seen && m !== newest).slice(-3);
  return [newest, ...unread].map(toRef);
}

/**
 * Messages likely opened next, fetched into the app itself (26.12), like Gmail and Outlook do: a
 * tap then shows the message at once instead of waiting for a round trip to the server (on a
 * phone, over mobile data and a reverse proxy, typically 0.1 to 0.3 s). The same query the reader
 * uses, so it finds them ready. Two at a time, when the browser is idle; not when the device asks
 * to save data.
 */
const MESSAGE_FRESH_MS = 5 * 60_000;
let fetching = 0;
const waiting: { qc: QueryClient; ref: MessageRef }[] = [];

function saveData(): boolean {
  return !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
}

function next() {
  while (fetching < 2 && waiting.length) {
    const { qc, ref } = waiting.shift()!;
    const key = ['message', refKey(ref), 'auto'];
    const state = qc.getQueryState(key);
    if (state && (state.fetchStatus === 'fetching' || (state.data && Date.now() - state.dataUpdatedAt < MESSAGE_FRESH_MS))) continue;
    fetching++;
    void qc
      .prefetchQuery({ queryKey: key, queryFn: () => api.message(ref, 'auto'), staleTime: MESSAGE_FRESH_MS, retry: false })
      .finally(() => {
        fetching--;
        next();
      });
  }
}

export function prefetchMessages(qc: QueryClient, refs: MessageRef[]) {
  if (!refs.length || saveData()) return;
  const seen = new Set(waiting.map((w) => refKey(w.ref)));
  // The newest ask first: what was asked earlier (an older list) matters less now.
  waiting.unshift(...refs.filter((r) => !seen.has(refKey(r))).map((ref) => ({ qc, ref })));
  waiting.length = Math.min(waiting.length, 20);
  const idle = (fn: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 1500 }) : window.setTimeout(fn, 300));
  idle(next);
}
