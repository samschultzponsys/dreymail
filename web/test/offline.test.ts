// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backend, Entry } from '../src/listSnapshot';

/** Offline (26.12.18): the app opens with what's kept on this device while the server can't be reached. */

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

const htmlResponse = (status: number) => new Response('<html>502 Bad Gateway</html>', { status, headers: { 'content-type': 'text/html' } });
const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('offline', () => {
  beforeEach(() => {
    vi.resetModules();
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
    vi.stubGlobal('window', { location: { pathname: '/', search: '' }, setTimeout, clearTimeout, dispatchEvent: () => true, addEventListener: () => {}, removeEventListener: () => {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("goes offline when no answer comes, or only the proxy's error page; back online with any answer from DreyMail", async () => {
    const api = await import('../src/api');
    const off = await import('../src/offline');
    vi.stubGlobal('fetch', async () => htmlResponse(502));
    const e1 = await api.request('GET', '/api/x').catch((e: unknown) => e);
    expect(off.unreachable(e1)).toBe(true);
    expect(off.isOffline()).toBe(true);

    // DreyMail's own 502 (a mail server failed) is an answer: online, and an ordinary error.
    vi.stubGlobal('fetch', async () => jsonResponse(502, { error: 'IMAP: no' }));
    const e2 = await api.request('GET', '/api/x').catch((e: unknown) => e);
    expect(off.unreachable(e2)).toBe(false);
    expect((e2 as Error).message).toBe('IMAP: no');
    expect(off.isOffline()).toBe(false);

    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(off.unreachable(await api.request('GET', '/api/x').catch((e: unknown) => e))).toBe(true);
    expect(off.isOffline()).toBe(true);
    vi.stubGlobal('fetch', async () => jsonResponse(200, { ok: true }));
    await api.request('GET', '/api/x');
    expect(off.isOffline()).toBe(false);
  });

  it('keeps who is signed in, their mailboxes and folders, for that person only', async () => {
    const s = await import('../src/listSnapshot');
    const { b } = memoryBackend();
    s.setBackendForTests(b);
    s.setInstantList(true);
    const qc = new QueryClient();
    qc.getQueryCache().subscribe((e) => {
      if (e.type === 'updated' || e.type === 'added') s.noteQuery(e.query);
    });
    // "me" arrives before the person is set.
    qc.setQueryData(['me'], { id: 'u1', name: 'Ann' });
    s.setSnapshotUser('u1');
    qc.setQueryData(['accounts'], [{ id: 'a1' }]);
    qc.setQueryData(['folders', 'a1'], { accountId: 'a1', folders: [] });
    await s.flush();

    vi.resetModules();
    const again = await import('../src/listSnapshot');
    again.setBackendForTests(b);
    expect((await again.keptMe())?.name).toBe('Ann');
    again.setSnapshotUser('u1');
    expect(again.keptFor('app:accounts')).toEqual([{ id: 'a1' }]);
    expect(again.keptFor('app:folders:a1')).toEqual({ accountId: 'a1', folders: [] });
    again.setSnapshotUser('u2');
    expect(again.keptFor('app:accounts')).toBeUndefined();

    // Switched off: nothing comes back.
    again.setInstantList(false);
    expect(await again.keptMe()).toBeUndefined();
  });
});
