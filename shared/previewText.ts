// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

/**
 * Cleans text for previews (the list, notifications) and for finding codes (26.12). Marketing mail
 * pads its preview line with invisible characters, and its plain-text version often carries HTML
 * character references as text ("&zwnj;&nbsp;&#847;…"), which showed as rows of "&…;" in
 * notifications.
 */

const NAMED: Record<string, string> = {
  nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
  zwnj: '', zwj: '', shy: '', lrm: '', rlm: '',
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sbquo: '‚', bdquo: '„',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·',
  copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢',
  laquo: '«', raquo: '»', deg: '°', times: '×',
};

/**
 * Characters that show nothing: zero-width spaces and joiners, the combining grapheme joiner and
 * soft hyphen used as preview padding, word joiners, the byte order mark, direction marks.
 */
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁤⁪-⁯ㅤ﻿ﾠ]/g;

/** "&nbsp;", "&#847;", "&#x200C;" written out as text: the characters they stand for. */
export function decodeCharRefs(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, (all, ref: string) => {
    if (ref[0] === '#') {
      const n = ref[1] === 'x' || ref[1] === 'X' ? Number.parseInt(ref.slice(2), 16) : Number.parseInt(ref.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : all;
    }
    const v = NAMED[ref.toLowerCase()];
    return v === undefined ? all : v;
  });
}

/** Text as a person would read it: character references decoded, invisible padding removed. */
export function readableText(text: string): string {
  return decodeCharRefs(text).replace(INVISIBLE, '').replace(/ /g, ' ');
}
