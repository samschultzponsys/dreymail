// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Offline actions (26.12.19): what you do while the server can't be reached (archive, delete,
// move, read/unread, flag, snooze, spam, and sending) is shown at once and kept here, in the
// browser's own database (IndexedDB, so attachments survive a restart). Once the server answers,
// it's done there in the same order. Only for the person who did it; gone when signing out.

import { useSyncExternalStore } from 'react';
import type { ComposePayload, MessageAction, MessageRef } from '../../shared/types';

export type QueuedOp =
  | { id: number; user: string; at: number; kind: 'action'; refs: MessageRef[]; action: MessageAction }
  | { id: number; user: string; at: number; kind: 'send'; payload: ComposePayload; files: File[]; sendAt: string | null; subject: string };

type NewOp = Omit<Extract<QueuedOp, { kind: 'action' }>, 'id' | 'user' | 'at'> | Omit<Extract<QueuedOp, { kind: 'send' }>, 'id' | 'user' | 'at'>;

/** Where the queue is kept: IndexedDB in the app; a stand-in in tests. */
export interface OutboxBackend {
  all(): Promise<QueuedOp[]>;
  put(op: QueuedOp): Promise<void>;
  remove(id: number): Promise<void>;
  clear(): Promise<void>;
}

function idbBackend(): OutboxBackend | null {
  if (typeof indexedDB === 'undefined') return null;
  let opening: Promise<IDBDatabase> | null = null;
  const db = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('dreymail-outbox', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('ops', { keyPath: 'id' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
    const d = await db();
    return new Promise<T | undefined>((resolve, reject) => {
      const t = d.transaction('ops', mode);
      const req = fn(t.objectStore('ops'));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    all: async () => ((await run('readonly', (s) => s.getAll())) as QueuedOp[] | undefined) ?? [],
    put: async (op) => void (await run('readwrite', (s) => void s.put(op))),
    remove: async (id) => void (await run('readwrite', (s) => void s.delete(id))),
    clear: async () => void (await run('readwrite', (s) => void s.clear())),
  };
}

let backend: OutboxBackend | null | undefined;
const store = () => (backend === undefined ? (backend = idbBackend()) : backend);

/** Tests: keep the queue here instead of IndexedDB. */
export function setOutboxBackendForTests(b: OutboxBackend | null) {
  backend = b;
  ops = [];
  loaded = null;
  emit();
}

let ops: QueuedOp[] = [];
let loaded: Promise<void> | null = null;
let user: string | null = null;
let lastId = 0;
const listeners = new Set<() => void>();
function emit() {
  for (const fn of listeners) fn();
}

/** Reads the queue once (at the start). */
export function loadOutbox(): Promise<void> {
  loaded ??= (store()?.all() ?? Promise.resolve([] as QueuedOp[]))
    .then((all) => {
      ops = all.sort((a, b) => a.id - b.id);
      lastId = Math.max(lastId, ...ops.map((o) => o.id));
      emit();
    })
    .catch(() => undefined);
  return loaded;
}

/** Whose queue this is (set once signed in). */
export function setOutboxUser(id: string | null) {
  user = id;
}

const mine = () => ops.filter((o) => o.user === user);

/** What waits for the server, for the person signed in. */
export function queued(): QueuedOp[] {
  return mine();
}

let snapshot: QueuedOp[] = [];
const current = () => {
  const m = mine();
  if (m.length !== snapshot.length || m.some((o, i) => o !== snapshot[i])) snapshot = m;
  return snapshot;
};
export function useQueued(): QueuedOp[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    current,
    current,
  );
}

/** Keeps something to do on the server once it answers. Its id, for taking it back (Undo). */
export async function enqueue(op: NewOp): Promise<number> {
  await loadOutbox();
  if (!user) throw new Error('Not signed in');
  // Ids keep their order across restarts (the clock), and never repeat within one.
  const id = Math.max(Date.now(), lastId + 1);
  lastId = id;
  const full = { ...op, id, user, at: Date.now() } as QueuedOp;
  ops = [...ops, full];
  emit();
  await store()?.put(full).catch(() => undefined);
  return id;
}

/** Takes something back before it was done (Undo). True when it was still waiting. */
export async function dequeue(id: number): Promise<boolean> {
  const had = ops.some((o) => o.id === id);
  ops = ops.filter((o) => o.id !== id);
  emit();
  await store()?.remove(id).catch(() => undefined);
  return had;
}

/** Signing out: everything waiting goes (it was this person's). */
export function clearOutbox() {
  const gone = mine();
  ops = ops.filter((o) => o.user !== user);
  emit();
  for (const o of gone) void store()?.remove(o.id).catch(() => undefined);
}

export interface FlushReport {
  done: number;
  failed: { op: QueuedOp; error: string }[];
  /** Stopped because the server couldn't be reached again; the rest waits. */
  stillOffline: boolean;
}

let flushing: Promise<FlushReport> | null = null;

/**
 * Does what waits, in order. One that can't reach the server stops the run (the rest waits for
 * the next); one the server refuses (the message is gone, say) is dropped and reported.
 */
export function flushOutbox(run: (op: QueuedOp) => Promise<unknown>, isUnreachable: (err: unknown) => boolean): Promise<FlushReport> {
  flushing ??= (async () => {
    await loadOutbox();
    const report: FlushReport = { done: 0, failed: [], stillOffline: false };
    for (const op of mine()) {
      try {
        await run(op);
        report.done++;
      } catch (err) {
        if (isUnreachable(err)) {
          report.stillOffline = true;
          break;
        }
        report.failed.push({ op, error: (err as Error).message });
      }
      await dequeue(op.id);
    }
    return report;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/** "Archive", "Delete", … for messages about queued actions. */
export function describeOp(op: QueuedOp): string {
  if (op.kind === 'send') return `Send "${op.subject || '(no subject)'}"`;
  const n = op.refs.length;
  const what = n === 1 ? 'a message' : `${n} messages`;
  const a = op.action;
  switch (a.type) {
    case 'seen':
      return `Mark ${what} ${a.value ? 'read' : 'unread'}`;
    case 'flagged':
      return `${a.value ? 'Flag' : 'Unflag'} ${what}`;
    case 'move':
      return `Move ${what} to ${a.destination}`;
    case 'archive':
      return `Archive ${what}`;
    case 'delete':
      return `Delete ${what}`;
    case 'snooze':
      return `Snooze ${what}`;
    case 'unsnooze':
      return `Unsnooze ${what}`;
    default:
      return `Change ${what}`;
  }
}
