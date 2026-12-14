// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { describe, expect, it } from 'vitest';
import { rowMenuEntries, type RowMenuContext } from '../src/rowMenu';

/** Right-clicking a message in the list (26.12.11). */
const ctx = (c: Partial<RowMenuContext> = {}): RowMenuContext => ({
  count: 1,
  someUnread: true,
  someRead: false,
  someFlagged: false,
  someUnflagged: true,
  folderUse: 'inbox',
  oneAccount: true,
  hasSender: true,
  hasSubject: true,
  ...c,
});
const ids = (c?: Partial<RowMenuContext>) => rowMenuEntries(ctx(c)).map((e) => e.id);

describe("a message's right-click menu", () => {
  it('offers the usual things in the usual order for one message in the inbox', () => {
    expect(ids()).toEqual(['open', 'reply', 'replyAll', 'forward', 'read', 'flag', 'snooze', 'move', 'archive', 'delete', 'junk', 'findFrom', 'copyAddress', 'copySubject', 'original']);
    const lines = rowMenuEntries(ctx()).filter((e) => e.separator).map((e) => e.id);
    expect(lines).toEqual(['read', 'junk', 'copyAddress']);
  });

  it('offers whatever applies to several picked messages, and nothing that needs one', () => {
    expect(ids({ count: 3, someRead: true, someFlagged: true })).toEqual(['read', 'unread', 'flag', 'unflag', 'snooze', 'move', 'archive', 'delete', 'junk']);
    expect(ids({ count: 3, oneAccount: false, folderUse: null })).not.toContain('move');
  });

  it('fits the folder: Trash, Junk, Snoozed, Drafts and Sent', () => {
    expect(ids({ folderUse: 'trash' })).toEqual(expect.arrayContaining(['deleteForever']));
    expect(ids({ folderUse: 'trash' })).not.toEqual(expect.arrayContaining(['delete', 'archive', 'snooze', 'junk']));
    expect(ids({ folderUse: 'junk' })).toContain('notJunk');
    expect(ids({ folderUse: 'junk' })).not.toContain('junk');
    expect(ids({ folderUse: 'snoozed' })).toEqual(expect.arrayContaining(['unsnooze', 'snooze']));
    const drafts = rowMenuEntries(ctx({ folderUse: 'drafts' }));
    expect(drafts[0]).toEqual({ id: 'open', label: 'Edit draft' });
    expect(drafts.map((e) => e.id)).not.toEqual(expect.arrayContaining(['reply', 'snooze', 'archive', 'junk', 'findFrom']));
    expect(ids({ folderUse: 'sent' })).not.toEqual(expect.arrayContaining(['junk', 'findFrom']));
    expect(rowMenuEntries(ctx({ folderUse: 'sent' })).find((e) => e.id === 'copyAddress')?.label).toBe("Copy recipient's address");
  });

  it('leaves out copying what the message lacks', () => {
    expect(ids({ hasSender: false, hasSubject: false })).not.toEqual(expect.arrayContaining(['copyAddress', 'copySubject', 'findFrom']));
  });
});
