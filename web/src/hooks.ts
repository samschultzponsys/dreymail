// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: useSignatures.
// Modified by samschultzponsys, 2026-11-13: desktop app: native notifications, update check.
// Modified by samschultzponsys, 2026-11-13: useAccounts can wait for sign-in.
// Modified by samschultzponsys, 2026-11-15: search filters and saved searches.
// Modified by samschultzponsys, 2026-11-15: send later and undo send.
// Modified by samschultzponsys, 2026-11-16: folders asked for per mailbox.
// Modified by samschultzponsys, 2026-11-17: preferences changed on another device are fetched again.
// Modified by samschultzponsys, 2026-11-17: event reminders over the WebSocket.
// Modified by samschultzponsys, 2026-11-23: quick searches from the search index while the full one runs.
// Modified by samschultzponsys, 2026-11-24: reconnecting checks the server's version again.
// Modified by samschultzponsys, 2026-11-25: unused useMessageCache removed.
// Modified by samschultzponsys, 2026-11-25: the list kept on this device shown at once (when switched on).
// Modified by samschultzponsys, 2026-11-27: mailbox and group changes reach the user's other devices at once.
// Modified by samschultzponsys, 2026-12-14: the list kept on this device is saved from the app's cache (listSnapshot.ts).
// Modified by samschultzponsys, 2026-12-14: the app opens with who was signed in, and the lists kept on this device, while the server can't be reached.
// Modified by samschultzponsys, 2026-12-15: a changed mailbox refreshes only the lists and folders that show it.
// Modified by samschultzponsys, 2026-12-21: a folder's list asked for ahead from the sidebar (prefetchList).
// Modified by samschultzponsys, 2026-12-21: a mailbox change refetches after 150 ms (was 400).
// Modified by samschultzponsys, 2026-12-21: presence names this browser's push subscription (only its own notification skipped).
// Modified by samschultzponsys, 2026-12-21: presence needs recent use and is said again every 30 s (phone notifications weren't skipped for good).

import { useInfiniteQuery, useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { AccountFolders, ClientEvent, MessageAction, MessageRef, Preferences, ServerEvent } from '../../shared/types';
import { api, type MailboxSel } from './api';
import { desktopBridge } from './desktop';
import { actionsPending, fetchMessageList, runMessageAction, type ActionOutcome } from './messageActions';
import { closeNotifications, currentSubscription } from './push';
import { applyThemeColor } from './themeColor';
import { keptFor, keptMe, snapshotFor } from './listSnapshot';
import { unreachable } from './offline';

/** Who is signed in. While the server can't be reached, who was signed in last on this device (26.12.18). */
export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.me();
      } catch (err) {
        const kept = unreachable(err) ? await keptMe() : undefined;
        if (kept) return kept;
        throw err;
      }
    },
    retry: false,
    staleTime: Infinity,
  });
/** Falls back to what's kept on this device while the server can't be reached (26.12.18). */
const orKept =
  <T,>(fn: () => Promise<T>, key: string) =>
  async (): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      const kept = unreachable(err) ? keptFor<T>(key) : undefined;
      if (kept !== undefined) return kept;
      throw err;
    }
  };
export const useAccounts = (enabled = true) => useQuery({ queryKey: ['accounts'], queryFn: orKept(api.accounts, 'app:accounts'), staleTime: 60_000, enabled });
export const useSignatures = (enabled = true) => useQuery({ queryKey: ['signatures'], queryFn: api.signatures, staleTime: 60_000, enabled });
/**
 * Every mailbox's folders, each asked for on its own, so one slow mailbox doesn't hold up the others'
 * folders in the sidebar. `data` holds the mailboxes loaded so far (in mailbox order).
 */
