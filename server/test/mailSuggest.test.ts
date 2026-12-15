// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AssistantEngine } from '../src/ai/engine.js';
import { chunkLines, countMatches, mailPatterns, patternLine, subjectShape } from '../src/ai/mailSuggest.js';
import { AiClient, type FetchLike } from '../src/ai/providers.js';
import { AssistantStore } from '../src/ai/store.js';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';

const secret = crypto.randomBytes(48).toString('base64');

/** A user with one mailbox, its assistant on a shared AI connection (headers only). */
function setup(dailyLimit: number) {
  const store = new Store(':memory:', new Keyring(secret).credentialKey);
  const user = store.upsertUser('local', 'sam', '', 'Sam', 'sam');
  const acc = store.createAccount(user.id, { name: 'Work', displayName: 'Sam', email: 'sam@example.com', color: '#22d3ee', imap: { host: 'imap.example.com', port: 993, tls: 'tls', user: 'sam', password: 'pw' }, smtp: { host: 'smtp.example.com', port: 465, tls: 'tls', user: 'sam', password: 'pw' }, appendSent: true } as never);
  const ai = new AssistantStore(store);
  const connId = ai.saveConnection(null, null, { name: 'Local', preset: 'ollama', baseUrl: 'http://x/v1', model: 'm', apiKey: '', dailyLimit })!;
  ai.saveMailbox(user.id, { accountId: acc.id, enabled: false, connectionId: connId, accuracy: 1, holdNew: true });
  return { store, ai, u: user.id, a: acc.id };
}

