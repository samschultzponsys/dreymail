// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Mail kept on this device (Settings → This device). DreyMail 14.5 kept the first page of the list
// last shown, in local storage, when chosen. Since 26.12.11, like mail apps that keep your mail on
// the device: the first page of the lists you look at (up to 12) and the messages you open or that
// were fetched ahead (up to 100), in the browser's own database (IndexedDB). They show the moment
// DreyMail starts or you switch folders, and are replaced as soon as the server answers. On by
// default in the installed app (Android, desktop, an installed web app), off in a browser tab,
// where others may use the computer. Only for the same person; never in a device backup; gone
// when signing out or switching it off.
// Since 26.12.18 also who you are, your mailboxes and their folders, so the app opens with the mail
// kept here while the server can't be reached (offline.ts).
// Since 26.12.32 also the calendar list and the last few ranges of events you looked at (up to 6),
// so the calendar opens with them while the server reads the providers again.

import type { Query, QueryClient } from '@tanstack/react-query';
import type { AccountFolders, AccountView, ListResponse, Me, MessageDetail } from '../../shared/types';
import { runningAsApp } from './install';

const ON_KEY = 'dreymail.instantList';
/** Where 14.5 kept its one list (removed: the lists are in IndexedDB now). */
export const SNAPSHOT_KEY = 'dreymail.listSnapshot';
/** Kept this long at most. */
const MAX_AGE_MS = 7 * 86_400_000;
/** Bigger entries aren't kept. */
const MAX_CHARS = 250_000;
export const MAX_LISTS = 12;
export const MAX_MESSAGES = 100;
export const MAX_EVENT_RANGES = 6;
/** A range of events may be bigger than a list page. */
const MAX_EVENT_CHARS = 1_000_000;
/** Changes are written this long after the last one (several arrive together). */
const WRITE_DELAY_MS = 800;

export interface Entry {
  /** 'list:' + the list's query key, or 'msg:' + the message's refKey. */
  k: string;
  user: string;
  at: number;
  data: unknown;
}

/** Where entries are kept: IndexedDB in the app; a stand-in in tests. */
export interface Backend {
  getAll(): Promise<Entry[]>;
  put(entries: Entry[]): Promise<void>;
  remove(keys: string[]): Promise<void>;
  clear(): Promise<void>;
}

const storage = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** On when chosen; off when switched off; otherwise on in the installed app only. */
export function instantListOn(): boolean {
  const v = storage()?.getItem(ON_KEY);
  if (v === '1') return true;
  if (v === '0') return false;
  try {
    return runningAsApp();
  } catch {
    return false;
  }
}

export function setInstantList(on: boolean) {
  storage()?.setItem(ON_KEY, on ? '1' : '0');
  if (!on) clearSnapshot();
}

let userId: string | null = null;
const mem = new Map<string, Entry>();
const dirty = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let backend: Backend | null | undefined;

