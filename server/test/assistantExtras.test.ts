// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The assistant's additions of 26.12.24: hidden rules, notification actions, corrections, which
// messages a rule would take, and suggestions that learn from the owner's folders.

import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hiddenRules, type AssistantRule } from '../../shared/assistant.js';
import { AssistantEngine, notifies } from '../src/ai/engine.js';
import { countMatches, mailPatterns, patternLine } from '../src/ai/mailSuggest.js';
import { AiClient } from '../src/ai/providers.js';
import { AssistantStore } from '../src/ai/store.js';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';

const secret = crypto.randomBytes(48).toString('base64');
const rule = (over: Partial<AssistantRule>): AssistantRule => ({ id: 'r', name: 'Rule', instructions: '', conditions: {}, actions: [{ type: 'archive' }], enabled: true, ...over });

function setup() {
  const store = new Store(':memory:', new Keyring(secret).credentialKey);
  const user = store.upsertUser('local', 'sam', '', 'Sam', 'sam');
  const acc = store.createAccount(user.id, { name: 'Work', displayName: 'Sam', email: 'sam@example.com', color: '#22d3ee', imap: { host: 'imap.example.com', port: 993, tls: 'tls', user: 'sam', password: 'pw' }, smtp: { host: 'smtp.example.com', port: 465, tls: 'tls', user: 'sam', password: 'pw' }, appendSent: true } as never);
  const ai = new AssistantStore(store);
  return { store, ai, u: user.id, a: acc.id };
}

describe('rule order', () => {
  it('finds rules an earlier exact rule always takes first', () => {
    const vendor = rule({ id: 'v', name: 'Sysco', conditions: { from: 'sysco.com' } });
    const oak = rule({ id: 'o', name: 'Oak', conditions: { from: 'orders@sysco.com', to: 'oak@' } });
    const ai = rule({ id: 'x', name: 'AI rule', instructions: 'about Main St', conditions: { from: 'sysco.com' } });
    const other = rule({ id: 'm', name: 'Mom', conditions: { from: 'mom@' } });
    const hidden = hiddenRules([vendor, oak, ai, other]);
    expect(hidden.get('o')?.id).toBe('v');
    expect(hidden.get('x')?.id).toBe('v');
    expect(hidden.has('m')).toBe(false);
    // An AI rule above doesn't hide anything (it may say no); a switched-off one neither.
    expect(hiddenRules([ai, oak]).size).toBe(0);
    expect(hiddenRules([{ ...vendor, enabled: false }, oak]).size).toBe(0);
  });
});

describe('notification actions', () => {
  it('moved mail is quiet unless the rule says notify; silence keeps inbox mail quiet', () => {
    expect(notifies([{ type: 'star' }])).toBe(true);
    expect(notifies([{ type: 'move', folder: 'X' }])).toBe(false);
    expect(notifies([{ type: 'move', folder: 'X' }, { type: 'notify' }])).toBe(true);
    expect(notifies([{ type: 'read' }, { type: 'silence' }])).toBe(false);
  });
});

describe('corrections', () => {
  it('a move of mail a rule sorted is noted against the rule', async () => {
    const { store, ai, u, a } = setup();
    ai.addHistory(u, a, 'auto', { uid: 5, uidValidity: '1', folder: 'INBOX', subject: 'Order 12', from: 'orders@sysco.com', date: '', ruleId: 'r1', ruleName: 'Oak Ave', reason: '', actions: [{ type: 'move', folder: 'Locations/Oak' }] }, [
      { type: 'move', from: 'Locations/Oak', uidValidity: '7', uids: [42], to: 'INBOX' },
    ]);
    const engine = new AssistantEngine({ store, ai, client: new AiClient(async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '' })), pool: {} as never, mail: {} as never, access: { can: () => true } as never });
    await engine.observeAction(u, a, 'Locations/Oak', [42], { type: 'move', destination: 'Locations/Main' });
    await engine.observeAction(u, a, 'Locations/Oak', [43], { type: 'move', destination: 'Locations/Main' });
    const c = ai.corrections(u, a);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ ruleId: 'r1', ruleName: 'Oak Ave', count: 1 });
    expect(c[0]!.items[0]).toMatchObject({ sortedTo: 'Locations/Oak', movedTo: 'Locations/Main', subject: 'Order 12' });
    ai.dismissCorrections(u, a, 'r1');
    expect(ai.corrections(u, a)).toEqual([]);
  });
});

