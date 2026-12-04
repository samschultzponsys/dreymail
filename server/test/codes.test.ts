// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Codes picked like a person would (26.12): the one the message points at, not the first number.
import { describe, expect, it } from 'vitest';
import { findCode } from '../../shared/codes.js';
import { readableText } from '../../shared/previewText.js';

describe('one-time codes, picking the right number', () => {
  it('prefers the code on its own line over a member number near the top', () => {
    const text = "Sam's Club [https://www.samsclub.com/?ref=5800968]\nMember 5800968\n\nHere's your code, Rebecca\n\nWe received a request to send you this code.\n\nTo continue, use this 6-digit code:\n\n123227\n\nYou'll have 15 minutes to use it.";
    expect(findCode("Here's your code", text)).toBe('123227');
  });

  it('never takes a number from a link, an address or after #', () => {
    expect(findCode('Your code', 'Logo https://t.example.com/c?u=5800968&x=1\nYour code is 482913')).toBe('482913');
    expect(findCode('Verify', 'Ticket #551234 opened. Contact 123456@example.com')).toBeNull();
    expect(findCode('Sign in code', '<https://x.example/q?id=948372>')).toBeNull();
  });

  it('reads through preview padding written as HTML references', () => {
    const padded = 'Your code inside &zwnj;&nbsp;&#847; &zwnj;&nbsp;&#847; \nCode: 739 204';
    expect(findCode('Security', padded)).toBe('739204');
    expect(readableText('Hi&nbsp;there &zwnj;&#847;&#x200C;​͏!')).toBe('Hi there !');
    expect(readableText('Fish &amp; chips &unknown; &#0;')).toBe('Fish & chips &unknown; &#0;');
  });
});

describe('notifications with a code (26.12)', async () => {
  const { buildNotification } = await import('../src/push/notify.js');
  const { fcmData } = await import('../src/push/fcm.js');
  const { snippetFromPart } = await import('../src/imap/snippet.js');
  const account = { id: 'a1', name: 'Family' };
  const mail = { uid: 5, uidValidity: '1', from: { name: "Sam's Club", address: 'n@samsclub.example' }, subject: "Here's your code", snippet: 'To continue, use this code:\n\n123227', code: '123227' };

  it('puts the code first and hands it to the app', () => {
    const n = buildNotification(account, [mail], 'preview')!;
    expect(n.body.split('\n')[0]).toBe('Code 123227');
    expect(n.code).toBe('123227');
    expect(fcmData(n, { ...account, color: '#22d3ee' }).code).toBe('123227');
  });

  it('keeps the code out where the notification hides the text', () => {
    for (const content of ['full', 'minimal'] as const) {
      const n = buildNotification(account, [mail], content)!;
      expect(n.code).toBeUndefined();
      expect(n.body).not.toContain('123227');
    }
  });

  it('previews read without "&zwnj;&nbsp;" padding', () => {
    const raw = Buffer.from("Here's your code &zwnj;&nbsp;&#847; &zwnj;&nbsp;&#847; &zwnj;&nbsp;\n\nUse 123227 to continue.");
    const s = snippetFromPart(raw, { part: '1', type: 'text/plain', encoding: '7bit', charset: 'utf-8' }, false, { length: 1000, keepLines: true });
    expect(s).not.toMatch(/&\w+;|&#/);
    expect(s).toContain('Use 123227 to continue.');
  });
});
