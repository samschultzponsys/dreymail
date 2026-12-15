// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Teams on a shared mailbox (26.12.24). Everyone on this server who has a mailbox with the same
// address (orders@restaurant.example added by each manager) is its team: they can assign a message
// to one of them, mark it done, and leave notes only the team sees. It is all kept by the mailbox's
// address and the message's Message-ID, so it follows the message wherever it is moved; the IMAP
// position (folder, UID) noted with it only helps to open it.

import type { AssignedItem, TeamMember, TeamState } from '../../shared/types.js';
import type { Store } from './db.js';

const norm = (a: string) => a.trim().toLowerCase();

export class Team {
  constructor(private readonly store: Store) {}
  private get db() {
    return this.store.db;
  }

  private name(userId: string | null): string {
    if (!userId) return '';
    const u = this.store.getUser(userId);
    return u ? u.displayName || u.name || u.username || u.email : '';
  }

  /** The address of one of the user's mailboxes, or null if it isn't theirs. */
  mailboxOf(userId: string, accountId: string): string | null {
    const a = this.store.listAccounts(userId).find((x) => x.id === accountId);
    return a ? norm(a.email) : null;
  }

  /** Everyone with a mailbox of this address. */
  members(mailbox: string): TeamMember[] {
    const rows = this.db.prepare('SELECT DISTINCT user_id FROM accounts WHERE lower(email) = ?').all(norm(mailbox)) as { user_id: string }[];
    return rows.map((r) => ({ id: r.user_id, name: this.name(r.user_id) })).sort((a, b) => a.name.localeCompare(b.name));
  }

  state(userId: string, mailbox: string, messageId: string): TeamState {
    const a = this.db.prepare('SELECT * FROM assignments WHERE mailbox = ? AND message_id = ?').get(mailbox, messageId) as
      | { assignee: string | null; status: string; by_user: string; at: number }
      | undefined;
    const notes = this.db.prepare('SELECT * FROM team_notes WHERE mailbox = ? AND message_id = ? ORDER BY id').all(mailbox, messageId) as { id: number; user_id: string; text: string; at: number }[];
    return {
      team: this.members(mailbox),
      assignee: a?.assignee ?? null,
      status: a?.status === 'done' ? 'done' : 'open',
      by: a?.by_user ?? null,
      at: a ? new Date(a.at).toISOString() : null,
      notes: notes.map((n) => ({ id: n.id, userId: n.user_id, name: this.name(n.user_id), text: n.text, at: new Date(n.at).toISOString(), mine: n.user_id === userId })),
    };
  }

  /** Assigns (or unassigns: null) a message and/or sets its status. False: the assignee isn't on the team. */
  assign(userId: string, mailbox: string, messageId: string, info: { assignee: string | null; status: 'open' | 'done'; subject: string; sender: string; folder: string; uidValidity: string; uid: number }): boolean {
    if (info.assignee && !this.members(mailbox).some((m) => m.id === info.assignee)) return false;
    this.db
      .prepare(
        `INSERT INTO assignments (mailbox, message_id, assignee, status, by_user, at, subject, sender, folder, uid_validity, uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (mailbox, message_id) DO UPDATE SET assignee = excluded.assignee, status = excluded.status, by_user = excluded.by_user, at = excluded.at,
           subject = excluded.subject, sender = excluded.sender, folder = excluded.folder, uid_validity = excluded.uid_validity, uid = excluded.uid`,
      )
      .run(mailbox, messageId, info.assignee, info.status, userId, Date.now(), info.subject.slice(0, 300), info.sender.slice(0, 300), info.folder, info.uidValidity, info.uid);
    return true;
  }

  addNote(userId: string, mailbox: string, messageId: string, text: string) {
    this.db.prepare('INSERT INTO team_notes (mailbox, message_id, user_id, text, at) VALUES (?, ?, ?, ?, ?)').run(mailbox, messageId, userId, text.slice(0, 4000), Date.now());
  }

  deleteNote(userId: string, id: number): boolean {
    return this.db.prepare('DELETE FROM team_notes WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
  }

  /** Messages assigned to the user, or by them, in any of their mailboxes; open ones first. */
  assigned(userId: string): AssignedItem[] {
    const mine = new Map(this.store.listAccounts(userId).map((a) => [norm(a.email), a.id]));
    if (!mine.size) return [];
    const rows = this.db
      .prepare(`SELECT * FROM assignments WHERE (assignee = ? OR by_user = ?) AND mailbox IN (${[...mine.keys()].map(() => '?').join(',')}) ORDER BY status = 'done', at DESC LIMIT 500`)
      .all(userId, userId, ...mine.keys()) as { mailbox: string; message_id: string; assignee: string | null; status: string; by_user: string; at: number; subject: string; sender: string; folder: string; uid_validity: string; uid: number }[];
    return rows.map((r) => ({
      accountId: mine.get(r.mailbox)!,
      mailbox: r.mailbox,
      messageId: r.message_id,
      subject: r.subject,
      sender: r.sender,
      folder: r.folder,
      uidValidity: r.uid_validity,
      uid: r.uid,
      status: r.status === 'done' ? 'done' : 'open',
      assignee: r.assignee,
      assigneeName: this.name(r.assignee),
      by: r.by_user,
      byName: this.name(r.by_user),
      at: new Date(r.at).toISOString(),
    }));
  }

  /** The user has a mailbox someone else on the server also has. */
  hasTeam(userId: string): boolean {
    return this.store.listAccounts(userId).some((a) => this.members(a.email).length > 1);
  }

  // ---- a mailbox's other addresses ----------------------------------------------------------

  aliases(userId: string): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const a of this.store.listAccounts(userId)) {
      out[a.id] = (this.db.prepare('SELECT address FROM account_aliases WHERE account_id = ? ORDER BY address').all(a.id) as { address: string }[]).map((r) => r.address);
    }
    return out;
  }

  setAliases(userId: string, accountId: string, addresses: string[]): boolean {
    const account = this.store.listAccounts(userId).find((a) => a.id === accountId);
    if (!account) return false;
    const list = [...new Set(addresses.map(norm).filter((x) => x && x !== norm(account.email)))].slice(0, 50);
    this.db.prepare('DELETE FROM account_aliases WHERE account_id = ?').run(accountId);
    for (const x of list) this.db.prepare('INSERT INTO account_aliases (account_id, address) VALUES (?, ?)').run(accountId, x);
    return true;
  }

  /** A From address this mailbox may send as: its own, or one of its other addresses. */
  allowedFrom(accountId: string, email: string, address: string): boolean {
    const a = norm(address);
    if (a === norm(email)) return true;
    return !!this.db.prepare('SELECT 1 FROM account_aliases WHERE account_id = ? AND address = ?').get(accountId, a);
  }
}
