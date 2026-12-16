// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AssistantRule } from '../../shared/assistant.js';
import { AiSorter, cleanFolderName, matchFolder, sortPrompt, sortSummary, toOrder } from '../src/ai/aiSort.js';
import type { MessageView } from '../src/ai/engine.js';
import { AiError } from '../src/ai/providers.js';
import { AssistantStore } from '../src/ai/store.js';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';

const secret = crypto.randomBytes(48).toString('base64');

function setup(dailyLimit = 0) {
  const store = new Store(':memory:', new Keyring(secret).credentialKey);
  const user = store.upsertUser('local', 'sam', '', 'Sam', 'sam');
  const acc = store.createAccount(user.id, { name: 'Work', displayName: 'Sam', email: 'sam@example.com', color: '#22d3ee', imap: { host: 'imap.example.com', port: 993, tls: 'tls', user: 'sam', password: 'pw' }, smtp: { host: 'smtp.example.com', port: 465, tls: 'tls', user: 'sam', password: 'pw' }, appendSent: true } as never);
  const ai = new AssistantStore(store);
  const connId = ai.saveConnection(null, null, { name: 'Haiku', preset: 'ollama', baseUrl: 'http://x/v1', model: 'm', apiKey: '', dailyLimit })!;
  ai.saveMailbox(user.id, { accountId: acc.id, enabled: true, connectionId: connId, accuracy: 3, holdNew: true });
  return { store, ai, u: user.id, a: acc.id };
}

/** A mailbox on a fake mail server: tickets from one support address about three restaurants. */
function mailbox() {
  const boxes: Record<string, { uid: number; from: string; subject: string; text: string }[]> = {
    INBOX: [{ uid: 1, from: 'Mom <mom@family.example>', subject: 'Dinner?', text: 'Sunday?' }],
    Support: [
      { uid: 1, from: 'support@ponsys.com', subject: 'Ticket 101', text: 'The printer at Elm Street is down.' },
      { uid: 2, from: 'support@ponsys.com', subject: 'Ticket 102', text: 'Elm St: card reader replaced.' },
      { uid: 3, from: 'support@ponsys.com', subject: 'Ticket 103', text: 'Airport store: new menu pushed.' },
      { uid: 4, from: 'support@ponsys.com', subject: 'Ticket 104', text: 'Main Street POS update.' },
      { uid: 5, from: 'support@ponsys.com', subject: 'Ticket 105', text: 'Elm Street: printer fixed.' },
    ],
    'Locations/Elm Street': [],
  };
  const next: Record<string, number> = { INBOX: 2, Support: 6, 'Locations/Elm Street': 1 };
  const pool = {
    withMailbox: async (_u: string, _a: string, folder: string, fn: (c: unknown, mb: unknown) => unknown) => {
      const box = boxes[folder];
      if (!box) throw new Error(`no folder ${folder}`);
      const client = { search: async () => box.map((m) => m.uid) };
      return fn(client, { exists: box.length, uidValidity: 7n, uidNext: next[folder] });
    },
  };
  const mail = {
    listFolders: async () => ({
      accountId: 'x',
      folders: Object.keys(boxes).map((path) => ({ path, name: path.split('/').pop(), delimiter: '/', parentPath: '', specialUse: path === 'INBOX' ? 'inbox' : null, selectable: true, unread: 0, total: 0 })).concat([
        { path: 'Trash', name: 'Trash', delimiter: '/', parentPath: '', specialUse: 'trash', selectable: true, unread: 0, total: 0 },
      ]),
    }),
  };
  const moves: { from: string; uid: number; to: string }[] = [];
  const asked: string[] = [];
  const engine = {
    allowed: () => true,
    view: async (_u: string, _a: string, folder: string, uids: number[]): Promise<MessageView[]> =>
      uids.map((uid) => boxes[folder]!.find((m) => m.uid === uid)).filter((m) => !!m).map((m) => ({ uid: m.uid, uidValidity: '7', folder, from: m.from, to: '', subject: m.subject, date: new Date().toISOString(), hasAttachment: false, prompt: `From: ${m.from}\nSubject: ${m.subject}\n\n${m.text}` })),
    askAi: async (_c: unknown, feature: string, req: { system: string; user: string }) => {
      asked.push(`${feature}\n${req.system}\n${req.user}`);
      if (feature === 'suggest') {
        return {
          rules: [
            { existing: '', name: 'Elm Street', instructions: 'Tickets about the Elm Street restaurant (Elm St)', from: 'ponsys.com', to: '', subject: '', folder: 'Locations/Elm Street', note: 'Elm Street tickets', messages: 3 },
            { existing: 'RULE', name: '', instructions: '', from: '', to: '', subject: '', folder: '', note: 'After the location rules: it takes everything from support@', messages: 0 },
          ],
        };
      }
      // Sorting: by what the text says.
      const emails = req.user.split('\n\n---\n\n');
      return {
        answers: emails.map((e, i) => ({
          id: i + 1,
          folder: /Elm St/.test(e) ? 'Elm Street' : /Airport/.test(e) ? 'Airport' : /Dinner/.test(e) ? 'INBOX' : '',
          reason: /Elm St/.test(e) ? 'names Elm Street' : 'names the airport store',
        })),
      };
    },
    apply: async (_u: string, _a: string, m: { folder: string; uid: number }, actions: { type: string; folder: string }[]) => {
      moves.push({ from: m.folder, uid: m.uid, to: actions[0]!.folder });
      return [{ type: 'move', from: actions[0]!.folder, uidValidity: '7', uids: [100 + m.uid], to: m.folder }];
    },
    ensureFolder: async (_u: string, _a: string, name: string) => {
      boxes[name] = [];
      next[name] = 1;
      return name;
    },
  };
  return { pool, mail, engine, moves, asked, boxes };
}

