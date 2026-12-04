// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-15: unsubscribe options and verification codes in the message detail.
// Modified by samschultzponsys, 2026-11-15: calendar invitations in the message detail.
// Modified by samschultzponsys, 2026-11-18: importance and read-receipt requests of a message.
// Modified by samschultzponsys, 2026-11-21: a text/plain part that is really HTML is shown as HTML.
// Modified by samschultzponsys, 2026-12-04: the code is taken from what the message shows (its HTML) when it has one.

import { looksLikeHtml } from '../imap/snippet.js';
import { convert } from 'html-to-text';
import { importanceOf, receiptAddressOf } from '../../../shared/importance.js';
import PostalMime from 'postal-mime';
import type { Address as PmAddress, Attachment, Email } from 'postal-mime';
import type { Address, AttachmentView, DomainName, MessageDetail } from '../../../shared/types.js';
import { sanitizeEmailHtml, type SanitizeOptions } from './sanitize.js';
import { findCode, mightHaveCode } from '../../../shared/codes.js';
import { parseUnsubscribe } from '../../../shared/unsubscribe.js';
import { findInvite, inviteView } from '../calendar/invites.js';

/** List-Unsubscribe options of a message (DreyMail). */
function unsubscribeOf(email: ParsedEmail) {
  const header = (name: string) => email.headers.find((h) => h.key.toLowerCase() === name)?.value ?? '';
  const lu = header('list-unsubscribe');
  return lu ? parseUnsubscribe(lu, header('list-unsubscribe-post')) : null;
}

export type ParsedEmail = Email;

const INLINE_IMAGE = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/i;
const MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024;

export function parseRaw(raw: Buffer | Uint8Array): Promise<ParsedEmail> {
  return PostalMime.parse(raw, { attachmentEncoding: 'arraybuffer', maxNestingDepth: 50 });
}

export function flattenAddresses(input: PmAddress | PmAddress[] | undefined): Address[] {
  if (!input) return [];
  const list = Array.isArray(input) ? input : [input];
  const out: Address[] = [];
  for (const a of list) {
    if (a.group) out.push(...a.group.map((m) => ({ name: m.name ?? '', address: m.address ?? '' })));
    else if (a.address) out.push({ name: a.name ?? '', address: a.address });
  }
  return out;
}

export function attachmentBytes(a: Attachment): Buffer {
  if (typeof a.content === 'string') return Buffer.from(a.content, a.encoding === 'base64' ? 'base64' : 'utf8');
  if (a.content instanceof ArrayBuffer) return Buffer.from(a.content);
  return Buffer.from(a.content.buffer, a.content.byteOffset, a.content.byteLength);
}

/** The invitation card's data; a broken calendar attachment never breaks reading the message. */
function safeInvite(email: ParsedEmail) {
  try {
    return inviteView(findInvite(email));
  } catch {
    return null;
  }
}

function normaliseCid(cid: string): string {
  return cid.trim().replace(/^<|>$/g, '').toLowerCase();
}

export function parseReferences(value: string | undefined): string[] {
  if (!value) return [];
  return value.match(/<[^<>\s]+>/g) ?? [];
}

export interface DetailMeta {
  accountId: string;
  folder: string;
  uid: number;
  uidValidity: string;
  flags: Set<string>;
  internalDate: Date | null;
}

export interface DetailOptions {
  allowRemote: boolean;
  resolveRemote: SanitizeOptions['resolveRemote'];
  /** Outcome of the sender-domain image allowlist (see imageAllowlist.ts). */
  allowlist?: {
    senderDomain: DomainName | null;
    allowedBy: DomainName | null;
    skipped: MessageDetail['allowlistSkipped'];
  };
}

