// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-12-21: fetched ahead on the server's background connection; another list's ask replaces the earlier one.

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
/** Messages being fetched ahead right now (refKey). */
const aheadNow = new Set<string>();

/**
 * A message being opened while it is still fetched ahead (26.12.40): that fetch waits its turn on
 * the server's background connection, so it is dropped and the message asked for as opened.
 */
export function openNow(qc: QueryClient, ref: MessageRef) {
  const k = refKey(ref);
  if (!aheadNow.has(k)) return;
  aheadNow.delete(k);
  const key = ['message', k, 'auto'];
  void qc.cancelQueries({ queryKey: key, exact: true }).then(() => qc.refetchQueries({ queryKey: key, exact: true }));
}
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
    const k = refKey(ref);
    aheadNow.add(k);
    void qc
      .prefetchQuery({ queryKey: key, queryFn: () => api.message(ref, 'auto', true), staleTime: MESSAGE_FRESH_MS, retry: false })
      .finally(() => {
        aheadNow.delete(k);
        fetching--;
        next();
      });
  }
}

export function prefetchMessages(qc: QueryClient, refs: MessageRef[]) {
  if (!refs.length || saveData()) return;
  // The newest ask replaces what was asked earlier (26.12.40): after switching folders or mailboxes,
  // the list left behind isn't fetched any more ahead of the one on screen.
  const unique = new Map(refs.map((ref) => [refKey(ref), ref]));
  waiting.length = 0;
  waiting.push(...[...unique.values()].slice(0, 20).map((ref) => ({ qc, ref })));
  const idle = (fn: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 1500 }) : window.setTimeout(fn, 300));
  idle(next);
}
