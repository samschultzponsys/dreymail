// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-12-16: an action's own count of its folder is shown at once.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccountFolders } from '../../shared/types.js';
import { MailCache } from '../src/cache/store.js';
import { Keyring } from '../src/crypto.js';
import { MailService } from '../src/imap/mail.js';
import type { ImapPool } from '../src/imap/pool.js';

const keys = new Keyring(crypto.randomBytes(48).toString('base64'));
const cacheKeys = { cacheKey: keys.cacheKey, indexKey: keys.cacheIndexKey };
const dirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** A mail server whose folder list (and unread count) the test controls; counts the fetches. */
function fakePool() {
  const state = { unread: 3, calls: 0, delay: 0 };
  const pool = {
    folders: async () => {
      state.calls++;
      if (state.delay) await new Promise((r) => setTimeout(r, state.delay));
      return [{ path: 'INBOX', name: 'INBOX', delimiter: '/', parentPath: '', flags: new Set<string>(), specialUse: '\\Inbox', status: { unseen: state.unread, messages: 10 } }];
    },
  } as unknown as ImapPool;
  return { pool, state };
}
const deps = (cache: MailCache) => ({ cache, sync: {} as never, maxBodyBytes: 0, bodyBytesPerAccount: 0 });

describe('folder lists', () => {
  it('are kept in the encrypted cache and shown at once after a restart, then refreshed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-fl-'));
    dirs.push(dir);
    const file = path.join(dir, 'cache.db');
    const { pool, state } = fakePool();

    const first = new MailService(pool, deps(new MailCache(file, cacheKeys)));
    const fresh = await first.listFolders('u1', 'a1');
    expect(fresh.folders[0]!.unread).toBe(3);
    expect(fresh.refreshing).toBeUndefined();
    // The file holds no readable folder names.
    expect(fs.readFileSync(file).includes(Buffer.from('"INBOX"'))).toBe(false);

    // "Restart" a minute later: a new service over the same cache file; the mail server is slow now.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 60_000);
    state.unread = 5;
    state.delay = 200;
    const cache = new MailCache(file, cacheKeys);
    const second = new MailService(pool, deps(cache));
    const started = Date.now();
    const instant = await second.listFolders('u1', 'a1');
    expect(Date.now() - started).toBeLessThan(150);
    expect(instant).toMatchObject({ refreshing: true });
    expect(instant.folders[0]!.unread).toBe(3); // the remembered list
    await new Promise((r) => setTimeout(r, 300));
    const after = (await second.listFolders('u1', 'a1')) as AccountFolders;
    expect(after.folders[0]!.unread).toBe(5);
    expect(after.refreshing).toBeUndefined();

    // New mail marks it out of date; the background refresh brings it up to date.
    state.unread = 6;
    state.delay = 0;
    second.foldersChanged('u1', 'a1');
    await second.refreshFolders('u1', 'a1');
    expect((await second.listFolders('u1', 'a1')).folders[0]!.unread).toBe(6);

    // Removing the mailbox forgets its list.
    cache.dropAccount('u1', 'a1');
    expect(cache.folderList('u1', 'a1')).toBeNull();
  });

  it('only one fetch at a time per mailbox, and none while the list is fresh', async () => {
    const { pool, state } = fakePool();
    const svc = new MailService(pool, null);
    await Promise.all([svc.listFolders('u', 'a'), svc.listFolders('u', 'a'), svc.listFolders('u', 'a')]);
    expect(state.calls).toBe(1);
    await svc.listFolders('u', 'a');
    await svc.refreshFolders('u', 'a');
    expect(state.calls).toBe(1);
  });

  it('changes during a fetch queue one more fetch after it, never more beside it, and a slow mail server is not waited for long (26.12.20)', async () => {
    const { pool, state } = fakePool();
    const svc = new MailService(pool, null);
    await svc.listFolders('u', 'a');
    expect(state.calls).toBe(1);

    // A cleanup changes the mailbox every moment while the mail server is slow to list folders.
    state.delay = 3000;
    state.unread = 7;
    svc.foldersChanged('u', 'a');
    const started = Date.now();
    const asked = svc.listFolders('u', 'a');
    for (let i = 0; i < 5; i++) {
      svc.foldersChanged('u', 'a');
      void svc.listFolders('u', 'a');
    }
    // Waits 2 s for the fresh counts at most, then the remembered list comes back, marked refreshing.
    const answer = await asked;
    expect(Date.now() - started).toBeLessThan(2600);
    expect(answer).toMatchObject({ refreshing: true });
    expect(answer.folders[0]!.unread).toBe(3);
    // One fetch running and one queued after it, not six side by side.
    expect(state.calls).toBe(2);
    await new Promise((r) => setTimeout(r, 6500));
    expect(state.calls).toBe(3);
    const done = await svc.listFolders('u', 'a');
    expect(done.folders[0]!.unread).toBe(7);
    expect(done.refreshing).toBeUndefined();
  }, 15_000);

  it('take the counts an action just made at once, while the whole list is fetched in the background (26.12.30)', async () => {
    const { pool, state } = fakePool();
    const svc = new MailService(pool, null);
    await svc.listFolders('u', 'a');
    state.delay = 3000;
    state.unread = 2;
    // A message marked read: the action's own count of the folder is shown, no 2 s wait.
    svc.foldersChanged('u', 'a');
    svc.folderCounts('u', 'a', 'INBOX', { unread: 2, total: 10 });
    const started = Date.now();
    const answer = await svc.listFolders('u', 'a');
    expect(Date.now() - started).toBeLessThan(200);
    expect(answer.folders[0]).toMatchObject({ unread: 2, total: 10 });
    expect(answer.refreshing).toBe(true);
    expect(state.calls).toBe(2);
    // An unknown folder changes nothing.
    svc.folderCounts('u', 'a', 'Nope', { unread: 9, total: 9 });
    expect((await svc.listFolders('u', 'a')).folders.map((f) => f.path)).toEqual(['INBOX']);
  });
});
