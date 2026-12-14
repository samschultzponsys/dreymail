// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { HOLD_MAX_MS, type AssistantRule } from '../../shared/assistant.js';
import { AssistantEngine, passing } from '../src/ai/engine.js';
import { AiClient, type FetchLike } from '../src/ai/providers.js';
import { AssistantStore } from '../src/ai/store.js';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';
import { heldBack, type HeldCheck } from '../src/routes/api.js';

/** New mail shown once sorted, mail never skipped, and cleanups that go on where they stopped (26.12.12). */

const secret = crypto.randomBytes(48).toString('base64');
const rule = (over: Partial<AssistantRule>): AssistantRule => ({ id: 'r', name: 'Rule', instructions: '', conditions: {}, actions: [{ type: 'read' }], enabled: true, ...over });

function setup(opts: { inbox?: number[]; dailyLimit?: number; aiFails?: (n: number) => { status: number; error: string } | null } = {}) {
  const store = new Store(':memory:', new Keyring(secret).credentialKey);
  const user = store.upsertUser('local', 'sam', '', 'Sam', 'sam');
  const acc = store.createAccount(user.id, { name: 'Work', displayName: 'Sam', email: 'sam@example.com', color: '#22d3ee', imap: { host: 'imap.example.com', port: 993, tls: 'tls', user: 'sam', password: 'pw' }, smtp: { host: 'smtp.example.com', port: 465, tls: 'tls', user: 'sam', password: 'pw' }, appendSent: true } as never);
  const ai = new AssistantStore(store);
  ai.setAccess(user.id, 'on');
  const connId = ai.saveConnection(user.id, null, { name: 'Local', preset: 'ollama', baseUrl: 'http://x/v1', model: 'm', apiKey: '', dailyLimit: opts.dailyLimit ?? 0 })!;
  ai.saveMailbox(user.id, { ...ai.mailbox(user.id, acc.id), connectionId: connId, enabled: true });
  let asked = 0;
  const f: FetchLike = async () => {
    asked++;
    const fail = opts.aiFails?.(asked);
    const status = fail?.status ?? 200;
    const json = fail ? { error: { message: fail.error } } : { choices: [{ message: { content: '{"rule": 1, "reason": "fits"}' } }] };
    return { ok: status < 400, status, json: async () => json, text: async () => JSON.stringify(json) };
  };
  const inbox = opts.inbox ?? [1, 2, 3];
  const read: number[] = [];
  const client = {
    capabilities: new Set<string>(),
    search: async () => [...inbox],
    fetchOne: async (uid: string) => (inbox.includes(Number(uid)) ? { uid: Number(uid), envelope: { from: [{ address: `s${uid}@example.com` }], subject: `Message ${uid}` }, internalDate: new Date() } : false),
  };
  const changed: string[] = [];
  const lanes: string[] = [];
  const engine = new AssistantEngine({
    store,
    ai,
    client: new AiClient(f),
    pool: {
      withMailbox: async (_u: string, _a: string, _f: string, fn: (c: typeof client, m: unknown) => unknown, lane = 'main') => {
        lanes.push(`mailbox:${lane}`);
        return fn(client, { uidValidity: 7n, exists: inbox.length });
      },
    } as never,
    mail: {
      applyAction: async (_u: string, _a: string, _f: string, _v: string, uids: number[], _action: unknown, lane = 'read') => {
        lanes.push(`action:${lane}`);
        await new Promise((r) => setTimeout(r, 5));
        read.push(...uids);
      },
    } as never,
    access: { can: () => true } as never,
    changed: (_u, a) => void changed.push(a),
    sleep: async () => undefined,
  });
  return { store, ai, engine, user, acc, read, changed, asked: () => asked, connId, lanes };
}

const scanDone = async (engine: AssistantEngine, userId: string, accountId: string) => {
  for (let i = 0; i < 200 && engine.scanStatus(userId, accountId).running; i++) await new Promise((r) => setTimeout(r, 5));
  return engine.scanStatus(userId, accountId);
};