export function useFolders(accountIds: string[], enabled: boolean): { data: AccountFolders[] | undefined } {
  const results = useQueries({
    queries: accountIds.map((id) => ({
      queryKey: ['folders', id],
      // A fetch that is given up on (a newer one replaces it) stops, so it doesn't hold a connection (26.12.20).
      queryFn: ({ signal }: { signal: AbortSignal }) => orKept(async () => (await api.folders(id, signal))[0] ?? null, `app:folders:${id}`)(),
      enabled,
      staleTime: 30_000,
      // The server answered with the last known list while it fetches a fresh one: ask again soon.
      refetchInterval: (q: { state: { data?: AccountFolders | null } }) => (q.state.data?.refreshing ? 3000 : 120_000),
    })),
  });
  const loaded = results.map((r) => r.data).filter((d): d is AccountFolders => !!d);
  const key = results.map((r) => `${r.dataUpdatedAt}`).join('|');
  // Same array while nothing changed, so effects that depend on it don't rerun every render.
  const data = useMemo(() => (accountIds.length && results.some((r) => r.data) ? loaded : undefined), [key, accountIds.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data };
}

/** Saved searches (the sidebar's smart folders). */
export function useSavedSearches(enabled: boolean) {
  return useQuery({ queryKey: ['searches'], queryFn: api.savedSearches, enabled, staleTime: 60_000 });
}

export function useMessages(sel: MailboxSel, q: string, unread: boolean, enabled: boolean, filter = '') {
  const qc = useQueryClient();
  const queryKey = ['messages', sel.accountId, sel.accountId ? sel.folder : '', q, unread, filter] as const;
  return useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam, signal }) => {
      // Settings → This device: the first page is kept to show at once next time (noteQuery in listSnapshot.ts, 26.12.11).
      try {
        return await fetchMessageList(qc, () => api.messages(sel, pageParam, q, unread, filter, false, q || filter ? signal : undefined));
      } catch (err) {
        // The server can't be reached (26.12.18): the list kept on this device, if there is one.
        const kept = unreachable(err) && pageParam === null && !q && !filter ? snapshotFor(queryKey) : undefined;
        if (kept) return kept;
        throw err;
      }
    },
    // Until the server answers: the list kept from last time, if there is one for this view.
    placeholderData: () => {
      const page = q || filter ? undefined : snapshotFor(queryKey);
      return page ? { pages: [page], pageParams: [null] } : undefined;
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.cursor,
    enabled,
    staleTime: 20_000,
    // INBOX changes arrive via IDLE; this also catches changes in other folders.
    refetchInterval: 120_000,
  });
}

/**
 * A folder's list asked for ahead (26.12.41): while the pointer rests on it in the sidebar, or as a
 * finger or button goes down on it, so the list is often there by the time the click lands. The
 * same query useMessages runs for the folder (no search, all mail); nothing if it is fresh already.
 */
export function prefetchList(qc: QueryClient, sel: MailboxSel) {
  const queryKey = ['messages', sel.accountId, sel.accountId ? sel.folder : '', '', false, ''] as const;
  const state = qc.getQueryState(queryKey);
  if (state && (state.fetchStatus === 'fetching' || (state.data && Date.now() - state.dataUpdatedAt < 20_000))) return;
  void qc
    .prefetchInfiniteQuery({
      queryKey,
      queryFn: () => fetchMessageList(qc, () => api.messages(sel, null, '', false, '', false)),
      initialPageParam: null as string | null,
      staleTime: 20_000,
    })
    .catch(() => undefined);
}

/** Handlers for a sidebar entry that ask for its list ahead (see prefetchList). */
export function usePrefetchList() {
  const qc = useQueryClient();
  const timer = useRef<number | null>(null);
  return useCallback(
    (sel: MailboxSel) => ({
      onPointerEnter: (e: ReactPointerEvent) => {
        if (e.pointerType !== 'mouse') return;
        if (timer.current) window.clearTimeout(timer.current);
        // Resting on it, not passing over on the way elsewhere.
        timer.current = window.setTimeout(() => prefetchList(qc, sel), 120);
      },
      onPointerLeave: () => {
        if (timer.current) window.clearTimeout(timer.current);
        timer.current = null;
      },
      onPointerDown: () => prefetchList(qc, sel),
    }),
    [qc],
  );
}

/**
 * A word search answered at once from DreyMail's search index (DreyMail 12.8), shown while the full
 * search (which asks the mail servers) runs.
 */
export function useQuickSearch(sel: MailboxSel, q: string, unread: boolean, enabled: boolean, filter = '') {
  return useQuery({
    queryKey: ['messages-quick', sel.accountId, sel.accountId ? sel.folder : '', q, unread, filter],
    queryFn: () => api.messages(sel, null, q, unread, filter, true),
    enabled: enabled && !!q.trim(),
    staleTime: 20_000,
  });
}

