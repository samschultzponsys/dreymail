// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';
import { NoReplyWatch, type NoReplyRow } from '../src/mail/noReply.js';

function setup(replied: Set<string>, failing = new Set<string>()) {
  const store = new Store(':memory:', new Keyring(crypto.randomBytes(48).toString('base64')).credentialKey);
  const user = store.upsertUser('local', 'sam', '', 'Sam', 'sam');
  const acc = store.createAccount(user.id, { name: 'Work', displayName: '', email: 'sam@example.com', color: '#22d3ee', imap: { host: 'imap.example.com', port: 993, tls: 'tls', user: 'sam', password: 'pw' }, smtp: { host: 'smtp.example.com', port: 465, tls: 'tls', user: 'sam', password: 'pw' }, appendSent: true } as never);
  let now = 1_000_000;
  const reminded: [NoReplyRow, unknown][] = [];
  const watch = new NoReplyWatch({
    store,
    now: () => now,
    hasReply: async (_u, _a, id) => {
      if (failing.has(id)) throw new Error('offline');
      return replied.has(id);
    },
    sentCopy: async (_u, accountId, id) => (id === '<lost@x>' ? null : { accountId, folder: 'Sent', uid: 9, uidValidity: '1' }),
    remind: (_u, row, ref) => void reminded.push([row, ref]),
  });
  return { watch, u: user.id, a: acc.id, reminded, later: (ms: number) => (now += ms) };
}

describe('remind me if no reply', () => {
  it('reminds when nobody answered by the due time, not before, and not when someone did', async () => {
    const t = setup(new Set(['<answered@x>']));
    t.watch.watch(t.u, t.a, '<quiet@x>', { subject: 'Catering quote', recipients: ['chef@x.example'] }, 3);
    t.watch.watch(t.u, t.a, '<answered@x>', { subject: 'Order', recipients: ['b@x.example'] }, 3);
    t.watch.watch(t.u, t.a, '<lost@x>', { subject: 'Lost', recipients: ['c@x.example'] }, 3);
    expect(await t.watch.tick()).toBe(0);
    t.later(3 * 86_400_000);
    expect(await t.watch.tick()).toBe(2);
    expect(t.reminded.map(([r, ref]) => [r.subject, r.recipients, ref ? 'flagged' : 'notified'])).toEqual([
      ['Catering quote', 'chef@x.example', 'flagged'],
      ['Lost', 'c@x.example', 'notified'],
    ]);
    expect(t.watch.list(t.u)).toEqual([]);
  });

  it('tries a mailbox it cannot read again later, and gives up after a week', async () => {
    const t = setup(new Set(), new Set(['<m@x>']));
    t.watch.watch(t.u, t.a, '<m@x>', { subject: 'S', recipients: [] }, 1);
    t.later(86_400_000);
    await t.watch.tick();
    expect(t.watch.list(t.u)).toHaveLength(1);
    t.later(8 * 86_400_000);
    await t.watch.tick();
    expect(t.watch.list(t.u)).toHaveLength(0);
    expect(t.reminded).toEqual([]);
  });
});
