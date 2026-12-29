// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// An event's message (26.12.50) split into text and links, for reading. Invitations reach a
// calendar in three shapes: plain text with web addresses; Outlook's text form of a formatted
// message, where a link is "its text<https://address>"; and Google's, which can be HTML. HTML is
// only ever turned into text and links here (never inserted into the page). Pure functions.

import { decodeEntities, linkify, type TextPart } from './mailto';

const HTML_RE = /<(?:a\s|br\b|\/?(?:p|div|span|ul|ol|li|b|i|u|strong|em|html|body)(?:\s[^<>]*)?>)/i;
const ANCHOR_RE = /<a\s(?:[^>]*?\s)?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi;
const ANGLE_RE = /<((?:https?:\/\/|mailto:|tel:)[^\s<>]+)>/gi;
const SAFE_RE = /^(?:https?:\/\/|mailto:|tel:)/i;
/** The text before a link is its label up to this long; past it, only the last word is. */
const MAX_LABEL = 80;

/** Google's redirect page (google.com/url?q=…) replaced with the address it leads to. */
export function directUrl(href: string): string {
  try {
    const u = new URL(href);
    if (/^(?:www\.)?google\.com$/i.test(u.hostname) && u.pathname === '/url') {
      const to = u.searchParams.get('q') ?? u.searchParams.get('url');
      if (to && /^https?:\/\//i.test(to)) return new URL(to).href;
    }
  } catch {
    // Not an address that can be read: left as it is.
  }
  return href;
}

const link = (href: string, text: string): TextPart => {
  const to = directUrl(href);
  return { href: to, text: text === href ? to : text, mailto: /^mailto:/i.test(to) };
};

/** Plain text: web and email addresses become links. */
const plain = (text: string): TextPart[] => linkify(text).map((p) => (typeof p === 'string' || p.mailto ? p : link(p.href, p.text)));

/** Splits the text in front of "<address>" into what comes before the link and the link's own text. */
function labelOf(before: string): [string, string] {
  if (!before || /\s$/.test(before)) return [before, ''];
  const word = /\S+$/.exec(before)![0];
  if (/:\/\/|@/.test(word)) return [before.slice(0, -word.length), word];
  // The phrase since the last separator or end of a sentence: "Need help? | Reset the PIN<…>".
  const phrase = /(?:^|[|•·:;>]|[.!?]\s)\s*([^|•·:;>]*?)$/.exec(before);
  let label = phrase?.[1] ?? word;
  const sentence = Math.max(...['. ', '! ', '? '].map((s) => label.lastIndexOf(s)));
  if (sentence >= 0) label = label.slice(sentence + 2).trimStart();
  if (!label || label.length > MAX_LABEL) label = word;
  return [before.slice(0, before.length - label.length), label];
}

function fromPlain(text: string): TextPart[] {
  const parts: TextPart[] = [];
  text.split('\n').forEach((line, i) => {
    if (i) parts.push('\n');
    let last = 0;
    for (const m of line.matchAll(ANGLE_RE)) {
      const [before, label] = labelOf(line.slice(last, m.index));
      parts.push(...plain(before), link(m[1]!, label || m[1]!));
      last = m.index + m[0].length;
    }
    parts.push(...plain(line.slice(last)));
  });
  return parts;
}

const htmlText = (html: string) =>
  decodeEntities(
    html
      .replace(/<(?:br|\/p|\/div|\/ul|\/ol|\/h[1-6]|\/tr)\b[^>]*>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '\n• ')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .replace(/&nbsp;/gi, ' '),
  );

function fromHtml(html: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of html.matchAll(ANCHOR_RE)) {
    parts.push(...plain(htmlText(html.slice(last, m.index))));
    const href = decodeEntities(m[1] ?? m[2] ?? '').trim();
    const text = htmlText(m[3]!).trim();
    if (SAFE_RE.test(href)) parts.push(link(href, text || href));
    else parts.push(text);
    last = m.index + m[0].length;
  }
  parts.push(...plain(htmlText(html.slice(last))));
  return parts;
}

/** An event's message as text and links, long runs of empty lines shortened. */
export function noteParts(notes: string): TextPart[] {
  const text = notes.replace(/\r\n?/g, '\n').trim();
  const parts = HTML_RE.test(text) ? fromHtml(text) : fromPlain(text);
  const out: TextPart[] = [];
  for (const p of parts) {
    const prev = out[out.length - 1];
    if (p === '') continue;
    if (typeof p === 'string' && typeof prev === 'string') out[out.length - 1] = prev + p;
    else out.push(p);
  }
  return out.map((p) => (typeof p === 'string' ? p.replace(/\n(?:[ \t]*\n){2,}/g, '\n\n') : p));
}

/** The web addresses in a text, each once. */
export const linksIn = (text: string): string[] => [...new Set(noteParts(text).flatMap((p) => (typeof p === 'string' || p.mailto ? [] : [p.href])))];
