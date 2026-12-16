// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListResponse, MessageDetail } from '../../shared/types';
import type { Backend, Entry } from '../src/listSnapshot';

/** Mail kept on this device (Settings → This device; DreyMail 14.5, lists and messages since 26.12.11). */

const page = (subject: string) => ({ messages: [{ subject }], related: [], cursor: null, errors: [{ accountId: 'a', folder: 'INBOX', error: 'x' }], reset: false }) as unknown as ListResponse;
const KEY = ['messages', null, '', '', false, ''] as const;
const detail = (subject: string) => ({ subject, imagesPending: false }) as unknown as MessageDetail;

function memoryBackend() {
  const kept = new Map<string, Entry>();
  const b: Backend = {
    getAll: async () => [...kept.values()],
    put: async (es) => void es.forEach((e) => kept.set(e.k, e)),
    remove: async (ks) => void ks.forEach((k) => kept.delete(k)),
    clear: async () => kept.clear(),
  };
  return { b, kept };
}

describe('mail kept on this device', () => {
  beforeEach(() => {
    vi.resetModules();
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      get length() {
        return m.size;
      },
      key: (i: number) => [...m.keys()][i] ?? null,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is off in a browser tab unless switched on, and keeps nothing then', async () => {
    const s = await import('../src/listSnapshot');
    const { b, kept } = memoryBackend();
    s.setBackendForTests(b);
    expect(s.instantListOn()).toBe(false);
    s.setSnapshotUser('u1');
    s.saveSnapshot(KEY, page('Hello'));
    await s.flush();
    expect(kept.size).toBe(0);
    expect(s.snapshotFor(KEY)).toBeUndefined();
  });

  it('is on in the installed app unless switched off', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(display-mode: standalone)' }));
    const s = await import('../src/listSnapshot');
    expect(s.instantListOn()).toBe(true);
    s.setBackendForTests(null);
    s.setInstantList(false);
    expect(s.instantListOn()).toBe(false);
  });

  it('shows a list only to the same person, for the same view, while recent; and keeps it for the next start', async () => {
    const s = await import('../src/listSnapshot');
    const { b, kept } = memoryBackend();
    s.setBackendForTests(b);
    s.setInstantList(true);
    s.setSnapshotUser('u1');
    s.saveSnapshot(KEY, page('Hello'));
    expect(s.snapshotFor(KEY)?.messages.map((m) => m.subject)).toEqual(['Hello']);
    // Errors of that moment aren't shown again.
    expect(s.snapshotFor(KEY)?.errors).toEqual([]);
    expect(s.snapshotFor(['messages', 'acc1', 'INBOX', '', false, ''])).toBeUndefined();
    s.setSnapshotUser('u2');
    expect(s.snapshotFor(KEY)).toBeUndefined();
    s.setSnapshotUser('u1');
    await s.flush();
    expect(kept.size).toBe(1);

    // The next start reads it back.
    vi.resetModules();
    const again = await import('../src/listSnapshot');
    again.setBackendForTests(b);
    again.setSnapshotUser('u1');
    await again.loadDeviceMail();
    expect(again.snapshotFor(KEY)?.messages.map((m) => m.subject)).toEqual(['Hello']);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 8 * 86_400_000);
    expect(again.snapshotFor(KEY)).toBeUndefined();
  });

  it('keeps lists and opened messages as the app cache changes, not searches, and restores messages as of when kept', async () => {
    const s = await import('../src/listSnapshot');
    const { b, kept } = memoryBackend();
    s.setBackendForTests(b);
    s.setInstantList(true);
    s.setSnapshotUser('u1');
    const qc = new QueryClient();
    qc.getQueryCache().subscribe((e) => e.type === 'updated' && s.noteQuery(e.query));
    qc.setQueryData(KEY, { pages: [page('Inbox')], pageParams: [null] });
    qc.setQueryData(['messages', null, '', 'invoice', false, ''], { pages: [page('Search')], pageParams: [null] });
    qc.setQueryData(['message', 'a|INBOX|1|7', 'auto'], detail('Opened'));
    qc.setQueryData(['message', 'a|INBOX|1|8', 'load'], detail('With pictures'));
    qc.setQueryData(['message', 'a|INBOX|1|9', 'auto'], { ...detail('Still downloading'), imagesPending: true });
    await s.flush();
    expect([...kept.keys()].sort()).toEqual(['list:["messages",null,"","",false,""]', 'msg:a|INBOX|1|7']);

    const fresh = new QueryClient();
    s.restoreMessages(fresh);
    const key = ['message', 'a|INBOX|1|7', 'auto'];
    expect(fresh.getQueryData<MessageDetail>(key)?.subject).toBe('Opened');
    // As of when kept: shown at once and asked for again.
    expect(fresh.getQueryState(key)?.dataUpdatedAt).toBe(kept.get('msg:a|INBOX|1|7')!.at);
    s.setSnapshotUser('u2');
    const other = new QueryClient();
    s.restoreMessages(other);
    expect(other.getQueryData(key)).toBeUndefined();
  });

  it('keeps the calendar list and the last ranges of events, and restores them (26.12.32)', async () => {
    const s = await import('../src/listSnapshot');
    const { b, kept } = memoryBackend();
    s.setBackendForTests(b);
    s.setInstantList(true);
    s.setSnapshotUser('u1');
    const qc = new QueryClient();
    qc.getQueryCache().subscribe((e) => e.type === 'updated' && s.noteQuery(e.query));
    qc.setQueryData(['calendars'], [{ id: 'c1', name: 'Personal' }]);
    const now = Date.now();
    for (let i = 0; i < s.MAX_EVENT_RANGES + 2; i++) qc.setQueryData(['events', i * 10, i * 10 + 5], [{ id: `e${i}` }], { updatedAt: now - 1000 + i });
    await s.flush();
    expect(kept.has('app:calendars')).toBe(true);
    expect([...kept.keys()].filter((k) => k.startsWith('cal:'))).toHaveLength(s.MAX_EVENT_RANGES);
    const fresh = new QueryClient();
    s.restoreMessages(fresh);
    expect(fresh.getQueryData(['calendars'])).toEqual([{ id: 'c1', name: 'Personal' }]);
    const last = (s.MAX_EVENT_RANGES + 1) * 10;
    expect(fresh.getQueryData(['events', last, last + 5])).toEqual([{ id: `e${s.MAX_EVENT_RANGES + 1}` }]);
  });

  it('keeps only the newest lists and messages', async () => {
    const s = await import('../src/listSnapshot');
    const { b, kept } = memoryBackend();
    s.setBackendForTests(b);
    s.setInstantList(true);
    s.setSnapshotUser('u1');
    for (let i = 0; i < s.MAX_MESSAGES + 5; i++) s.saveMessage(`m${i}`, detail(`n${i}`), 1_000_000 + i);
    for (let i = 0; i < s.MAX_LISTS + 2; i++) s.saveSnapshot(['messages', 'a', `F${i}`, '', false, ''], page('x'), 1_000_000 + i);
    await s.flush();
    const msgs = [...kept.keys()].filter((k) => k.startsWith('msg:'));
    expect(msgs).toHaveLength(s.MAX_MESSAGES);
    expect(msgs).not.toContain('msg:m0');
    expect([...kept.keys()].filter((k) => k.startsWith('list:'))).toHaveLength(s.MAX_LISTS);
  });

  it('is gone when switched off or signing out, and never in a device backup', async () => {
    const s = await import('../src/listSnapshot');
    const { collectDeviceSettings } = await import('../src/deviceBackup');
    const { b, kept } = memoryBackend();
    s.setBackendForTests(b);
    s.setInstantList(true);
    s.setSnapshotUser('u1');
    s.saveSnapshot(KEY, page('Hello'));
    await s.flush();
    localStorage.setItem('dreymail.boot', '{"v":1}');
    const backup = JSON.stringify(collectDeviceSettings());
    expect(backup).not.toContain('Hello');
    expect(backup).not.toContain('dreymail.boot');
    expect(backup).toContain('dreymail.instantList');
    s.clearSnapshot();
    await Promise.resolve();
    expect(s.snapshotFor(KEY)).toBeUndefined();
    expect(kept.size).toBe(0);
    s.saveSnapshot(KEY, page('Again'));
    s.setInstantList(false);
    await s.flush();
    expect(kept.size).toBe(0);
    expect(s.instantListOn()).toBe(false);
  });

  it("removes 14.5's list from local storage", async () => {
    localStorage.setItem('dreymail.listSnapshot', '{"user":"u1"}');
    const s = await import('../src/listSnapshot');
    s.setBackendForTests(null);
    await s.loadDeviceMail();
    expect(localStorage.getItem('dreymail.listSnapshot')).toBeNull();
  });
});