/** Turn a parsed message into the view model sent to the browser, sanitizing any HTML. */
export function buildMessageDetail(email: ParsedEmail, meta: DetailMeta, opts: DetailOptions): MessageDetail {
  const usedCids = new Set<string>();
  const byCid = new Map<string, Attachment>();
  for (const a of email.attachments) if (a.contentId) byCid.set(normaliseCid(a.contentId), a);

  const resolveCid = (cid: string): string | null => {
    const key = normaliseCid(cid);
    const att = byCid.get(key);
    if (!att || !INLINE_IMAGE.test(att.mimeType)) return null;
    const bytes = attachmentBytes(att);
    if (bytes.length > MAX_INLINE_IMAGE_BYTES) return null;
    usedCids.add(key);
    return `data:${att.mimeType.toLowerCase()};base64,${bytes.toString('base64')}`;
  };

  let html: string | null = null;
  let css = '';
  let htmlStyle: MessageDetail['htmlStyle'] = null;
  let remoteContentBlocked = 0;
  // A text/plain part that is really HTML (some ticket systems send that) is shown as HTML, sanitized
  // like any other (DreyMail 11.7).
  const textIsHtml = !email.html && !!email.text && looksLikeHtml(email.text);
  const sourceHtml = email.html || (textIsHtml ? email.text! : '');
  const plainText = textIsHtml ? convert(email.text!, { wordwrap: false, selectors: [{ selector: 'img', format: 'skip' }, { selector: 'style', format: 'skip' }, { selector: 'head', format: 'skip' }] }) : (email.text ?? null);
  if (sourceHtml) {
    const s = sanitizeEmailHtml(sourceHtml, { allowRemote: opts.allowRemote, resolveRemote: opts.resolveRemote, resolveCid });
    html = s.html;
    css = s.css;
    htmlStyle = s.style;
    remoteContentBlocked = s.remoteBlocked;
  }

  const attachments: AttachmentView[] = email.attachments
    .map((a, index) => ({
      index,
      filename: a.filename || `attachment-${index + 1}${a.mimeType === 'message/rfc822' ? '.eml' : ''}`,
      mimeType: a.mimeType || 'application/octet-stream',
      size: attachmentBytes(a).length,
      inline: a.disposition === 'inline' || (!!a.contentId && usedCids.has(normaliseCid(a.contentId))),
      contentId: a.contentId ? normaliseCid(a.contentId) : null,
    }))
    // Inline images that were actually displayed in the body aren't listed as attachments,
    // nor the unnamed calendar part of an invitation (the invitation card shows it).
    .filter((a) => !(a.contentId && usedCids.has(a.contentId)))
    .filter((a) => !(a.mimeType === 'text/calendar' && /^attachment-\d+$/.test(a.filename)));

  const date = email.date ? new Date(email.date) : meta.internalDate;
  const rawHeaders = (email.headers ?? []).map((h) => `${h.key}: ${h.value}`).join('\n');
  const importance = importanceOf(rawHeaders);
  const receiptTo = receiptAddressOf(rawHeaders);
  return {
    accountId: meta.accountId,
    folder: meta.folder,
    uid: meta.uid,
    uidValidity: meta.uidValidity,
    messageId: email.messageId ?? null,
    inReplyTo: email.inReplyTo ?? null,
    references: parseReferences(email.references),
    subject: email.subject ?? '',
    from: flattenAddresses(email.from),
    to: flattenAddresses(email.to),
    cc: flattenAddresses(email.cc),
    bcc: flattenAddresses(email.bcc),
    replyTo: flattenAddresses(email.replyTo),
    date: (date && !Number.isNaN(date.getTime()) ? date : new Date(0)).toISOString(),
    seen: meta.flags.has('\\Seen'),
    flagged: meta.flags.has('\\Flagged'),
    text: plainText,
    html,
    css,
    htmlStyle,
    remoteContentBlocked,
    remoteContentLoaded: opts.allowRemote,
    senderDomain: opts.allowlist?.senderDomain ?? null,
    unsubscribe: unsubscribeOf(email),
    code: codeOf(email.subject ?? '', plainText ?? '', sourceHtml),
    invite: safeInvite(email),
    imagesAllowedBy: opts.allowlist?.allowedBy ?? null,
    allowlistSkipped: opts.allowlist?.skipped ?? null,
    attachments,
    ...(importance ? { importance } : {}),
    // Asked for a read receipt that wasn't answered yet ($MDNSent, RFC 3503), and not your own mail.
    receiptTo: receiptTo && !meta.flags.has('$MDNSent') && !meta.flags.has('\\Draft') ? receiptTo : null,
  };
}

const HTML_AS_TEXT = { wordwrap: false as const, selectors: [{ selector: 'a', options: { ignoreHref: true } }, { selector: 'img', format: 'skip' }, { selector: 'style', format: 'skip' }, { selector: 'head', format: 'skip' }] };

/**
 * The one-time code (26.12): looked for in what the message shows (its HTML, as text), and only in
 * its plain-text version when it has no HTML or nothing was found there. Senders' plain-text
 * versions can differ from what is shown (a member number where the code is).
 */
function codeOf(subject: string, plainText: string, sourceHtml: string): string | null {
  if (sourceHtml && mightHaveCode(subject, plainText || sourceHtml)) {
    const shown = findCode(subject, convert(sourceHtml.slice(0, 200_000), HTML_AS_TEXT));
    if (shown) return shown;
  }
  return findCode(subject, plainText);
}