/**
 * Run a message action with an optimistic cache update and a refetch afterwards. Resolves with a
 * plan to undo it (null if it failed or can't be undone). See messageActions.ts.
 */
export function useMessageAction(onError: (msg: string) => void) {
  const qc = useQueryClient();
  return useCallback(
    (refs: MessageRef[], action: MessageAction): Promise<ActionOutcome> => {
      void closeNotifications(refs, action);
      return runMessageAction(qc, refs, action, { send: api.action, onError });
    },
    [qc, onError],
  );
}

/** In front of the user right now: phone notifications are held back while this is true. */
/**
 * In front of the user (26.12.36): the page is visible and focused, and was used in the last two
 * minutes. A window left focused on a computer nobody is at (or behind a locked screen, which
 * often doesn't blur it) no longer holds back the phone's notifications.
 */
const IDLE_MS = 2 * 60_000;
let lastInput = Date.now();
const isActive = () => document.visibilityState === 'visible' && document.hasFocus() && Date.now() - lastInput < IDLE_MS;

export type SnoozeEndedEvent = Extract<ServerEvent, { type: 'snoozeEnded' }>;

/** One WebSocket per browser session; reconnects with backoff. Reports presence to the server. */
export type NotifyEvent = Extract<ServerEvent, { type: 'notify' }>;

export type ReminderEvent = Extract<ServerEvent, { type: 'reminder' }>;

