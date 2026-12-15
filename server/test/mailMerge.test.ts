// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { describe, expect, it } from 'vitest';
import { fillMerge, parseCsv, unknownPlaceholders } from '../../shared/merge.js';
import type { ComposePayload } from '../../shared/types.js';
import { MailMerge } from '../src/mail/merge.js';

describe('mail merge', () => {
  it('reads CSV with quotes, line breaks in fields, semicolons, and finds the address column', () => {
    const t = parseCsv('﻿Name;E-mail;Location\r\n"Lee, Ana";ana@x.example;"Main\nStreet"\r\nBo;bo@x.example;"Oak ""Ave"""\r\n\r\n');
    expect(t.headers).toEqual(['Name', 'E-mail', 'Location']);
    expect(t.emailColumn).toBe('E-mail');
    expect(t.rows).toEqual([
      { Name: 'Lee, Ana', 'E-mail': 'ana@x.example', Location: 'Main\nStreet' },
      { Name: 'Bo', 'E-mail': 'bo@x.example', Location: 'Oak "Ave"' },
    ]);
    expect(parseCsv('who,contact\nAna,ana@x.example').emailColumn).toBe('contact');
  });

  it('fills placeholders, escaping HTML in the text but not in the subject', () => {
    const row = { name: 'Ana <3', Location: 'Main St' };
    expect(fillMerge('Hi {{ Name }} at {{location}} {{missing}}', row, false)).toBe('Hi Ana <3 at Main St {{missing}}');
    expect(fillMerge('<p>Hi {{name}}</p>', row, true)).toBe('<p>Hi Ana &lt;3</p>');
    expect(unknownPlaceholders(['{{name}} {{ phone }}'], ['Name'])).toEqual(['phone']);
  });

  it('sends one message per row with its own address, skipping rows without one, and goes on after a failure', async () => {
    const sent: ComposePayload[] = [];
    const merge = new MailMerge(async (_u, p) => {
      if (p.to === 'bad@x.example') throw new Error('Mailbox unavailable');
      sent.push(p);
    }, async () => undefined);
    const payload = { accountId: 'a', to: '', cc: 'x@y.example', bcc: '', subject: 'Hello {{name}}', html: '<div>For {{name}}</div>', inReplyTo: null, references: [], forwardFrom: null, replaceDraft: null, answering: null } as ComposePayload;
    const rows = [{ email: 'ana@x.example', name: 'Ana' }, { email: 'not an address', name: 'X' }, { email: 'bad@x.example', name: 'Bad' }, { email: 'bo@x.example', name: 'Bo' }];
    merge.start('u', payload, [], rows, 'email');
    expect(() => merge.start('u', payload, [], rows, 'email')).toThrow(/already sending/);
    for (let i = 0; i < 50 && merge.status('u')!.running; i++) await new Promise((r) => setTimeout(r, 2));
    expect(sent.map((p) => [p.to, p.cc, p.subject, p.html])).toEqual([
      ['ana@x.example', '', 'Hello Ana', '<div>For Ana</div>'],
      ['bo@x.example', '', 'Hello Bo', '<div>For Bo</div>'],
    ]);
    expect(merge.status('u')).toMatchObject({ running: false, total: 3, sent: 2, skipped: 1, failed: [{ to: 'bad@x.example', error: 'Mailbox unavailable' }] });
    expect(() => merge.start('u', payload, [], [{ email: 'nope' }], 'email')).toThrow(/No addresses/);
  });
});
