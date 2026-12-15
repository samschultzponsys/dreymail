// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-17: single line spacing (new messages, replies and forwards start with <div> lines, not <p>s).
// Modified by samschultzponsys, 2026-12-14: the message replied to or forwarded is kept out of the editor (init.quote).
// Modified by samschultzponsys, 2026-12-15: replies remember the addresses the mail was sent to (init.sentTo), for the From address.

import type { AccountView, Address, MessageDetail } from '../../shared/types';
import type { ComposerInit } from './components/Composer';
import type { ReplyKind } from './components/Reader';
import type { MailtoFields } from './mailto';
import { escapeHtml, formatAddress, formatFullDate, prefixSubject, textToHtml, toRef } from './util';

const list = (addrs: Address[]) => addrs.map(formatAddress).join(', ');

function dedupe(addrs: Address[], exclude: Set<string>): Address[] {
  const seen = new Set(exclude);
  return addrs.filter((a) => {
    const k = a.address.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** The original message body as quotable HTML (server-sanitized HTML, or escaped text). */
function originalBody(d: MessageDetail): string {
  return d.html ?? textToHtml(d.text ?? '');
}

export function blankComposer(account: AccountView): ComposerInit {
  return {
    accountId: account.id,
    to: '',
    cc: '',
    bcc: '',
    subject: '',
    // Lines as <div>s, like Gmail and Outlook: a <p> gets a blank line's margin in every mail client.
    html: '<div><br></div>',
    inReplyTo: null,
    references: [],
    forwardFrom: null,
    forwardAttachments: [],
    replaceDraft: null,
    answering: null,
  };
}

/** A new message filled in from a mailto: link. The body is plain text. */
export function composerForMailto(fields: MailtoFields, account: AccountView): ComposerInit {
  return {
    ...blankComposer(account),
    to: fields.to,
    cc: fields.cc,
    bcc: fields.bcc,
    subject: fields.subject,
    html: fields.body ? `<div>${textToHtml(fields.body)}</div>` : '<div><br></div>',
  };
}

export function composerFor(kind: ReplyKind, d: MessageDetail, account: AccountView): ComposerInit {
  const base = { ...blankComposer(account), sentTo: [...d.to, ...d.cc].map((a) => a.address.toLowerCase()) };
  const ref = toRef(d);
  if (kind === 'editDraft') {
    return {
      ...base,
      to: list(d.to),
      cc: list(d.cc),
      bcc: list(d.bcc),
      subject: d.subject,
      html: originalBody(d),
      inReplyTo: d.inReplyTo,
      references: d.references,
      forwardFrom: ref,
      forwardAttachments: d.attachments.filter((a) => !a.inline),
      replaceDraft: ref,
    };
  }

  const who = d.from[0] ? escapeHtml(formatAddress(d.from[0])) : 'someone';
  if (kind === 'forward') {
    const header = [
      '---------- Forwarded message ----------',
      `From: ${list(d.from)}`,
      `Date: ${formatFullDate(d.date)}`,
      `Subject: ${d.subject}`,
      `To: ${list(d.to)}`,
      ...(d.cc.length ? [`Cc: ${list(d.cc)}`] : []),
    ]
      .map(escapeHtml)
      .join('<br>');
    return {
      ...base,
      subject: prefixSubject('Fwd', d.subject),
      quote: `<br><div>${header}</div><div>${originalBody(d)}</div>`,
      references: d.messageId ? [...d.references, d.messageId] : d.references,
      forwardFrom: ref,
      forwardAttachments: d.attachments.filter((a) => !a.inline),
    };
  }

  const self = new Set([account.email.toLowerCase()]);
  const primary = d.replyTo.length ? d.replyTo : d.from;
  let to = primary;
  let cc: Address[] = [];
  if (kind === 'replyAll') {
    // Replying to your own sent message: reply to its original recipients.
    const fromSelf = d.from.some((a) => self.has(a.address.toLowerCase()));
    to = dedupe(fromSelf ? d.to : [...primary, ...d.to], self);
    cc = dedupe(d.cc, new Set([...self, ...to.map((a) => a.address.toLowerCase())]));
  } else if (d.from.some((a) => self.has(a.address.toLowerCase()))) {
    to = d.to;
  }
  return {
    ...base,
    to: list(to),
    cc: list(cc),
    subject: prefixSubject('Re', d.subject),
    quote: `<br><div>On ${escapeHtml(formatFullDate(d.date))}, ${who} wrote:</div><blockquote type="cite">${originalBody(d)}</blockquote>`,
    inReplyTo: d.messageId,
    references: d.messageId ? [...d.references, d.messageId] : d.references,
    answering: ref,
  };
}
