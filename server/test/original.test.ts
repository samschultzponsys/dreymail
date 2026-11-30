// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { describe, expect, it } from 'vitest';
import { parseAuthResults, summarizeOriginal } from '../src/mail/original.js';

const raw = (head: string) => Buffer.from(`${head.trim().replace(/\n/g, '\r\n')}\r\n\r\nHello\r\n`);

describe('Show original', () => {
  it('reads SPF, DKIM and DMARC from Authentication-Results', () => {
    const r = parseAuthResults(
      'mx.google.com; dkim=pass header.i=@example.com header.s=s1 header.b=AbCd; spf=pass (google.com: domain of a@example.com designates 192.0.2.1 as permitted sender; ok) smtp.mailfrom=a@example.com; dmarc=fail (p=REJECT sp=REJECT dis=NONE) header.from=example.com',
    );
    expect(r.server).toBe('mx.google.com');
    expect(r.checks.map((c) => `${c.method}=${c.result}`)).toEqual(['dkim=pass', 'spf=pass', 'dmarc=fail']);
    expect(r.checks[0]!.details).toEqual(['header.i=@example.com', 'header.s=s1']);
    // A semicolon inside a comment doesn't split the check.
    expect(r.checks[1]!.comment).toContain('192.0.2.1');
    expect(r.checks[2]!.comment).toBe('p=REJECT sp=REJECT dis=NONE');
  });

  it('summarizes the topmost Authentication-Results and the folded headers', () => {
    const s = summarizeOriginal(
      raw(`
Authentication-Results: mx.receiver.test;
	spf=softfail smtp.mailfrom=b.test;
	dkim=none
Received: from a by b
Received: from c by d
Authentication-Results: forged.test; dmarc=pass header.from=b.test
Message-ID: <1@b.test>
Date: Mon, 30 Nov 2026 10:00:00 +0000
From: Bee <bee@b.test>
To: me@receiver.test
Subject: Hello
 there
`),
    );
    expect(s).toMatchObject({ messageId: '<1@b.test>', subject: 'Hello there', from: 'Bee <bee@b.test>', authServer: 'mx.receiver.test', authFromArc: false, hops: 2 });
    expect(s.checks.map((c) => `${c.method}=${c.result}`)).toEqual(['spf=softfail', 'dkim=none']);
  });

  it('falls back to ARC results, and copes with none at all', () => {
    const arc = summarizeOriginal(raw('ARC-Authentication-Results: i=1; mx.example.net; dkim=pass header.d=x.test\nSubject: s'));
    expect(arc.authFromArc).toBe(true);
    expect(arc.authServer).toBe('mx.example.net');
    expect(arc.checks[0]).toMatchObject({ method: 'dkim', result: 'pass', details: ['header.d=x.test'] });
    expect(summarizeOriginal(raw('Subject: s')).checks).toEqual([]);
  });
});