describe('new mail held until the assistant has sorted it', () => {
  const check = (over: Partial<HeldCheck> = {}): HeldCheck => ({ holds: () => true, isHeld: () => false, checkedUpTo: () => ({ uidValidity: '7', lastUid: 10 }), ...over });
  const m = (uid: number, ageMs = 1000, folder = 'INBOX') => ({ accountId: 'a', folder, uid, uidValidity: '7', date: new Date(Date.now() - ageMs).toISOString() });

  it('hides inbox mail being sorted and fresh mail not yet checked, never anything else', () => {
    expect(heldBack(m(5), check({ isHeld: (_a, u) => u === 5 }))).toBe(true);
    expect(heldBack(m(5), check())).toBe(false);
    expect(heldBack(m(11), check())).toBe(true);
    expect(heldBack(m(11, HOLD_MAX_MS + 1000), check())).toBe(false);
    expect(heldBack(m(11), check({ holds: () => false }))).toBe(false);
    expect(heldBack(m(11, 1000, 'Archive'), check())).toBe(false);
    expect(heldBack(m(11), check({ checkedUpTo: () => ({ uidValidity: '8', lastUid: 10 }) }))).toBe(false);
    expect(heldBack(m(11), check({ checkedUpTo: () => null }))).toBe(false);
  });

  it('holds only with the assistant on, a rule and the setting on; shows the mail and tells the apps once done', async () => {
    const t = setup();
    expect(t.engine.holds(t.user.id, t.acc.id)).toBe(false); // no rule yet
    t.ai.saveRule(t.user.id, t.acc.id, null, { name: 'Read', instructions: '', conditions: {}, actions: [{ type: 'read' }], enabled: true });
    expect(t.engine.holds(t.user.id, t.acc.id)).toBe(true);
    t.engine.hold(t.user.id, t.acc.id, [2, 3]);
    expect(t.engine.isHeld(t.user.id, t.acc.id, 2)).toBe(true);
    expect(await t.engine.handleNew(t.user.id, t.acc.id, [2, 3])).toEqual([2, 3]);
    expect(t.engine.isHeld(t.user.id, t.acc.id, 2)).toBe(false);
    expect(t.changed).toEqual([t.acc.id]);
    t.ai.saveMailbox(t.user.id, { ...t.ai.mailbox(t.user.id, t.acc.id), holdNew: false });
    expect(t.engine.holds(t.user.id, t.acc.id)).toBe(false);
  });

  it('never holds longer than the limit', () => {
    vi.useFakeTimers();
    try {
      const t = setup();
      t.ai.saveRule(t.user.id, t.acc.id, null, { name: 'Read', instructions: '', conditions: {}, actions: [{ type: 'read' }], enabled: true });
      t.engine.hold(t.user.id, t.acc.id, [1]);
      vi.advanceTimersByTime(HOLD_MAX_MS + 1);
      expect(t.engine.isHeld(t.user.id, t.acc.id, 1)).toBe(false);
      vi.advanceTimersByTime(2000);
      expect(t.changed).toEqual([t.acc.id]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sorts mail that arrives while earlier mail is being sorted (it was skipped before)', async () => {
    const t = setup();
    t.ai.saveRule(t.user.id, t.acc.id, null, { name: 'Read', instructions: '', conditions: {}, actions: [{ type: 'read' }], enabled: true });
    const first = t.engine.handleNew(t.user.id, t.acc.id, [1]);
    const second = t.engine.handleNew(t.user.id, t.acc.id, [2, 3]);
    expect(await second).toEqual([2, 3]);
    expect(await first).toEqual([1]);
    expect(t.read).toEqual([1, 2, 3]);
  });
});

describe('sorting existing mail', () => {
  it("runs on the assistant's own connection and is listed for the corner indicator (26.12.15)", async () => {
    const t = setup({ inbox: [1, 2] });
    t.ai.saveRule(t.user.id, t.acc.id, null, { name: 'Ask', instructions: 'anything', conditions: {}, actions: [{ type: 'read' }], enabled: true });
    t.engine.startScan(t.user.id, t.acc.id, 5000);
    expect(t.engine.scansOf(t.user.id)).toMatchObject([{ accountId: t.acc.id, running: true }]);
    await scanDone(t.engine, t.user.id, t.acc.id);
    expect(t.lanes.length).toBeGreaterThan(0);
    // Never the connections for your own clicks ('main', 'read').
    expect(new Set(t.lanes)).toEqual(new Set(['mailbox:ai', 'action:ai']));
    expect(t.engine.scansOf(t.user.id)).toMatchObject([{ accountId: t.acc.id, running: false, done: 2, acted: 2 }]);
    expect(t.engine.scansOf('someone else')).toEqual([]);
  });

  it('stops at the daily limit and goes on from there next time, also after a restart', async () => {
    const t = setup({ inbox: [1, 2, 3, 4, 5], dailyLimit: 2 });
    t.ai.saveRule(t.user.id, t.acc.id, null, { name: 'Ask', instructions: 'anything', conditions: {}, actions: [{ type: 'read' }], enabled: true });
    t.engine.startScan(t.user.id, t.acc.id, 5000);
    let s = await scanDone(t.engine, t.user.id, t.acc.id);
    expect(s).toMatchObject({ done: 2, acted: 2, stoppedAtLimit: true, resumeChecked: 2 });
    expect(t.read).toEqual([5, 4]);

    // Next day: a higher limit; it goes on with 3, 2, 1 and then starts from the newest again.
    t.store.db.prepare('DELETE FROM ai_usage').run();
    t.engine.startScan(t.user.id, t.acc.id, 5000);
    s = await scanDone(t.engine, t.user.id, t.acc.id);
    expect(s).toMatchObject({ total: 3, done: 2, stoppedAtLimit: true });
    t.store.db.prepare('DELETE FROM ai_usage').run();
    t.ai.saveConnection(t.user.id, t.connId, { name: 'Local', preset: 'ollama', baseUrl: 'http://x/v1', model: 'm', apiKey: '', dailyLimit: 0 });
    t.engine.startScan(t.user.id, t.acc.id, 5000);
    s = await scanDone(t.engine, t.user.id, t.acc.id);
    expect(s).toMatchObject({ total: 1, done: 1, resumeChecked: 0 });
    expect(t.read).toEqual([5, 4, 3, 2, 1]);
  });

  it('waits out a busy AI service instead of giving up', async () => {
    const t = setup({ aiFails: (n) => (n === 2 ? { status: 429, error: 'Too many requests' } : null) });
    t.ai.saveRule(t.user.id, t.acc.id, null, { name: 'Ask', instructions: 'anything', conditions: {}, actions: [{ type: 'read' }], enabled: true });
    t.engine.startScan(t.user.id, t.acc.id, 100);
    const s = await scanDone(t.engine, t.user.id, t.acc.id);
    expect(s).toMatchObject({ done: 3, acted: 3, errors: 0 });
  });

  it('stops for a refused key, and tells passing trouble from lasting trouble', async () => {
    const t = setup({ aiFails: () => ({ status: 401, error: 'invalid key' }) });
    t.ai.saveRule(t.user.id, t.acc.id, null, { name: 'Ask', instructions: 'anything', conditions: {}, actions: [{ type: 'read' }], enabled: true });
    t.engine.startScan(t.user.id, t.acc.id, 100);
    const s = await scanDone(t.engine, t.user.id, t.acc.id);
    expect(s.done).toBe(0);
    expect(s.lastError).toMatch(/not accepted/);
    expect(passing(new Error('Rate limit reached: slow down (429)'))).toBe(true);
    expect(passing(new Error('Connection not available'))).toBe(true);
    expect(passing(new Error('Daily limit of 500 AI requests reached for "x"'))).toBe(false);
    expect(passing(new Error('The API key was not accepted (401)'))).toBe(false);
  });
});

describe('the assistant goes on after a restart (26.12.16)', () => {
  const rule = { name: 'Ask', instructions: 'anything', conditions: {}, actions: [{ type: 'read' as const }], enabled: true };

  it('a cleanup the server stopped in the middle of goes on at start', async () => {
    const t = setup({ inbox: [1, 2, 3, 4, 5] });
    t.ai.saveRule(t.user.id, t.acc.id, null, rule);
    // As left by a server that stopped after checking 5 and 4 of a run of 5.
    t.ai.setScanCursor(t.user.id, t.acc.id, { uidValidity: '7', below: 4, checked: 2 });
    t.ai.setScanRun(t.user.id, t.acc.id, 3);
    t.engine.resumeScans();
    const s = await scanDone(t.engine, t.user.id, t.acc.id);
    expect(s).toMatchObject({ total: 3, done: 3 });
    expect(t.read).toEqual([3, 2, 1]);
    expect(t.ai.scanRun(t.user.id, t.acc.id).left).toBe(0);
    t.engine.resumeScans(); // nothing left: nothing starts
    expect(t.engine.scanStatus(t.user.id, t.acc.id).running).toBe(false);
  });

  it('paused at the daily limit, it goes on by itself the next day; Stop ends that', async () => {
    const t = setup({ inbox: [1, 2, 3, 4, 5], dailyLimit: 2 });
    t.ai.saveRule(t.user.id, t.acc.id, null, rule);
    t.engine.startScan(t.user.id, t.acc.id, 5000);
    let s = await scanDone(t.engine, t.user.id, t.acc.id);
    expect(s).toMatchObject({ stoppedAtLimit: true, continuesTomorrow: true });
    expect(t.ai.scanRun(t.user.id, t.acc.id)).toMatchObject({ left: 3 });
    t.engine.resumeScans(); // still today
    expect(t.engine.scanStatus(t.user.id, t.acc.id).running).toBe(false);
    // The next day.
    t.store.db.prepare('DELETE FROM ai_usage').run();
    t.store.db.prepare("UPDATE ai_mailboxes SET scan_paused_day = '2000-01-01'").run();
    t.engine.resumeScans();
    s = await scanDone(t.engine, t.user.id, t.acc.id);
    expect(t.read).toEqual([5, 4, 3, 2]);
    expect(s.continuesTomorrow).toBe(true);
    t.engine.stopScan(t.user.id, t.acc.id);
    expect(t.engine.scanStatus(t.user.id, t.acc.id).continuesTomorrow).toBe(false);
    expect(t.ai.unfinishedScans()).toEqual([]);
  });

  it('new mail left unsorted by a restart is sorted at start', async () => {
    const t = setup({ inbox: [8, 9] });
    t.ai.saveRule(t.user.id, t.acc.id, null, rule);
    t.store.setInboxState(t.user.id, t.acc.id, '7', 9);
    // Noted when it arrived, never finished.
    t.ai.addPendingNew(t.user.id, t.acc.id, '7', [8, 9]);
    t.engine.resumeUnsorted();
    for (let i = 0; i < 100 && t.ai.pendingNew(t.user.id, t.acc.id); i++) await new Promise((r) => setTimeout(r, 5));
    expect(t.read).toEqual([8, 9]);
    expect(t.ai.pendingNew(t.user.id, t.acc.id)).toBeNull();
  });

  it('new mail is noted while it is sorted, and cleared after', async () => {
    const t = setup({ inbox: [8] });
    t.ai.saveRule(t.user.id, t.acc.id, null, rule);
    t.store.setInboxState(t.user.id, t.acc.id, '7', 8);
    const sorting = t.engine.handleNew(t.user.id, t.acc.id, [8]);
    expect(t.ai.pendingNew(t.user.id, t.acc.id)?.uids).toEqual([8]);
    await sorting;
    expect(t.ai.pendingNew(t.user.id, t.acc.id)).toBeNull();
  });

  it('a different inbox (UIDVALIDITY changed) drops what was noted', () => {
    const t = setup({ inbox: [8] });
    t.ai.saveRule(t.user.id, t.acc.id, null, rule);
    t.store.setInboxState(t.user.id, t.acc.id, '99', 8);
    t.ai.addPendingNew(t.user.id, t.acc.id, '7', [8]);
    t.engine.resumeUnsorted();
    expect(t.read).toEqual([]);
    expect(t.ai.pendingNew(t.user.id, t.acc.id)).toBeNull();
  });
});
