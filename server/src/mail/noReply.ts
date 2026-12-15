// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// "Remind me if no reply" (26.12.24): a message sent with it is watched for N days. When the time
// is up, the mailbox is searched for a reply (a message whose In-Reply-To or References names it);
// with none, the sent message is flagged for follow-up due now, so the usual follow-up reminder
// comes on every device. Kept by Message-ID, like follow-ups.

import type { MessageRef } from '../../../shared/types.js';
import type { Store } from '../db.js';

export interface NoReplyRow {
  userId: string;
  accountId: string;
  messageId: string;
  subject: string;
  recipients: string;
  dueAt: number;
}

export interface NoReplyDeps {
  store: Store;
  /** True if any message in the mailbox answers this Message-ID. */
  hasReply: (userId: string, accountId: string, messageId: string) => Promise<boolean>;
  /** The sent copy of the message, to flag; null if it can't be found. */
  sentCopy: (userId: string, accountId: string, messageId: string) => Promise<MessageRef | null>;
  /** Flag it for follow-up due now (the reminder comes from there). */
  remind: (userId: string, row: NoReplyRow, ref: MessageRef | null) => void;
  now?: () => number;
}

export class NoReplyWatch {
  constructor(private readonly deps: NoReplyDeps) {}
  private get db() {
    return this.deps.store.db;
  }
  private now() {
    return this.deps.now?.() ?? Date.now();
  }

  watch(userId: string, accountId: string, messageId: string, info: { subject: string; recipients: string[] }, days: number) {
    if (!messageId || days < 1) return;
    this.db
      .prepare(
        `INSERT INTO noreply_watch (user_id, account_id, message_id, subject, recipients, due_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, account_id, message_id) DO UPDATE SET due_at = excluded.due_at`,
      )
      .run(userId, accountId, messageId, info.subject.slice(0, 300), info.recipients.join(', ').slice(0, 500), this.now() + Math.min(days, 60) * 86_400_000);
  }

  list(userId: string): NoReplyRow[] {
    return (this.db.prepare('SELECT * FROM noreply_watch WHERE user_id = ? ORDER BY due_at').all(userId) as unknown as Row[]).map(toRow);
  }

  cancel(userId: string, accountId: string, messageId: string): boolean {
    return this.db.prepare('DELETE FROM noreply_watch WHERE user_id = ? AND account_id = ? AND message_id = ?').run(userId, accountId, messageId).changes > 0;
  }

  /** Checks what is due. A mailbox that can't be read now is tried again on a later tick (for up to a week). */
  async tick(): Promise<number> {
    const now = this.now();
    const due = (this.db.prepare('SELECT * FROM noreply_watch WHERE due_at <= ? ORDER BY due_at LIMIT 50').all(now) as unknown as Row[]).map(toRow);
    let reminded = 0;
    for (const row of due) {
      try {
        if (!(await this.deps.hasReply(row.userId, row.accountId, row.messageId))) {
          this.deps.remind(row.userId, row, await this.deps.sentCopy(row.userId, row.accountId, row.messageId).catch(() => null));
          reminded++;
        }
        this.cancel(row.userId, row.accountId, row.messageId);
      } catch {
        if (now - row.dueAt > 7 * 86_400_000) this.cancel(row.userId, row.accountId, row.messageId);
      }
    }
    return reminded;
  }
}

interface Row {
  user_id: string;
  account_id: string;
  message_id: string;
  subject: string;
  recipients: string;
  due_at: number;
}
const toRow = (r: Row): NoReplyRow => ({ userId: r.user_id, accountId: r.account_id, messageId: r.message_id, subject: r.subject, recipients: r.recipients, dueAt: r.due_at });
