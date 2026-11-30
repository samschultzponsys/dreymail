// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// "Show original": a message's source as it came from the mail server, with a summary of the
// headers people look at when mail goes astray (who, when, and how SPF, DKIM and DMARC came out).

import type { AuthCheck, OriginalSummary } from '../../../shared/types.js';

/** How much of the source is shown on the page; the download is always the whole message. */
export const ORIGINAL_SHOWN_BYTES = 2 * 1024 * 1024;

/** The header section, unfolded: one [name, value] per header, in the order they appear (newest Received first). */
export function parseHeaders(raw: Buffer): [string, string][] {
  const text = raw.subarray(0, Math.min(raw.length, 512 * 1024)).toString('utf8');
  const end = text.search(/\r?\n\r?\n/);
  const head = end < 0 ? text : text.slice(0, end);
  const out: [string, string][] = [];
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && out.length) {
      out[out.length - 1]![1] += ` ${line.trim()}`;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    out.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return out;
}

/** Splits on `sep` outside "quotes" and (comments). */
function splitOutside(s: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '\\' && i + 1 < s.length) {
      cur += c + s[++i];
      continue;
    }
    if (c === '"' && depth === 0) quoted = !quoted;
    else if (!quoted && c === '(') depth++;
    else if (!quoted && c === ')' && depth > 0) depth--;
    if (c === sep && depth === 0 && !quoted) {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  return parts;
}

/**
 * The checks in one Authentication-Results header (RFC 8601), e.g.
 * `mx.example.com; spf=pass (…) smtp.mailfrom=a.com; dkim=pass header.d=a.com; dmarc=pass header.from=a.com`.
 */
export function parseAuthResults(value: string): { server: string; checks: AuthCheck[] } {
  const [first = '', ...rest] = splitOutside(value, ';');
  const checks: AuthCheck[] = [];
  for (const part of rest) {
    const comments: string[] = [];
    const bare = part.replace(/\(([^()]*)\)/g, (_, c: string) => {
      comments.push(c.trim());
      return ' ';
    });
    const m = /^\s*([a-z0-9_-]+)(?:\/[0-9]+)?\s*=\s*([a-z0-9_-]+)/i.exec(bare);
    if (!m) continue;
    const details: string[] = [];
    for (const p of bare.slice(m[0].length).matchAll(/([a-z0-9_.-]+)\s*=\s*("[^"]*"|[^\s;]+)/gi)) {
      // header.b is a few characters of the signature: noise here.
      if (p[1]!.toLowerCase() !== 'header.b') details.push(`${p[1]}=${p[2]}`);
    }
    checks.push({ method: m[1]!.toLowerCase(), result: m[2]!.toLowerCase(), details, comment: comments.filter(Boolean).join(' ') });
  }
  return { server: first.trim().split(/\s+/)[0] ?? '', checks };
}

/** The summary shown above the source. */
export function summarizeOriginal(raw: Buffer): OriginalSummary {
  const headers = parseHeaders(raw);
  const get = (name: string) => headers.find(([n]) => n.toLowerCase() === name)?.[1] ?? null;
  // The topmost Authentication-Results is the one the receiving server added; lower ones may have
  // been written by anyone along the way. Forwarded mail may carry only ARC results.
  const auth = get('authentication-results');
  const arc = auth ? null : get('arc-authentication-results');
  const parsed = auth ? parseAuthResults(auth) : arc ? parseAuthResults(arc.replace(/^\s*i=\d+\s*;/, '')) : null;
  return {
    messageId: get('message-id'),
    date: get('date'),
    from: get('from'),
    to: get('to'),
    subject: get('subject'),
    authServer: parsed?.server || null,
    authFromArc: !!arc,
    checks: parsed?.checks ?? [],
    hops: headers.filter(([n]) => n.toLowerCase() === 'received').length,
  };
}
