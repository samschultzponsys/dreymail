// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

/**
 * Finds a one-time code (sign-in, verification, 2FA) in a message so it can be copied with one
 * click. Only near words that announce a code, so order numbers and prices aren't picked up.
 */

import { readableText } from './previewText.js';

const KEYWORD = /\b(code|codes|verification|verify|otp|one[- ]time|passcode|pass code|pin|security|sign[- ]?in|log[- ]?in|2fa|two[- ]factor|confirmation|confirm|token|kod|código|code de)\b/gi;
// Not after "#", "@" or "=" (order numbers, addresses, link parameters, 26.12).
const CANDIDATE = /(?<![\w$€£.,/:#@=&-])(\d{4,8}|\d{3}[ -]\d{3}|\d{2}[ -]\d{2}[ -]\d{2}|(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,8})(?![\w%.,/:@=&-])/g;
/** Just before a code: "code:", "passcode is", "PIN -". */
const ANNOUNCED = /(code|passcode|pin|otp|token)\b[^\n\w]{0,4}(is\b)?[^\n\w]{0,4}$/i;

/**
 * Not part of a longer run of digit groups ("Meeting ID: 730 9908 7625" holds no code) (DreyMail
 * 13.5).
 */
function standalone(source: string, at: number, length: number): boolean {
  return !/\d[ -]?$/.test(source.slice(Math.max(0, at - 2), at)) && !/^[ -]?\d/.test(source.slice(at + length, at + length + 2));
}

function clean(c: string): string {
  return c.replace(/[ -]/g, '');
}

function plausible(c: string): boolean {
  const d = clean(c);
  // A bare year is almost never a code.
  if (/^(19|20)\d\d$/.test(d)) return false;
  return true;
}

/** Worth a closer look: a code-ish word in the subject or near the start of the text. */
export function mightHaveCode(subject: string, text: string): boolean {
  KEYWORD.lastIndex = 0;
  if (KEYWORD.test(subject)) return true;
  KEYWORD.lastIndex = 0;
  return KEYWORD.test(text.slice(0, 20_000));
}

/** Text to look in: readable (no "&nbsp;" or invisible padding) and without links, whose numbers are never codes. */
function prepare(text: string): string {
  return readableText(text).replace(/\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi, ' ').replace(/\[[^\]\n]*\/[^\]\n]*\]/g, ' ');
}

interface Found {
  code: string;
  score: number;
  /** Subject first, then earlier in the text. */
  order: number;
}

/**
 * The code, or null. Looks in the subject and around code-ish words in the text, and of several
 * numbers prefers the one that looks most like the code (26.12): on a line of its own, or right
 * after "code:", rather than simply the first number near the top (an account number, a member
 * ID, a number in a link).
 */
export function findCode(subject: string, text: string): string | null {
  const subj = prepare(subject);
  const body = prepare(text.slice(0, 8000)).slice(0, 5000);
  const found: Found[] = [];
  const consider = (source: string, offset: number, from: number, to: number, base: number) => {
    const window = source.slice(from, to);
    CANDIDATE.lastIndex = 0;
    let c: RegExpExecArray | null;
    while ((c = CANDIDATE.exec(window))) {
      if (!plausible(c[1]!) || !standalone(window, c.index, c[0].length)) continue;
      const at = from + c.index;
      const lineStart = source.lastIndexOf('\n', at - 1) + 1;
      const lineEnd = source.indexOf('\n', at);
      const line = source.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim().replace(/[.!]$/, '');
      const code = clean(c[1]!);
      let score = base;
      if (line === c[1]) score += 3; // alone on its line
      if (ANNOUNCED.test(source.slice(Math.max(0, at - 24), at))) score += 2; // "code: 123456"
      if (code.length === 6) score += 1; // the usual length
      found.push({ code, score, order: offset + at });
    }
  };
  // "Security code" as the subject: a code alone near the start counts too.
  KEYWORD.lastIndex = 0;
  if (subj && KEYWORD.test(subj)) consider(body, 1e6, 0, 600, 1);
  [subj, body].forEach((source, i) => {
    if (!source) return;
    KEYWORD.lastIndex = 0;
    let m: RegExpExecArray | null;
    // Codes stand close to the word: "Your code is 123456", "123456 is your code".
    while ((m = KEYWORD.exec(source))) consider(source, i * 1e6, Math.max(0, m.index - 60), m.index + m[0].length + 80, 2);
  });
  if (!found.length) return null;
  found.sort((a, b) => b.score - a.score || a.order - b.order);
  return found[0]!.code;
}