export function useLiveUpdates(enabled: boolean, onSnoozeEnded?: (ev: SnoozeEndedEvent) => void, onNotify?: (ev: NotifyEvent) => void, onReminder?: (ev: ReminderEvent) => void) {
  const qc = useQueryClient();
  const reminder = useRef(onReminder);
  reminder.current = onReminder;
  const timer = useRef<number | null>(null);
  const snoozeEnded = useRef(onSnoozeEnded);
  snoozeEnded.current = onSnoozeEnded;
  const notify = useRef(onNotify);
  notify.current = onNotify;
  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let stopped = false;
    let backoff = 1000;
    let retry: number | null = null;
    // Changed folders, refreshed together (26.12.20). Only the lists showing one of them and the
    // folders of their mailboxes are fetched again, not every list and every mailbox's folders: an
    // assistant's cleanup changes a mailbox every second or so, and fetching everything each time
    // kept the browser's few connections to the server busy, so opening, replying and sending
    // waited behind them. While changes keep coming, at most once every 3 seconds.
    const changed = new Map<string, Set<string>>();
    let lastRefresh = 0;
    const listShows = (key: readonly unknown[]) => {
      const [, accountId, folder, q, , filter] = key;
      if (accountId == null) return [...changed.values()].some((f) => f.has('INBOX'));
      const folders = changed.get(String(accountId));
      return !!folders && (folders.has(String(folder)) || !!q || !!filter);
    };
    const refresh = (accountId: string, folder: string) => {
      const set = changed.get(accountId) ?? new Set<string>();
      set.add(folder);
      changed.set(accountId, set);
      if (timer.current) return;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        lastRefresh = Date.now();
        // While actions are under way the last one to finish refetches; a list fetched now could
        // still show what they are removing.
        // A fetch still under way is left to finish rather than started again beside it.
        if (!actionsPending(qc)) void qc.invalidateQueries({ queryKey: ['messages'], predicate: (q) => listShows(q.queryKey) }, { cancelRefetch: false });
        for (const id of changed.keys()) void qc.invalidateQueries({ queryKey: ['folders', id] }, { cancelRefetch: false });
        changed.clear();
      }, Math.max(150, lastRefresh + 3000 - Date.now())); // 150 ms to gather a burst (26.12.43; was 400)
    };
    const sendPresence = () => {
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({ type: 'presence', active: isActive(), ...(desktopBridge() ? { notifications: true } : {}), ...(pushEndpoint ? { endpoint: pushEndpoint } : {}) } satisfies ClientEvent),
        );
      }
    };
    const presenceEvents = ['visibilitychange', 'focus', 'blur'] as const;
    for (const ev of presenceEvents) window.addEventListener(ev, sendPresence);
    // Use of the page (26.12.36): counts as being here; back from idle, the server hears it at once.
    const inputEvents = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    const onInput = () => {
      const wasIdle = Date.now() - lastInput >= IDLE_MS;
      lastInput = Date.now();
      if (wasIdle) sendPresence();
    };
    for (const ev of inputEvents) window.addEventListener(ev, onInput, { passive: true, capture: true });
    // Said again every 30 s: the server forgets it after 75 s (a paused or abandoned page stops saying it).
    const heartbeat = window.setInterval(sendPresence, 30_000);
    // This browser's push subscription (26.12.38): the server skips only its notification while it is in use.
    let pushEndpoint: string | null = null;
    const learnEndpoint = () =>
      void currentSubscription()
        .then((sub) => {
          const was = pushEndpoint;
          pushEndpoint = sub?.endpoint ?? null;
          if (pushEndpoint !== was) sendPresence();
        })
        .catch(() => {});
    const connect = () => {
      learnEndpoint();
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`);
      ws.onopen = () => {
        backoff = 1000;
        sendPresence();
      };
      ws.onmessage = (e) => {
        const ev = JSON.parse(String(e.data)) as ServerEvent;
        // Reconnected (the server may have been updated): check its version again (DreyMail 13.8).
        if (ev.type === 'hello') {
          void qc.invalidateQueries({ queryKey: ['version'] });
          // Back after being away (the Android app in the background, a sleeping laptop): changes to
          // mailboxes made on another device meanwhile came while it wasn't listening (DreyMail 26.11).
          void qc.invalidateQueries({ queryKey: ['accounts'] });
          void qc.invalidateQueries({ queryKey: ['groups'] });
        }
        else if (ev.type === 'reset') void qc.resetQueries({ queryKey: ['messages'] });
        else if (ev.type === 'mailbox') refresh(ev.accountId, ev.folder);
        else if (ev.type === 'snoozeEnded') snoozeEnded.current?.(ev);
        else if (ev.type === 'preferences') void qc.invalidateQueries({ queryKey: ['me'] });
        else if (ev.type === 'accounts') {
          // Changed on another device (DreyMail 26.11); the Android app's notifications take the new icons from these too.
          void qc.invalidateQueries({ queryKey: ['accounts'] });
          void qc.invalidateQueries({ queryKey: ['groups'] });
        }
        else if (ev.type === 'notify') notify.current?.(ev);
        else if (ev.type === 'reminders') void qc.invalidateQueries({ queryKey: ['reminders'] });
        else if (ev.type === 'reminder') {
          void qc.invalidateQueries({ queryKey: ['reminders'] });
          reminder.current?.(ev);
        }
      };
      ws.onclose = (e) => {
        if (stopped || e.code === 4401) return;
        retry = window.setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, 60_000);
      };
    };
    connect();
    return () => {
      stopped = true;
      for (const ev of presenceEvents) window.removeEventListener(ev, sendPresence);
      for (const ev of inputEvents) window.removeEventListener(ev, onInput, { capture: true });
      window.clearInterval(heartbeat);
      if (retry) window.clearTimeout(retry);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
      ws?.close();
    };
  }, [enabled, qc]);
}

export type ResolvedTheme = 'light' | 'dark';

export function useTheme(pref: Preferences['theme'] | undefined): ResolvedTheme {
  const [system, setSystem] = useState<ResolvedTheme>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setSystem(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const theme = !pref || pref === 'system' ? system : pref;
  // Applied during render (idempotent) so children that read CSS variables, such as the message
  // iframe palette, already see the new theme in the same render.
  if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
  useEffect(() => applyThemeColor(document, theme), [theme]);
  return theme;
}

export interface Toast {
  id: number;
  text: string;
  error: boolean;
  action?: { label: string; run: () => void };
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (text: string, error = false, action?: Toast['action'], ms?: number) => {
      const id = Date.now() + Math.random();
      setToasts((t) => [...t.slice(-3), { id, text, error, action }]);
      window.setTimeout(() => dismiss(id), Math.max(ms ?? 0, action ? 7000 : error ? 6000 : 3500));
    },
    [dismiss],
  );
  return { toasts, push, dismiss };
}