const until = async (fn: () => boolean) => {
  for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 5));
};

describe('the AI sort (26.12.31)', () => {
  it('reads folder answers loosely but never invents one', () => {
    const allowed = ['INBOX', 'Locations/Elm Street', 'Locations/Airport', 'Archive/Airport'];
    expect(matchFolder('"locations/elm street"', allowed)).toBe('Locations/Elm Street');
    expect(matchFolder('Elm Street', allowed)).toBe('Locations/Elm Street');
    // Two folders end in "Airport": not a guess.
    expect(matchFolder('Airport', allowed)).toBeNull();
    expect(matchFolder('', allowed)).toBeNull();
    expect(cleanFolderName(' Locations / .Main St* / ')).toBe('Locations/Main St');
    expect(cleanFolderName('a/b/c/d/e/f')).toBe('a/b/c/d');
  });

  it('tells the AI to look past the sender, and to make folders only when allowed', () => {
    const p = sortPrompt({ focus: 'by restaurant location', folders: ['INBOX', 'Support'], newFolders: true, parent: 'Locations' });
    expect(p).toContain('by restaurant location');
    expect(p).toContain('not only the sender');
    expect(p).toContain('"Locations/Name"');
    expect(sortPrompt({ focus: '', folders: [], newFolders: false, parent: '' })).toContain('Only answer folders from the list');
  });

  it('goes through the folders picked (also one mail was sorted into), moves by what the mail says, makes a folder, and suggests an order', async () => {
    const { store, ai, u, a } = setup();
    const rule = ai.saveRule(u, a, null, { name: 'Ponsys support', instructions: '', conditions: { from: 'support@ponsys.com' }, actions: [{ type: 'move', folder: 'Support' }], enabled: true })!;
    const fake = mailbox();
    const sorter = new AiSorter({ store, ai, engine: fake.engine as never, pool: fake.pool as never, mail: fake.mail as never, sleep: async () => undefined });
    sorter.start(u, a, { folders: ['INBOX', 'Support'], limit: 100, focus: 'by restaurant location', newFolders: true, parent: 'Locations', accuracy: 3 });
    await until(() => !sorter.status(u, a).running);
    const s = sorter.status(u, a);
    expect(s.lastError).toBeNull();
    expect(s.total).toBe(6);
    expect(s.done).toBe(6);
    // Elm Street tickets to the existing folder (by its last part), the airport one to a new folder; the rest stays.
    expect(fake.moves).toEqual([
      { from: 'Support', uid: 5, to: 'Locations/Elm Street' },
      { from: 'Support', uid: 3, to: 'Locations/Airport' },
      { from: 'Support', uid: 2, to: 'Locations/Elm Street' },
      { from: 'Support', uid: 1, to: 'Locations/Elm Street' },
    ]);
    expect(s.moved).toBe(4);
    expect(s.created).toEqual(['Locations/Airport']);
    // Trash is never offered.
    expect(fake.asked[0]).not.toContain('- Trash');
    // Each move is in the History, undoable.
    expect(ai.listHistory(u, a).filter((h) => h.ruleName === 'AI sort' && h.undoable)).toHaveLength(4);
    // The suggestions: the new location rule above the broad sender rule (given by its id).
    const suggest = fake.asked.find((x) => x.startsWith('suggest'))!;
    expect(suggest).toContain(`[${rule}] Ponsys support: from: support@ponsys.com; no instructions`);
    expect(suggest).toContain('To "Locations/Elm Street": 3 emails');
    expect(s.suggestions).toHaveLength(2);
    // The AI's "RULE" id isn't one of the mailbox's: the real rule is kept after the new one.
    expect(s.suggestions![0]).toMatchObject({ rule: { name: 'Elm Street', conditions: { from: 'ponsys.com' }, actions: [{ type: 'move', folder: 'Locations/Elm Street' }] } });
    expect(s.suggestions![1]).toMatchObject({ existing: rule, name: 'Ponsys support' });

    // Taking it: the new rule is added and put first.
    const rules = sorter.applyOrder(u, a, [{ rule: { name: 'Elm Street', instructions: 'Tickets about Elm Street', conditions: { from: 'ponsys.com' }, actions: [{ type: 'move', folder: 'Locations/Elm Street' }], enabled: true } }, { existing: rule }]);
    expect(rules.map((r) => r.name)).toEqual(['Elm Street', 'Ponsys support']);
    expect(sorter.status(u, a).suggestions).toBeNull();
  });

  it('pauses at the daily limit and goes on where it stopped', async () => {
    const { store, ai, u, a } = setup();
    const fake = mailbox();
    let left = 1;
    const askAi = fake.engine.askAi;
    fake.engine.askAi = async (c, feature, req) => {
      if (feature === 'aisort' && left-- <= 0) throw new AiError('Daily limit of 1 AI requests reached for "Haiku"');
      return askAi(c, feature, req);
    };
    const sorter = new AiSorter({ store, ai, engine: fake.engine as never, pool: fake.pool as never, mail: fake.mail as never, sleep: async () => undefined });
    sorter.start(u, a, { folders: ['Support'], limit: 100, focus: '', newFolders: false, parent: '', accuracy: 4 });
    await until(() => !sorter.status(u, a).running);
    let s = sorter.status(u, a);
    expect(s).toMatchObject({ stoppedAtLimit: true, continuesTomorrow: true, canContinue: true, done: 4 });
    // The first request (4 messages at "Full": 5, 4, 3, 2) was answered; the next one hit the limit.
    expect(fake.moves.map((m) => m.uid)).toEqual([5, 2]);
    // Tomorrow (or now, with a higher limit): the one left.
    left = 10;
    sorter.continue(u, a);
    await until(() => !sorter.status(u, a).running);
    s = sorter.status(u, a);
    expect(s.done).toBe(5);
    expect(s.canContinue).toBeUndefined();
    // Without "make new folders", the airport ticket stays where it is.
    expect(fake.moves.map((m) => m.uid)).toEqual([5, 2, 1]);
  });

  it('keeps the mailbox\'s rules the AI left out, after the others', () => {
    const rules = [
      { id: 'r1', name: 'One', instructions: '', conditions: {}, actions: [], enabled: true },
      { id: 'r2', name: 'Two', instructions: '', conditions: {}, actions: [], enabled: true },
    ] as AssistantRule[];
    const order = toOrder({ rules: [{ existing: 'r2', name: '', instructions: '', from: '', to: '', subject: '', folder: '', note: 'first', messages: 0 }, { existing: 'r2', name: '', instructions: '', from: '', to: '', subject: '', folder: '', note: 'twice', messages: 0 }, { existing: '', name: 'X', instructions: '', from: '', to: '', subject: '', folder: 'Somewhere', note: '', messages: 3 }] }, rules, ['Somewhere']);
    // A new rule with neither instructions nor conditions would take everything: left out.
    expect(order.map((o) => ('existing' in o ? o.existing : o.rule.name))).toEqual(['r2', 'r1']);
    expect(sortSummary([{ sender: 'A <a@x.example>', subject: 'Hi', from: 'INBOX', to: 'F', reason: 'r' }])).toContain('from: a@x.example (1)');
  });
});