describe('which messages a rule would take', () => {
  it('exact rules: the mail server finds them, checked again here, no AI', async () => {
    const { store, ai, u, a } = setup();
    const msgs = [
      { uid: 3, envelope: { from: [{ address: 'orders@sysco.com' }], to: [{ address: 'oak@cafe.example' }], subject: 'Order 3' } },
      { uid: 2, envelope: { from: [{ name: 'Sysco', address: 'billing@other.example' }], to: [{ address: 'oak@cafe.example' }], subject: 'Hi' } },
      { uid: 1, envelope: { from: [{ address: 'orders@sysco.com' }], to: [{ address: 'oak@cafe.example' }], subject: 'Order 1' } },
    ];
    let query: Record<string, unknown> = {};
    const client = {
      search: async (q: Record<string, unknown>) => ((query = q), msgs.map((m) => m.uid)),
      fetchOne: async (uid: string) => msgs.find((m) => String(m.uid) === uid),
    };
    const pool = { withMailbox: async (_u: string, _a: string, _f: string, fn: (c: typeof client, mb: unknown) => unknown) => fn(client, { exists: 3, uidValidity: 1n }) };
    const engine = new AssistantEngine({ store, ai, client: new AiClient(async () => { throw new Error('no AI expected'); }), pool: pool as never, mail: {} as never, access: {} as never });
    const m = await engine.ruleMatches(u, a, { name: 'Sysco', instructions: '', conditions: { from: 'sysco.com' }, actions: [{ type: 'archive' }], enabled: true });
    expect(query).toMatchObject({ from: 'sysco.com' });
    expect(m.candidates).toBe(3);
    expect(m.items.map((d) => d.uid)).toEqual([3, 1]);
  });
});

describe('suggestions learn from folders', () => {
  it('folder mail is its own line, marked, and never counted as inbox mail', () => {
    const items = [
      { from: 'a@sysco.com', to: 'oak@x', subject: 'Order 1', snippet: '' },
      { from: 'a@sysco.com', to: 'oak@x', subject: 'Order 2', snippet: '', folder: 'Locations/Oak' },
    ];
    const p = mailPatterns(items);
    expect(p).toHaveLength(2);
    expect(p.map(patternLine).some((l) => l.includes('already filed in: Locations/Oak'))).toBe(true);
    expect(countMatches({ from: 'sysco.com' }, items)).toBe(1);
  });
});

describe('the weekly report (26.12.24)', () => {
  it('counts per rule what it sorted, undos, corrections and errors, from the past days only', () => {
    const { ai, u, a } = setup();
    const main = ai.saveRule(u, a, null, { name: 'Main Street', instructions: '', conditions: { to: 'main@' }, actions: [{ type: 'archive' }], enabled: true })!;
    ai.saveRule(u, a, null, { name: 'Never', instructions: '', conditions: { from: 'nobody@' }, actions: [{ type: 'archive' }], enabled: true });
    const d = (over: object) => ({ uid: 1, uidValidity: '1', folder: 'INBOX', subject: 's', from: 'f', date: '', ruleId: main, ruleName: 'Main Street', reason: '', actions: [], ...over });
    ai.addHistory(u, a, 'auto', d({}), []);
    const undone = ai.addHistory(u, a, 'scan', d({}), []);
    ai.markUndone(undone);
    ai.addHistory(u, a, 'auto', d({ ruleId: null, ruleName: '' }), []);
    ai.addHistory(u, a, 'auto', d({ ruleId: null, error: 'Daily limit reached' }), []);
    ai.addHistory(u, a, 'manual', d({}), []); // asked by hand: not the assistant's own sorting
    ai.addCorrection(u, a, { ruleId: main, ruleName: 'Main Street', sender: 'f', subject: 's', sortedTo: 'Main', movedTo: 'Oak' });
    const r = ai.report(u, a, 7);
    expect(r).toMatchObject({ days: 7, checked: 4, acted: 2, undone: 1, errors: 1, recentErrors: ['Daily limit reached'] });
    expect(r.rules.map((x) => [x.name, x.matched, x.undone, x.corrections])).toEqual([
      ['Main Street', 2, 1, 1],
      ['Never', 0, 0, 0],
    ]);
  });
});