describe('rules suggested from the mail itself (26.12.23)', () => {
  it('folds similar mail into one line: same sender and recipient, numbers and Re: stripped', () => {
    expect(subjectShape('Re: Order #1234 for 12/03/2026')).toBe('order ## for #');
    const items = [
      { from: 'Toast <orders@toast.example>', to: 'mainst@cafe.example', subject: 'Order 1001 – Main St', snippet: 'New order at Main Street' },
      { from: 'Toast <orders@toast.example>', to: 'mainst@cafe.example', subject: 'Order 1002 – Main St', snippet: 'New order at Main Street' },
      { from: 'Toast <orders@toast.example>', to: 'oak@cafe.example', subject: 'Order 2001 – Oak Ave', snippet: 'New order at Oak Avenue' },
      { from: 'Mom <mom@family.example>', to: 'me@cafe.example', subject: 'Dinner?', snippet: '' },
    ];
    const patterns = mailPatterns(items);
    expect(patterns).toHaveLength(3);
    expect(patterns[0]!.count).toBe(2);
    expect(patterns[0]!.snippets).toEqual(['New order at Main Street']);
    expect(patternLine(patterns[0]!)).toBe('2× | from: Toast <orders@toast.example> | to: mainst@cafe.example | subject: Order 1001 – Main St / Order 1002 – Main St | text: New order at Main Street');
    expect(countMatches({ from: 'toast.example', to: 'oak@' }, items)).toBe(1);
    expect(countMatches({ subject: 'main st' }, items)).toBe(2);
    expect(chunkLines(['aaaa', 'bbbb', 'cccc'], 10)).toEqual([['aaaa', 'bbbb'], ['cccc']]);
  });

  it('reads the inbox, asks once per part plus a merge, counts exact rules on the mail read and drops what fits nothing', async () => {
    const { store, ai, u, a } = setup(0);
    // 300 kinds of mail, twice each (long subjects), so the lines need more than one request.
    const msgs = Array.from({ length: 600 }, (_, i) => ({
      uid: i + 1,
      envelope: { from: [{ name: 'Vendor', address: `billing@vendor${i % 300}.example` }], to: [{ address: i % 2 ? 'oak@cafe.example' : 'mainst@cafe.example' }], subject: `Invoice for kitchen supplies and other things kind ${i % 300} ${'x'.repeat(80)}` },
    }));
    const client = {
      search: async () => msgs.map((m) => m.uid),
      fetchAll: async (range: string) => {
        const want = new Set(range.split(',').map(Number));
        return msgs.filter((m) => want.has(m.uid));
      },
    };
    const pool = { withMailbox: async (_u: string, _a: string, _f: string, fn: (c: typeof client, mb: unknown) => unknown) => fn(client, { exists: msgs.length, uidValidity: 1n }), folders: async () => [] };
    const prompts: string[] = [];
    const answer = {
      suggestions: [
        { name: 'Oak Avenue', instructions: '', from: '', to: 'oak@cafe.example', subject: '', actions: [{ type: 'move', folder: 'Locations/Oak Avenue', name: '' }], messages: 999, evidence: 'Mail to the Oak Avenue address' },
        { name: 'Main Street', instructions: 'Mail about the Main Street location', from: '', to: '', subject: '', actions: [{ type: 'move', folder: 'Locations/Main Street', name: '' }], messages: 120, evidence: 'Orders and invoices for Main Street' },
        { name: 'Nothing', instructions: '', from: 'nobody.example', to: '', subject: '', actions: [{ type: 'archive', folder: '', name: '' }], messages: 5, evidence: 'x' },
      ],
    };
    const f: FetchLike = async (_url, init) => {
      const body = JSON.parse(init.body!) as { messages: { role: string; content: string }[] };
      prompts.push(body.messages.map((m) => m.content).join('\n'));
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(answer) } }] }), text: async () => '' };
    };
    const engine = new AssistantEngine({ store, ai, client: new AiClient(f), pool: pool as never, mail: {} as never, access: {} as never, sleep: async () => undefined });
    engine.startMailSuggest(u, a, 5000, 'group by restaurant location');
    for (let i = 0; i < 100 && engine.mailSuggestStatus(u, a).running; i++) await new Promise((r) => setTimeout(r, 5));
    const s = engine.mailSuggestStatus(u, a);
    expect(s.error).toBeNull();
    expect(s.read).toBe(600);
    expect(s.patterns).toBe(300);
    expect(s.requests).toBeGreaterThan(2);
    expect(prompts).toHaveLength(s.requests);
    // The owner's hint goes with every request; the last one merges.
    expect(prompts.every((p) => p.includes('group by restaurant location'))).toBe(true);
    expect(prompts.at(-1)).toMatch(/Merge them/);
    expect(s.suggestions!.map((x) => [x.name, x.matches, x.matchesEstimated])).toEqual([
      ['Oak Avenue', 300, false],
      ['Main Street', 120, true],
    ]);
  });

  it('stays within the daily limit: only the most common kinds of mail are looked at', async () => {
    const { store, ai, u, a } = setup(1);
    const msgs = Array.from({ length: 400 }, (_, i) => ({ uid: i + 1, envelope: { from: [{ address: `a@s${i}.example` }], to: [], subject: `Kind ${i} ${'y'.repeat(100)}` } }));
    const client = { search: async () => msgs.map((m) => m.uid), fetchAll: async () => msgs };
    const pool = { withMailbox: async (_u: string, _a: string, _f: string, fn: (c: typeof client, mb: unknown) => unknown) => fn(client, { exists: 1, uidValidity: 1n }), folders: async () => [] };
    let calls = 0;
    const f: FetchLike = async () => {
      calls++;
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"suggestions": []}' } }] }), text: async () => '' };
    };
    const engine = new AssistantEngine({ store, ai, client: new AiClient(f), pool: pool as never, mail: {} as never, access: {} as never });
    engine.startMailSuggest(u, a, 400, '');
    for (let i = 0; i < 100 && engine.mailSuggestStatus(u, a).running; i++) await new Promise((r) => setTimeout(r, 5));
    const s = engine.mailSuggestStatus(u, a);
    expect(calls).toBe(1);
    expect(s.requests).toBe(1);
    expect(s.note).toMatch(/daily limit/);
    expect(s.suggestions).toEqual([]);
    expect(() => engine.startMailSuggest(u, a, 400, '')).toThrow(/Daily limit/);
  });

  it('asks again in halves when an answer runs out of room, then merges', async () => {
    const { store, ai, u, a } = setup(0);
    const msgs = Array.from({ length: 60 }, (_, i) => ({ uid: i + 1, envelope: { from: [{ address: `a@s${i}.example` }], to: [], subject: `Kind ${i}` } }));
    const client = { search: async () => msgs.map((m) => m.uid), fetchAll: async () => msgs };
    const pool = { withMailbox: async (_u: string, _a: string, _f: string, fn: (c: typeof client, mb: unknown) => unknown) => fn(client, { exists: 1, uidValidity: 1n }), folders: async () => [] };
    const prompts: string[] = [];
    const f: FetchLike = async (_url, init) => {
      const text = (JSON.parse(init.body!) as { messages: { content: string }[] }).messages.map((m) => m.content).join('\n');
      prompts.push(text);
      // The whole inbox at once is too much; each half fits.
      if (prompts.length === 1) return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"suggestions": [' }, finish_reason: 'length' }] }), text: async () => '' };
      const suggestions = [{ name: `Group ${prompts.length}`, instructions: 'Mail of this kind', from: '', to: '', subject: '', actions: [{ type: 'archive', folder: '', name: '' }], messages: 10, evidence: 'x' }];
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ suggestions }) } }] }), text: async () => '' };
    };
    const engine = new AssistantEngine({ store, ai, client: new AiClient(f), pool: pool as never, mail: {} as never, access: {} as never, sleep: async () => undefined });
    engine.startMailSuggest(u, a, 400, '');
    for (let i = 0; i < 100 && engine.mailSuggestStatus(u, a).running; i++) await new Promise((r) => setTimeout(r, 5));
    const s = engine.mailSuggestStatus(u, a);
    expect(s.error).toBeNull();
    expect(prompts).toHaveLength(4);
    expect(prompts[1]).toMatch(/first half/);
    expect(prompts[2]).toMatch(/second half/);
    expect(prompts[3]).toMatch(/Merge them/);
    expect(s.suggestions!.map((x) => x.name)).toEqual(['Group 4']);
    // The bottom-corner card's list: progress and how many, without the suggestions themselves.
    expect(engine.mailSuggestsOf(u)).toEqual([expect.objectContaining({ accountId: a, running: false, suggested: 1 })]);
    expect(engine.mailSuggestsOf(u)[0]).not.toHaveProperty('suggestions');
  });
});