function idbBackend(): Backend | null {
  if (typeof indexedDB === 'undefined') return null;
  let opening: Promise<IDBDatabase> | null = null;
  const db = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('dreymail-mail', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv', { keyPath: 'k' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
    const d = await db();
    return new Promise<T | undefined>((resolve, reject) => {
      const t = d.transaction('kv', mode);
      const req = fn(t.objectStore('kv'));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    getAll: async () => ((await run('readonly', (s) => s.getAll())) as Entry[] | undefined) ?? [],
    put: async (entries) => void (await run('readwrite', (s) => void entries.forEach((e) => s.put(e)))),
    remove: async (keys) => void (await run('readwrite', (s) => void keys.forEach((k) => s.delete(k)))),
    clear: async () => void (await run('readwrite', (s) => s.clear())),
  };
}

const store = (): Backend | null => (backend === undefined ? (backend = idbBackend()) : backend);

/** Tests: keep entries here instead of IndexedDB. */
export function setBackendForTests(b: Backend | null) {
  backend = b;
  mem.clear();
  dirty.clear();
  loading = null;
}

let loading: Promise<void> | null = null;

/** Reads what's kept, once, at the start (before the server has answered who you are). */
export function loadDeviceMail(): Promise<void> {
  if (loading) return loading;
  // 14.5's one list in local storage: no longer used.
  storage()?.removeItem(SNAPSHOT_KEY);
  const b = instantListOn() ? store() : null;
  loading = !b
    ? Promise.resolve()
    : b
        .getAll()
        .then((all) => {
          const old = all.filter((e) => Date.now() - e.at > MAX_AGE_MS).map((e) => e.k);
          for (const e of all) if (!old.includes(e.k) && !mem.has(e.k)) mem.set(e.k, e);
          if (old.length) void b.remove(old).catch(() => undefined);
        })
        .catch(() => undefined);
  return loading;
}

/** Whose mail this is (set once signed in). */
export function setSnapshotUser(id: string | null) {
  userId = id;
}

/** Signing out or switching off: everything kept goes. */
export function clearSnapshot() {
  storage()?.removeItem(SNAPSHOT_KEY);
  mem.clear();
  dirty.clear();
  void store()
    ?.clear()
    .catch(() => undefined);
}

function keep(k: string, at: number, data: unknown, user = userId, maxChars = MAX_CHARS) {
  if (!user || !instantListOn()) return;
  const was = mem.get(k);
  if (was && was.user === user && was.at === at) return;
  try {
    if (JSON.stringify(data).length > maxChars) return;
  } catch {
    return;
  }
  mem.set(k, { k, user, at, data });
  dirty.add(k);
  timer ??= setTimeout(flush, WRITE_DELAY_MS);
}

/** The newest MAX_LISTS lists and MAX_MESSAGES messages stay; the rest go. */
function trim(): string[] {
  const gone: string[] = [];
  for (const [prefix, max] of [['list:', MAX_LISTS], ['msg:', MAX_MESSAGES], ['cal:', MAX_EVENT_RANGES]] as const) {
    const all = [...mem.values()].filter((e) => e.k.startsWith(prefix)).sort((a, b) => b.at - a.at);
    for (const e of all.slice(max)) {
      mem.delete(e.k);
      dirty.delete(e.k);
      gone.push(e.k);
    }
  }
  return gone;
}

/** Writes what changed (also run by tests). */
export async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  const gone = trim();
  const changed = [...dirty].map((k) => mem.get(k)).filter((e): e is Entry => !!e);
  dirty.clear();
  const b = store();
  if (!b) return;
  try {
    if (changed.length) await b.put(changed);
    if (gone.length) await b.remove(gone);
  } catch {
    /* storage full or off: shown as before */
  }
}

/** Keep the first page of a list just shown (no searches). */
export function saveSnapshot(key: readonly unknown[], page: ListResponse, at = Date.now()) {
  keep(`list:${JSON.stringify(key)}`, at, { ...page, errors: [] });
}

/** The page kept for this view and person, if any (and not too old). */
export function snapshotFor(key: readonly unknown[]): ListResponse | undefined {
  if (!userId || !instantListOn()) return undefined;
  const e = mem.get(`list:${JSON.stringify(key)}`);
  if (!e || e.user !== userId || Date.now() - e.at > MAX_AGE_MS) return undefined;
  return e.data as ListResponse;
}

export function saveMessage(key: string, d: MessageDetail, at = Date.now()) {
  if (d.imagesPending) return;
  keep(`msg:${key}`, at, d);
}

/**
 * Puts the messages kept on this device into the app's cache, as of when they were kept: they
 * show at once and are asked for again (they're older than the reader's five minutes).
 */
export function restoreMessages(qc: QueryClient) {
  if (!userId || !instantListOn()) return;
  for (const e of mem.values()) {
    // Mailboxes and folders (26.12.18): the sidebar is there while the server can't be reached.
    if (e.user === userId && Date.now() - e.at <= MAX_AGE_MS && (e.k === 'app:accounts' || e.k.startsWith('app:folders:'))) {
      const queryKey = e.k === 'app:accounts' ? ['accounts'] : ['folders', e.k.slice('app:folders:'.length)];
      if (qc.getQueryData(queryKey) === undefined) qc.setQueryData(queryKey, e.data, { updatedAt: e.at });
      continue;
    }
    // The calendar (26.12.32): its list and the ranges of events kept.
    if (e.user === userId && Date.now() - e.at <= MAX_AGE_MS && (e.k === 'app:calendars' || e.k.startsWith('cal:'))) {
      const queryKey = e.k === 'app:calendars' ? ['calendars'] : (JSON.parse(e.k.slice(4)) as unknown[]);
      if (qc.getQueryData(queryKey) === undefined) qc.setQueryData(queryKey, e.data, { updatedAt: e.at });
      continue;
    }
    if (!e.k.startsWith('msg:') || e.user !== userId || Date.now() - e.at > MAX_AGE_MS) continue;
    const queryKey = ['message', e.k.slice(4), 'auto'];
    if (qc.getQueryData(queryKey) === undefined) qc.setQueryData(queryKey, e.data, { updatedAt: e.at });
  }
}

/** Called for every change in the app's cache: keeps lists and messages as they change. */
export function noteQuery(query: Query) {
  const key = query.queryKey;
  const { data, dataUpdatedAt } = query.state;
  // Who is signed in: kept with their own id (the person isn't set yet when it first arrives).
  if (key[0] === 'me' && key.length === 1 && data) {
    const me = data as Me;
    if (me.id) keep('app:me', dataUpdatedAt, me, me.id);
    return;
  }
  if (!data || !userId) return;
  if (key[0] === 'messages' && key[3] === '' && (key[5] ?? '') === '') {
    const page = (data as { pages?: ListResponse[] }).pages?.[0];
    if (page) saveSnapshot(key, page, dataUpdatedAt);
  } else if (key[0] === 'message' && key[2] === 'auto' && typeof key[1] === 'string') {
    saveMessage(key[1], data as MessageDetail, dataUpdatedAt);
  } else if (key[0] === 'accounts' && key.length === 1) {
    keep('app:accounts', dataUpdatedAt, data as AccountView[]);
  } else if (key[0] === 'folders' && typeof key[1] === 'string' && key.length === 2) {
    keep(`app:folders:${key[1]}`, dataUpdatedAt, data as AccountFolders);
  } else if (key[0] === 'calendars' && key.length === 1) {
    keep('app:calendars', dataUpdatedAt, data);
  } else if (key[0] === 'events' && key.length === 3 && typeof key[1] === 'number' && typeof key[2] === 'number') {
    keep(`cal:${JSON.stringify(key)}`, dataUpdatedAt, data, userId, MAX_EVENT_CHARS);
  }
}

/**
 * Who was signed in last, as kept on this device (26.12.18): the app opens with it, and the mail
 * kept here, while the server can't be reached. Only when mail is kept on this device.
 */
export async function keptMe(): Promise<Me | undefined> {
  if (!instantListOn()) return undefined;
  await loadDeviceMail();
  const e = mem.get('app:me');
  return e && Date.now() - e.at <= MAX_AGE_MS ? (e.data as Me) : undefined;
}

/** Mailboxes (`app:accounts`) or a mailbox's folders (`app:folders:<id>`) kept on this device, for the person signed in. */
export function keptFor<T>(k: string): T | undefined {
  if (!userId || !instantListOn()) return undefined;
  const e = mem.get(k);
  return e && e.user === userId && Date.now() - e.at <= MAX_AGE_MS ? (e.data as T) : undefined;
}
