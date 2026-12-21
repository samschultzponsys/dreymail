// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MailCache } from '../src/cache/store.js';
import { CacheSync } from '../src/cache/sync.js';
import { Keyring } from '../src/crypto.js';
import { MailService } from '../src/imap/mail.js';
import type { ImapPool } from '../src/imap/pool.js';

/** Searching on the mail server, and fetching ahead (26.12.40). */
describe('a search on the mail server, and messages fetched ahead (26.12.40)', () => {
  async function setup() {
    const k = new Keyring(crypto.randomBytes(48).toString('base64'));
    const cache = new MailCache(':memory:', { cacheKey: k.cacheKey, indexKey: k.cacheIndexKey });
    const total = 30;
    const fetched: string[] = [];
    const lanes: string[] = [];
    const msg = (uid: number) => ({
      uid,
      seq: uid,
      flags: new Set<string>(),
      envelope: { subject: `m ${uid}`, from: [{ name: 'A', address: 'a@example.com' }], to: [], date: new Date(2026, 0, 1, 0, uid), messageId: `<${uid}@example.com>` },
      internalDate: new Date(2026, 0, 1, 0, uid),
      size: 100,
    });
    const pick = (range: string) => {
      const uids = range.includes(':')
        ? (() => {
            const [lo, hi] = range.split(':');
            const top = hi === '*' ? total + 5 : Number(hi);
            return Array.from({ length: top - Number(lo) + 1 }, (_, i) => Number(lo) + i);
          })()
        : range.split(',').map(Number);
      return uids.filter((u) => u >= 1 && u <= total + 5).map(msg);
    };
    const state = { serverOnly: false };
    const pool = {
      folders: async () => [],
      async withMailbox<T>(_u: string, _a: string, p: string, fn: (client: unknown, mailbox: unknown) => Promise<T>, lane = 'main'): Promise<T> {
        lanes.push(lane);
        // Two messages arrived that the copy doesn't have yet.
        const n = state.serverOnly ? total + 5 : total;
        const mailbox = { path: p, exists: n, uidNext: n + 1, uidValidity: 5n, noModseq: true };
        const client = {
          mailbox,
          enabled: new Set<string>(),
          noop: async () => undefined,
          fetchAll: async (range: string) => (fetched.push(range), pick(range)),
          fetch: async function* () {},
          search: async (q: { uid?: string }) => (q.uid ? pick(q.uid).map((m) => m.uid) : [10, 20, 33]),
        };
        return fn(client, mailbox);
      },
      status: async () => new Map(),
      searchLanes: () => ['search1'],
    } as unknown as ImapPool;
    const sync = new CacheSync({
      cache,
      pool,
      config: { messagesPerFolder: 2000, messagesPerOtherFolder: 0, maxBodyBytes: 0, bodyBytesPerAccount: 0 },
      sentFolder: async () => null,
      isWatched: () => false,
      onChanged: () => {},
    });
    await sync.sync('u1', 'a1', 'INBOX', 'inbox');
    await sync.idle();
    const mail = new MailService(pool, { cache, sync, maxBodyBytes: 0, bodyBytesPerAccount: 0 });
    return { mail, fetched, lanes, state };
  }

  it('takes found messages the copy has from it, and fetches only the others', async () => {
    const { mail, fetched, state } = await setup();
    state.serverOnly = true;
    fetched.length = 0;
    const list = await mail.listMessages('u1', [{ accountId: 'a1', folder: 'INBOX' }], null, 50, { text: 'quarterly report', unread: false });
    expect(list.messages.map((m) => m.uid)).toEqual([33, 20, 10]);
    expect(fetched).toEqual(['33']); // 10 and 20 came from the copy
  });

  it('fetches a message ahead on the background connection, and one being opened on its own', async () => {
    const { mail, lanes } = await setup();
    const ref = { accountId: 'a1', folder: 'INBOX', uidValidity: '5', uid: 7 };
    lanes.length = 0;
    await mail.ahead(() => mail.fetchRaw('u1', ref, 1e6)).catch(() => undefined);
    expect(lanes).toContain('sync');
    expect(lanes).not.toContain('read');
    lanes.length = 0;
    await mail.fetchRaw('u1', ref, 1e6).catch(() => undefined);
    expect(lanes).toContain('read');
  });
});

describe('search filters answered from the copy (26.12.41)', () => {
  const m = (over: Partial<import('../../shared/types.js').MessageSummary> = {}, internalDate = '2026-12-20T10:00:00Z') =>
    ({
      summary: {
        subject: 'Your FrankoLighting order',
        from: [{ name: 'FrankoLighting', address: 'orders@frankolighting.com' }],
        to: [{ name: 'Sam', address: 'sam@example.com' }],
        flagged: false,
        answered: false,
        hasAttachments: true,
        size: 3 * 1024 * 1024,
        date: internalDate,
        ...over,
      },
      sortTime: Date.parse(internalDate),
      internalDate,
    }) as never;
  it('knows which searches the copy can answer', async () => {
    const { fromCopy } = await import('../src/imap/mail.js');
    expect(fromCopy({ text: '', unread: false, filters: { from: 'franko' } })).toBe(true);
    expect(fromCopy({ text: 'order', unread: false, filters: { attachment: true } })).toBe(true);
    expect(fromCopy({ text: '', unread: false, filters: { body: 'invoice' } })).toBe(false);
    expect(fromCopy({ text: '', unread: true })).toBe(false); // a plain list, answered elsewhere
  });
  it('tests a message the way the mail server would', async () => {
    const { copyTest } = await import('../src/imap/mail.js');
    const now = new Date('2026-12-21T12:00:00Z');
    const t = (filters: object) => copyTest({ text: '', unread: false, filters }, now)!;
    expect(t({ from: 'franko' })(m())).toBe(true);
    expect(t({ from: 'ORDERS@frankolighting' })(m())).toBe(true);
    expect(t({ from: 'eaton' })(m())).toBe(false);
    expect(t({ to: 'sam@' })(m())).toBe(true);
    expect(t({ subject: 'order' })(m())).toBe(true);
    expect(t({ flagged: true })(m())).toBe(false);
    expect(t({ attachment: true, largerMb: 2 })(m())).toBe(true);
    expect(t({ largerMb: 5 })(m())).toBe(false);
    expect(t({ date: 'week' })(m())).toBe(true);
    expect(t({ date: 'week' })(m({}, '2026-11-01T10:00:00Z'))).toBe(false);
    expect(copyTest({ text: 'x', unread: false })).toBeUndefined();
  });
});
