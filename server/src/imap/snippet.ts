// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-16: longer previews that keep their paragraphs (notifications).
// Modified by samschultzponsys, 2026-11-21: HTML sent as text/plain is read as HTML in previews.
// Modified by samschultzponsys, 2026-12-04: previews without HTML references written as text or invisible padding.

import type { MessageStructureObject } from 'imapflow';
import { convert } from 'html-to-text';
import { joinSurrogateReferences } from '../mail/sanitize.js';
import { readableText } from '../../../shared/previewText.js';

export interface TextPart {
  part: string;
  type: 'text/plain' | 'text/html';
  encoding: string;
  charset: string;
}

/** Bytes fetched per message to build a list snippet. */
export const SNIPPET_FETCH_BYTES = 3072;
const SNIPPET_LENGTH = 180;

function isAttachment(node: MessageStructureObject): boolean {
  return node.disposition?.toLowerCase() === 'attachment';
}

/** Find the best part to build a preview snippet from: text/plain first, then text/html. */
export function findTextPart(root: MessageStructureObject | undefined): TextPart | null {
  if (!root) return null;
  let plain: TextPart | null = null;
  let html: TextPart | null = null;
  const visit = (node: MessageStructureObject, depth: number) => {
    if (depth > 20 || (plain && html)) return;
    const type = node.type?.toLowerCase();
    if (node.childNodes?.length) {
      for (const child of node.childNodes) visit(child, depth + 1);
      return;
    }
    if (type === 'message/rfc822' || isAttachment(node)) return;
    const info = {
      part: node.part || '1',
      encoding: (node.encoding || '7bit').toLowerCase(),
      charset: node.parameters?.charset || 'utf-8',
    };
    if (type === 'text/plain' && !plain) plain = { ...info, type: 'text/plain' };
    if (type === 'text/html' && !html) html = { ...info, type: 'text/html' };
  };
  visit(root, 0);
  return plain ?? html;
}

/** Does the structure contain attachments (not counting inline images in HTML)? */
export function hasAttachments(root: MessageStructureObject | undefined): boolean {
  if (!root) return false;
  let found = false;
  const visit = (node: MessageStructureObject, depth: number) => {
    if (found || depth > 20) return;
    if (node.childNodes?.length) {
      for (const child of node.childNodes) visit(child, depth + 1);
      return;
    }
    const type = node.type?.toLowerCase() ?? '';
    if (isAttachment(node)) found = true;
    else if (node.dispositionParameters?.filename || node.parameters?.name) {
      if (!(node.disposition?.toLowerCase() === 'inline' && type.startsWith('image/'))) found = true;
    } else if (type === 'message/rfc822') found = true;
  };
  visit(root, 0);
  return found;
}

function decodeQuotedPrintable(input: Buffer): Buffer {
  const s = input.toString('latin1').replace(/=\r?\n/g, '');
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '=' && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) {
      out.push(Number.parseInt(s.slice(i + 1, i + 3), 16));
      i += 2;
    } else out.push(s.charCodeAt(i) & 0xff);
  }
  return Buffer.from(out);
}

function decodeCharset(bytes: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset.toLowerCase(), { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** Text that is really an HTML document or fragment, whatever its part says. */
export function looksLikeHtml(text: string): boolean {
  const head = text.slice(0, 2000).trimStart();
  if (/^(<!doctype\s+html|<html[\s>]|<\?xml[^>]*>\s*<!doctype\s+html)/i.test(head)) return true;
  // A fragment: several real block tags, opened and closed.
  const tags = head.match(/<\/?(?:html|head|body|div|p|br|table|tr|td|span|style|meta)\b[^>]*>/gi) ?? [];
  return tags.length >= 4 && tags.some((t) => t.startsWith('</'));
}

/**
 * Decode a (possibly truncated) body part fetched with a byte range into a short snippet.
 * Truncation may cut a base64 quantum, a QP escape or a multi-byte character, all of which are
 * tolerated.
 */
export function snippetFromPart(raw: Buffer, part: TextPart, alreadyDecoded = false, opts: { length?: number; keepLines?: boolean } = {}): string {
  let bytes = raw;
  if (!alreadyDecoded) {
    if (part.encoding === 'base64') {
      const clean = raw.toString('latin1').replace(/[^A-Za-z0-9+/]/g, '');
      bytes = Buffer.from(clean.slice(0, clean.length - (clean.length % 4)), 'base64');
    } else if (part.encoding === 'quoted-printable') {
      bytes = decodeQuotedPrintable(raw);
    }
  }
  let text = decodeCharset(bytes, part.charset);
  // Some senders (ticket systems, mostly) put HTML in a part labeled text/plain: read it as HTML
  // rather than showing the markup (DreyMail 11.7).
  if (part.type === 'text/html' || looksLikeHtml(text)) {
    // Strip any trailing partial tag before converting.
    text = text.replace(/<[^>]*$/, '');
    text = convert(joinSurrogateReferences(text), {
      wordwrap: false,
      selectors: [
        { selector: 'a', options: { ignoreHref: true } },
        { selector: 'img', format: 'skip' },
        { selector: 'style', format: 'skip' },
        { selector: 'head', format: 'skip' },
      ],
    });
  }
  // "&zwnj;&nbsp;" written as text and invisible preview padding read as nothing (26.12).
  text = readableText(text);
  const length = opts.length ?? SNIPPET_LENGTH;
  if (opts.keepLines) {
    // Longer previews (notifications): keep the paragraphs, and stop where the signature or the
    // quoted earlier message starts.
    const lines: string[] = [];
    for (const raw of text.replace(/\r/g, '').split('\n')) {
      const l = raw.replace(/[ \t\u00a0]+/g, ' ').trim();
      if (/^-- ?$/.test(raw) || /^On .{1,200} wrote:$/.test(l) || /^-{2,} ?Original Message ?-{2,}$/i.test(l) || /^From: .+/.test(l) && lines.length > 0) break;
      if (/^>/.test(l)) continue;
      lines.push(l);
    }
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, length);
  }
  return text
    .split('\n')
    .filter((l) => !/^\s*>/.test(l)) // drop quoted lines
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, length);
}
