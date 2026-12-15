// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Reply templates (26.12.23): your own, or shared with everyone on this server (a team's catering
// quote, a supplier order). Plain text; [brackets] are blanks, filled in by you or by the AI from
// the message being answered.

import crypto from 'node:crypto';
import type { MailTemplate } from '../../shared/types.js';
import type { Store } from './db.js';

interface Row {
  id: string;
  user_id: string;
  shared: number;
  name: string;
  subject: string;
  body: string;
}

export class Templates {
  constructor(private readonly store: Store) {}

  private view(r: Row, userId: string): MailTemplate {
    const owner = this.store.getUser(r.user_id);
    return { id: r.id, name: r.name, subject: r.subject, body: r.body, shared: r.shared === 1, mine: r.user_id === userId, owner: owner?.displayName || owner?.name || '' };
  }

  /** Yours and everyone's shared ones, by name. */
  list(userId: string): MailTemplate[] {
    const rows = this.store.db.prepare('SELECT * FROM templates WHERE user_id = ? OR shared = 1 ORDER BY name COLLATE NOCASE').all(userId) as unknown as Row[];
    return rows.map((r) => this.view(r, userId));
  }

  get(userId: string, id: string): MailTemplate | null {
    const r = this.store.db.prepare('SELECT * FROM templates WHERE id = ? AND (user_id = ? OR shared = 1)').get(id, userId) as unknown as Row | undefined;
    return r ? this.view(r, userId) : null;
  }

  /** Creates (id null) or changes one of yours. Null: not yours or not found. */
  save(userId: string, id: string | null, t: { name: string; subject: string; body: string; shared: boolean }): string | null {
    if (id) {
      const res = this.store.db.prepare('UPDATE templates SET name = ?, subject = ?, body = ?, shared = ? WHERE id = ? AND user_id = ?').run(t.name, t.subject, t.body, t.shared ? 1 : 0, id, userId);
      return res.changes > 0 ? id : null;
    }
    const newId = crypto.randomUUID();
    this.store.db.prepare('INSERT INTO templates (id, user_id, shared, name, subject, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(newId, userId, t.shared ? 1 : 0, t.name, t.subject, t.body, Date.now());
    return newId;
  }

  delete(userId: string, id: string): boolean {
    return this.store.db.prepare('DELETE FROM templates WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
  }
}
