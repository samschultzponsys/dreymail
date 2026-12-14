// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { describe, expect, it } from 'vitest';
import type { AccountView, MessageDetail } from '../../shared/types';
import { composerFor } from '../src/replies';

/** Reply and Forward keep the original out of the editor (26.12.11): a big HTML mail there made Reply slow. */
describe('replying and forwarding', () => {
  const account = { id: 'a1', email: 'me@example.com' } as AccountView;
  const d = {
    accountId: 'a1',
    folder: 'INBOX',
    uid: 7,
    uidValidity: '1',
    messageId: '<m1@example.com>',
    inReplyTo: null,
    references: [],
    subject: 'Plans',
    from: [{ name: 'Ana', address: 'ana@example.com' }],
    to: [{ name: '', address: 'me@example.com' }],
    cc: [],
    bcc: [],
    replyTo: [],
    date: '2026-12-01T10:00:00Z',
    html: '<table><tr><td>Big newsletter</td></tr></table>',
    text: null,
    attachments: [],
  } as unknown as MessageDetail;

  it('starts a reply with an empty editor and the quoted message apart', () => {
    const init = composerFor('reply', d, account);
    expect(init.html).toBe('<div><br></div>');
    expect(init.quote).toMatch(/^<br><div>On .*, Ana &lt;ana@example.com&gt; wrote:<\/div><blockquote type="cite"><table>/);
    expect(init).toMatchObject({ to: 'Ana <ana@example.com>', subject: 'Re: Plans', inReplyTo: '<m1@example.com>' });
  });

  it('keeps a forwarded message apart too, with its header', () => {
    const init = composerFor('forward', d, account);
    expect(init.html).toBe('<div><br></div>');
    expect(init.quote).toContain('---------- Forwarded message ----------');
    expect(init.quote).toContain('Big newsletter');
  });

  it('puts a draft being edited back in the editor whole', () => {
    const init = composerFor('editDraft', d, account);
    expect(init.quote).toBeUndefined();
    expect(init.html).toContain('Big newsletter');
  });
});
