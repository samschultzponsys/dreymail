// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// A message saved as a Word document (26.12.45): its printed header and body (HTML from the
// browser, the server's own sanitized copy of the message) turned into a .docx with text, links,
// tables and the pictures the message carries. Only pictures inside the HTML (data: addresses) are
// kept: the converter would otherwise download a picture from any address it is given.

import { ExportError } from './jxlEncode.js';

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Pictures only from inside the HTML; no srcset, no other kind of outside address. */
export function onlyCarriedPictures(html: string): string {
  return html
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const src = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const value = (src?.[1] ?? src?.[2] ?? src?.[3] ?? '').trim();
      return /^data:image\/(png|jpe?g|gif|bmp|webp);base64,/i.test(value) ? tag.replace(/\s(srcset|lowsrc|dynsrc)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '') : '';
    })
    .replace(/<(script|style|iframe|object|embed|svg|video|audio|link|meta)\b[\s\S]*?(<\/\1>|\/?>)/gi, '');
}

type Convert = (html: string, header: string | null, opts: Record<string, unknown>) => Promise<Buffer | ArrayBuffer | Uint8Array>;

export async function htmlToDocx(html: string, title: string): Promise<Buffer> {
  if (!html.trim()) throw new ExportError('Nothing to save');
  const { default: convert } = (await import('@turbodocx/html-to-docx')) as unknown as { default: Convert };
  const out = await convert(onlyCarriedPictures(html), null, {
    title: title.slice(0, 200) || 'Message',
    creator: 'DreyMail',
    font: 'Calibri',
    fontSize: 22,
    table: { row: { cantSplit: true } },
  });
  return Buffer.isBuffer(out) ? out : Buffer.from(out instanceof ArrayBuffer ? new Uint8Array(out) : out);
}
