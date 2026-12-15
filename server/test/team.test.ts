// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { folderNamed } from '../../shared/search.js';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';
import { Team } from '../src/team.js';

function setup() {
  const store = new Store(':memory:', new Keyring(crypto.randomBytes(48).toString('base64')).credentialKey);
  const account = (userId: string, email: string) =>
    store.createAccount(userId, { name: email, displayName: '', email, color: '#22d3ee', imap: { host: 'imap.example.com', port: 993, tls: 'tls', user: email, password: 'pw' }, smtp: { host: 'smtp.example.com', port: 465, tls: 'tls', user: email, password: 'pw' }, appendSent: true } as never);
  const ann = store.upsertUser('local', 'ann', '', 'Ann', 'ann');
  const bob = store.upsertUser('local', 'bob', '', 'Bob', 'bob');
  const eve = store.upsertUser('local', 'eve', '', 'Eve', 'eve');
  const annOrders = account(ann.id, 'orders@cafe.example');
  const bobOrders = account(bob.id, 'Orders@Cafe.example');
  const eveOwn = account(eve.id, 'eve@else.example');
  return { store, team: new Team(store), ann, bob, eve, annOrders, bobOrders, eveOwn };
}

const info = { subject: 'Order 42', sender: 'supplier@x.example', folder: 'INBOX', uidValidity: '1', uid: 7 };

describe('teams on a shared mailbox', () => {
  it('makes everyone with the same mailbox address a team, and only them', () => {
    const { team, ann, bob, eve, annOrders } = setup();
    const mailbox = team.mailboxOf(ann.id, annOrders.id)!;
    expect(mailbox).toBe('orders@cafe.example');
    expect(team.members(mailbox).map((m) => m.name)).toEqual(['Ann', 'Bob']);
    expect(team.hasTeam(ann.id)).toBe(true);
    expect(team.hasTeam(eve.id)).toBe(false);
    expect(team.mailboxOf(eve.id, annOrders.id)).toBeNull();
    expect(team.assign(ann.id, mailbox, '<m1@x>', { ...info, assignee: eve.id, status: 'open' })).toBe(false);
    expect(team.assign(ann.id, mailbox, '<m1@x>', { ...info, assignee: bob.id, status: 'open' })).toBe(true);
  });

  it('shares the assignment and notes with the team, and lists what is assigned', () => {
    const { team, ann, bob, bobOrders } = setup();
    const mailbox = 'orders@cafe.example';
    team.assign(ann.id, mailbox, '<m1@x>', { ...info, assignee: bob.id, status: 'open' });
    team.addNote(ann.id, mailbox, '<m1@x>', 'Bob, can you call them?');
    const seen = team.state(bob.id, mailbox, '<m1@x>');
    expect(seen).toMatchObject({ assignee: bob.id, status: 'open', by: ann.id });
    expect(seen.notes).toEqual([expect.objectContaining({ name: 'Ann', text: 'Bob, can you call them?', mine: false })]);
    // Only the writer can delete a note.
    expect(team.deleteNote(bob.id, seen.notes[0]!.id)).toBe(false);
    expect(team.deleteNote(ann.id, seen.notes[0]!.id)).toBe(true);
    const list = team.assigned(bob.id);
    expect(list).toEqual([expect.objectContaining({ accountId: bobOrders.id, subject: 'Order 42', assigneeName: 'Bob', byName: 'Ann', status: 'open' })]);
    team.assign(bob.id, mailbox, '<m1@x>', { ...info, assignee: bob.id, status: 'done' });
    expect(team.assigned(ann.id)[0]).toBeUndefined(); // neither assigned to Ann nor by her any more
    expect(team.assigned(bob.id)[0]!.status).toBe('done');
  });

  it("keeps a mailbox's other addresses, and only lets it send as them", () => {
    const { team, ann, eve, annOrders } = setup();
    expect(team.setAliases(eve.id, annOrders.id, ['x@y.example'])).toBe(false);
    team.setAliases(ann.id, annOrders.id, ['Info@Cafe.example', 'orders@cafe.example', 'info@cafe.example', '']);
    expect(team.aliases(ann.id)[annOrders.id]).toEqual(['info@cafe.example']);
    expect(team.allowedFrom(annOrders.id, annOrders.email, 'INFO@cafe.example')).toBe(true);
    expect(team.allowedFrom(annOrders.id, annOrders.email, 'orders@cafe.example')).toBe(true);
    expect(team.allowedFrom(annOrders.id, annOrders.email, 'boss@cafe.example')).toBe(false);
  });
});

describe('folders named', () => {
  it('matches the end of a folder path, case ignored', () => {
    expect(folderNamed('Locations/Main Street', '/', 'main street')).toBe(true);
    expect(folderNamed('Locations.Main Street', '.', 'Locations/Main Street')).toBe(true);
    expect(folderNamed('Locations/Main Street/Old', '/', 'Main Street')).toBe(false);
    expect(folderNamed('INBOX', '/', '')).toBe(false);
  });
});
