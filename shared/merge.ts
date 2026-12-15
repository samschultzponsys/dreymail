// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Mail merge (26.12.24): a CSV of recipients (a header row, then one row per person) and a message
// with {{column}} placeholders become one message per row. Used by the composer for the preview
// and by the server when it sends.

export const MERGE_MAX_ROWS = 500;

export interface MergeTable {
  headers: string[];
  rows: Record<string, string>[];
  /** The column with the addresses: one called email/e-mail/address, else the first holding an @. */
  emailColumn: string | null;
}

/** RFC 4180-ish CSV: quoted fields with "" escapes and line breaks; comma, semicolon or tab separated. */
export function parseCsv(text: string): MergeTable {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = [',', ';', '\t'].map((c) => [c, firstLine.split(c).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || record.length) {
    record.push(field);
    records.push(record);
  }
  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ''));
  const headers = (nonEmpty[0] ?? []).map((h, i) => h.trim() || `column${i + 1}`);
  const rows = nonEmpty.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').trim()])));
  const named = headers.find((h) => /^(e-?mail|email address|address|to)$/i.test(h));
  const emailColumn = named ?? headers.find((h) => rows.some((r) => /@/.test(r[h] ?? ''))) ?? null;
  return { headers, rows, emailColumn };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** {{column}} (case and spaces ignored) replaced by the row's value; unknown placeholders are left as they are. */
export function fillMerge(template: string, row: Record<string, string>, html: boolean): string {
  const byKey = new Map(Object.entries(row).map(([k, v]) => [k.trim().toLowerCase(), v]));
  return template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, name: string) => {
    const v = byKey.get(name.trim().toLowerCase());
    return v === undefined ? whole : html ? escapeHtml(v) : v.replace(/[\r\n]+/g, ' ');
  });
}

/** The placeholders a message uses that the table has no column for. */
export function unknownPlaceholders(texts: string[], headers: string[]): string[] {
  const known = new Set(headers.map((h) => h.trim().toLowerCase()));
  const out = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) if (!known.has(m[1]!.trim().toLowerCase())) out.add(m[1]!.trim());
  return [...out];
}
