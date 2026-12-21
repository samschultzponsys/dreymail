// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Words for the search index in the mail cache (DreyMail 12.3). Text becomes a set of terms:
// words of letters and digits, lowercased, without accents, with simple English endings taken off
// ("printers", "printed" and "printing" all find "printer"/"print"). A search looks for messages
// that have every term of the query. The cache stores only keyed hashes of the terms, never the
// words (see store.ts).
//
// Since 26.12.37 the subject, names and addresses are also searched for any part of them
// ("franko" or "lighting" finds "FrankoLighting", "@franko" its address), as the mail servers' own
// searches do (MailCache.searchText). Message content is still matched by whole words only.

/** Longest word indexed; longer runs (hashes, encoded data) are skipped. */
const MAX_WORD = 40;
/** Most terms kept from one message's text (headers always count). */
export const MAX_BODY_TERMS = 3000;

export const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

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

/** Shortest piece of a query word matched anywhere inside the subject, names and addresses. */
export const MIN_INFIX = 3;

/**
 * A search for `q` as pieces (26.12.37): each whitespace-separated piece of the query (an address,
 * a part of one, a word) with what finds it: anywhere inside the subject, names and addresses
 * (`text`, null when too short), or else its words in the index (`groups`).
 * Every piece must be found.
 */
export function queryPieces(q: string): { text: string | null; groups: string[][] }[] {
  const out: { text: string | null; groups: string[][] }[] = [];
  for (const raw of q.trim().split(/\s+/)) {
    const groups = queryTerms(raw).map((t) => [t]);
    const text = fold(raw).replace(/^["'(<]+|[">),;:!?']+$/g, '');
    if (!groups.length && text.length < MIN_INFIX) continue;
    out.push({ text: text.length >= MIN_INFIX ? text : null, groups });
  }
  return out;
}
