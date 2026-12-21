// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Words for the search index in the mail cache (DreyMail 12.3). Text becomes a set of terms:
// words of letters and digits, lowercased, without accents, with simple English endings taken off
// ("printers", "printed" and "printing" all find "printer"/"print"). A search looks for messages
// that have every term of the query. The cache stores only keyed hashes of the terms, never the
// words (see store.ts).
//
// Since 26.12.36 the subject, names and addresses also find a search for the start of a word
// ("franko" finds "FrankoLighting") or a part of a joined-up name ("lighting" finds it too), as the
// mail servers' own searches do. Message content is still matched by whole words only.

/** Longest word indexed; longer runs (hashes, encoded data) are skipped. */
const MAX_WORD = 40;
/** Most terms kept from one message's text (headers always count). */
export const MAX_BODY_TERMS = 3000;

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** "printers" → "printer", "boxes" → "box", "tickets" → "ticket", "printing"/"printed" → "print". */
export function stem(w: string): string {
  if (/^\d+$/.test(w) || w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (/(?:ches|shes|xes|zes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/** The terms of a text, at most `limit` of them (first come). */
export function termsOf(text: string, limit = Infinity): Set<string> {
  const out = new Set<string>();
  for (const m of fold(text).matchAll(/[\p{L}\p{N}]+/gu)) {
    const w = m[0];
    if (w.length > MAX_WORD || (w.length < 2 && !/\d/.test(w))) continue;
    out.add(stem(w));
    if (out.size >= limit) break;
  }
  return out;
}

/** The terms a search for `q` needs (every one must be there). Empty: nothing indexable to look for. */
export function queryTerms(q: string): string[] {
  return [...termsOf(q)];
}

/** Prefix terms are marked so they never match a whole word's term. */
const PREFIX = '>';
/** Shortest start of a word that is searchable on its own. */
export const MIN_PREFIX = 3;
/** Longest start of a word kept (longer query words must match the whole word or a part). */
export const MAX_PREFIX = 16;

/** "FrankoLighting" → ["Franko", "Lighting"]; "eBay" → ["e", "Bay"]; "PDFFile" → ["PDF", "File"]. */
const joinedParts = (word: string) => word.split(/(?<=\p{Ll})(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})|(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/u);

/**
 * Extra terms for a message's headers (subject, names, addresses), beside termsOf: the parts of
 * joined-up words, and the starts of every word and part (MIN_PREFIX to MAX_PREFIX letters), so a
 * search for the start of a name finds it.
 */
export function headerTerms(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    if (m[0].length > MAX_WORD) continue;
    const word = fold(m[0]);
    const parts = joinedParts(m[0]).map(fold).filter((p) => p.length >= 2);
    if (parts.length > 1) for (const p of parts) out.add(stem(p));
    for (const w of new Set([word, ...parts])) {
      for (let n = MIN_PREFIX; n < Math.min(w.length, MAX_PREFIX + 1); n++) out.add(PREFIX + w.slice(0, n));
    }
  }
  return out;
}

/**
 * What a search for `q` looks for (26.12.36): per query word, the terms of which a message needs
 * any one: the word itself, or (for a word of MIN_PREFIX to MAX_PREFIX letters) a header word
 * starting with it. Every word must be found.
 */
export function queryGroups(q: string): string[][] {
  const out: string[][] = [];
  const seen = new Set<string>();
  for (const m of fold(q).matchAll(/[\p{L}\p{N}]+/gu)) {
    const w = m[0];
    if (w.length > MAX_WORD || (w.length < 2 && !/\d/.test(w)) || seen.has(w)) continue;
    seen.add(w);
    out.push(w.length >= MIN_PREFIX && w.length <= MAX_PREFIX ? [stem(w), PREFIX + w] : [stem(w)]);
  }
  return out;
}
