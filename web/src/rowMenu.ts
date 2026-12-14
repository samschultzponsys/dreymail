// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

/**
 * What right-clicking a message in the list offers (26.12.11), in the order mail apps use: the
 * message's own actions first (open, answer), then sorting it (read, flag, snooze, move, archive,
 * delete), then spam and finding related mail, then copying. On a row among several picked ones,
 * it acts on all of them. Kept free of React so it can be tested.
 */
import type { SpecialUse } from '../../shared/types';

export type RowMenuId =
  | 'open'
  | 'reply'
  | 'replyAll'
  | 'forward'
  | 'read'
  | 'unread'
  | 'flag'
  | 'unflag'
  | 'snooze'
  | 'unsnooze'
  | 'move'
  | 'archive'
  | 'delete'
  | 'deleteForever'
  | 'junk'
  | 'notJunk'
  | 'findFrom'
  | 'copyAddress'
  | 'copySubject'
  | 'original';

export interface RowMenuEntry {
  id: RowMenuId;
  label: string;
  /** A dividing line above it. */
  separator?: boolean;
}

export interface RowMenuContext {
  /** How many messages it acts on: 1, or the picked rows when the one clicked is among them. */
  count: number;
  /** Any of them unread / read, flagged / not. */
  someUnread: boolean;
  someRead: boolean;
  someFlagged: boolean;
  someUnflagged: boolean;
  /** The special use of the folder the message (or every picked one) is in, if any. */
  folderUse: SpecialUse | null;
  /** The picked messages are all of one account (Move needs that). */
  oneAccount: boolean;
  hasSender: boolean;
  hasSubject: boolean;
}

export function rowMenuEntries(c: RowMenuContext): RowMenuEntry[] {
  const single = c.count === 1;
  const use = c.folderUse;
  const out: RowMenuEntry[] = [];
  let sep = false;
  const add = (id: RowMenuId, label: string) => {
    out.push(sep && out.length ? { id, label, separator: true } : { id, label });
    sep = false;
  };
  const section = () => (sep = true);

  if (single) {
    add('open', use === 'drafts' ? 'Edit draft' : 'Open');
    if (use !== 'drafts') {
      add('reply', 'Reply');
      add('replyAll', 'Reply all');
      add('forward', 'Forward');
    }
    section();
  }
  if (c.someUnread) add('read', 'Mark as read');
  if (c.someRead) add('unread', 'Mark as unread');
  if (c.someUnflagged) add('flag', 'Flag');
  if (c.someFlagged) add('unflag', 'Remove flag');
  if (use === 'snoozed') add('unsnooze', 'Back to inbox');
  if (use !== 'trash' && use !== 'junk' && use !== 'drafts') add('snooze', use === 'snoozed' ? 'Snooze until…' : 'Snooze…');
  if (c.oneAccount) add('move', 'Move to…');
  if (use !== 'archive' && use !== 'trash' && use !== 'drafts') add('archive', 'Archive');
  add(use === 'trash' ? 'deleteForever' : 'delete', use === 'trash' ? 'Delete permanently' : 'Delete');
  section();
  if (use === 'junk') add('notJunk', 'Not spam');
  else if (use !== 'sent' && use !== 'drafts' && use !== 'trash') add('junk', 'Report spam');
  if (single && c.hasSender && use !== 'sent' && use !== 'drafts') add('findFrom', 'Find mail from this sender');
  if (single) {
    section();
    if (c.hasSender) add('copyAddress', use === 'sent' || use === 'drafts' ? "Copy recipient's address" : "Copy sender's address");
    if (c.hasSubject) add('copySubject', 'Copy subject');
    add('original', 'Show original');
  }
  return out;
}
