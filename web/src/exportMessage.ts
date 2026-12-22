// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Saving a message as a picture (PNG, JPG, JPEG XL), a PDF or a Word file (26.12.45). The message
// is laid out as it prints (its header, then the server's sanitized body, in a frame that runs no
// scripts) and drawn into a picture; the PDF holds that picture page by page (A4), cut between
// lines of text. Word gets the message itself (text, links, tables, pictures), converted by the
// server; JPEG XL is encoded by the server too (this page may not run WebAssembly).

import type { MessageDetail } from '../../shared/types';
import { printDocument } from './print';
import { androidDownloads, saveWithLink } from './download';

import { EXPORT_FORMATS, type ExportFormat } from './exportFormats';

export { EXPORT_FORMATS, type ExportFormat };

/** The width the message is laid out at (CSS pixels), about a printed page. */
export const LAYOUT_WIDTH = 800;
/** The tallest picture a browser draws safely (pixels on either side). */
const MAX_CANVAS_SIDE = 30_000;

/** The file's name: the subject, without characters file systems refuse. */
export function exportFileName(subject: string, ext: string): string {
  const base =
    subject
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '')
      .slice(0, 120) || 'message';
  return `${base}.${ext}`;
}

/** How much to enlarge the drawing: sharp (2×) unless the message is so long the picture would be too tall. */
export function drawScale(heightCss: number, widthCss = LAYOUT_WIDTH): number {
  return Math.max(0.25, Math.min(2, MAX_CANVAS_SIDE / Math.max(1, heightCss), MAX_CANVAS_SIDE / widthCss));
}

/**
 * Where to cut a tall picture into pages: each page `pageHeight` pixels at most, cut at a white
 * row in its lowest fifth when there is one (between lines of text) so no line is cut in half.
 * `isBlankRow(y)` says whether row y is blank.
 */
export function pageCuts(height: number, pageHeight: number, isBlankRow: (y: number) => boolean): { y: number; h: number }[] {
  const pages: { y: number; h: number }[] = [];
  let y = 0;
  const ph = Math.max(1, Math.floor(pageHeight));
  while (y < height) {
    let end = Math.min(height, y + ph);
    if (end < height) {
      const floor = end - Math.floor(ph / 5);
      for (let r = end - 1; r > floor; r--) {
        if (isBlankRow(r)) {
          end = r + 1;
          break;
        }
      }
    }
    pages.push({ y, h: end - y });
    y = end;
  }
  return pages;
}

const enc = new TextEncoder();

/** A PDF string: plain ASCII in (…), anything else as UTF-16 hex. */
function pdfText(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, (c) => `\\${c}`)})`;
  let hex = 'FEFF';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    const units = cp > 0xffff ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)] : [cp];
    for (const u of units) hex += u.toString(16).padStart(4, '0').toUpperCase();
  }
  return `<${hex}>`;
}

/** A4 in points, and the white space kept at the top and bottom of every page. */
export const PDF_PAGE = { width: 595.28, height: 841.89, margin: 28 };

/**
 * A PDF of pictures, one per page (JPEG, full width, from below the top margin of an A4 page).
 * Written by hand: a PDF of JPEG pages is a few objects, no library needed.
 */
export function buildPdf(
  pages: { jpeg: Uint8Array; width: number; height: number }[],
  opts: { title?: string; pageWidth?: number; pageHeight?: number; margin?: number; pixelWidth?: number } = {},
): Uint8Array {
  const W = opts.pageWidth ?? PDF_PAGE.width;
  const H = opts.pageHeight ?? PDF_PAGE.height;
  const M = opts.margin ?? PDF_PAGE.margin;
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === 'string' ? enc.encode(b) : b;
    chunks.push(bytes);
    length += bytes.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body();
    push('\nendobj\n');
  };
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  // 1 catalog, 2 pages, 3 info; then per page: page, contents, image.
  const pageIds = pages.map((_, i) => 4 + i * 3);
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  obj(3, () => push(`<< /Producer (DreyMail)${opts.title ? ` /Title ${pdfText(opts.title)}` : ''} >>`));
  pages.forEach((p, i) => {
    const id = pageIds[i]!;
    const pxWidth = opts.pixelWidth ?? p.width;
    const drawW = (p.width / pxWidth) * W;
    const drawH = (p.height / pxWidth) * W;
    const content = `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} 0 ${(H - M - drawH).toFixed(2)} cm /Im0 Do Q`;
    obj(id, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`));
    obj(id + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(id + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push('\nendstream');
    });
  });
  const count = 4 + pages.length * 3;
  const xref = length;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** The message's HTML for Word: the printed header and body, pictures only from the message itself. */
export function wordHtml(d: MessageDetail): string {
  const doc = printDocument(d);
  const body = doc.slice(doc.indexOf('<body>') + 6, doc.lastIndexOf('</body>'));
  // Only pictures carried in the message (data: addresses); nothing is fetched from elsewhere.
  return body.replace(/<img\b[^>]*>/gi, (tag) => (/\bsrc\s*=\s*["']?data:image\//i.test(tag) ? tag : ''));
}

/** Lays the message out in a hidden frame (no scripts) and draws it into a canvas. */
export async function drawMessage(d: MessageDetail): Promise<HTMLCanvasElement> {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-${LAYOUT_WIDTH * 3}px;top:0;width:${LAYOUT_WIDTH}px;height:200px;border:0;visibility:hidden;background:#fff`;
  const loaded = new Promise<void>((resolve) => (frame.onload = () => resolve()));
  frame.srcdoc = printDocument(d).replace('<body>', '<body style="background:#fff">');
  document.body.appendChild(frame);
  try {
    await loaded;
    const doc = frame.contentDocument;
    if (!doc) throw new Error("Couldn't lay out the message");
    await Promise.all(Array.from(doc.images).map((img) => (img.complete ? null : img.decode().catch(() => undefined))));
    await doc.fonts?.ready;
    const height = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
    frame.style.height = `${height}px`;
    const { domToCanvas } = await import('modern-screenshot');
    const drawn = await domToCanvas(doc.documentElement, { width: LAYOUT_WIDTH, height, scale: drawScale(height), backgroundColor: '#ffffff' });
    // Drawn on a canvas of the frame's document, which goes away with the frame: copied onto one of this page.
    const canvas = document.createElement('canvas');
    canvas.width = drawn.width;
    canvas.height = drawn.height;
    canvas.getContext('2d')?.drawImage(drawn, 0, 0);
    return canvas;
  } finally {
    frame.remove();
  }
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make the picture"))), type, quality));
}

async function postFile(url: string, blob: Blob, name: string): Promise<Response> {
  const form = new FormData();
  form.append('file', blob, name);
  const res = await fetch(url, { method: 'POST', body: form, credentials: 'same-origin', headers: { 'x-dreymail': '1' } });
  if (!res.ok) {
    let msg = `Couldn't save it (${res.status})`;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      /* not JSON */
    }
    throw new Error(msg);
  }
  return res;
}

async function pdfFrom(canvas: HTMLCanvasElement, title: string): Promise<Blob> {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error("Couldn't make the PDF");
  // The part of a page between its top and bottom margins, in pixels of the drawing.
  const pageHeight = canvas.width * ((PDF_PAGE.height - 2 * PDF_PAGE.margin) / PDF_PAGE.width);
  const w = canvas.width;
  // A row is blank when it is (nearly) white all along; read in bands, not row by row.
  const band = new Map<number, Uint8ClampedArray>();
  const BAND = 256;
  const isBlankRow = (y: number) => {
    const b = Math.floor(y / BAND);
    let data = band.get(b);
    if (!data) {
      data = ctx.getImageData(0, b * BAND, w, Math.min(BAND, canvas.height - b * BAND)).data;
      band.set(b, data);
    }
    const start = (y - b * BAND) * w * 4;
    for (let i = start; i < start + w * 4; i += 8) if (data[i]! < 245 || data[i + 1]! < 245 || data[i + 2]! < 245) return false;
    return true;
  };
  const pages = [];
  for (const cut of pageCuts(canvas.height, pageHeight, isBlankRow)) {
    band.clear();
    const page = document.createElement('canvas');
    page.width = w;
    page.height = cut.h;
    const pctx = page.getContext('2d')!;
    pctx.fillStyle = '#fff';
    pctx.fillRect(0, 0, w, cut.h);
    pctx.drawImage(canvas, 0, cut.y, w, cut.h, 0, 0, w, cut.h);
    const jpeg = new Uint8Array(await (await canvasBlob(page, 'image/jpeg', 0.92)).arrayBuffer());
    pages.push({ jpeg, width: w, height: cut.h });
  }
  return new Blob([buildPdf(pages, { title, pixelWidth: w }) as BlobPart], { type: 'application/pdf' });
}

/** Word: made by the server from the message's HTML (the converter needs Node). */
async function docxFrom(d: MessageDetail): Promise<Blob> {
  const type = EXPORT_FORMATS.find((f) => f.format === 'docx')!.mime;
  const res = await postFile(`/api/export/docx?title=${encodeURIComponent((d.subject || 'Message').slice(0, 200))}`, new Blob([wordHtml(d)], { type: 'text/html' }), 'message.html');
  return new Blob([await res.blob()], { type });
}

/** Makes the file (without saving it). */
export async function makeExport(d: MessageDetail, format: ExportFormat): Promise<Blob> {
  if (format === 'docx') return docxFrom(d);
  const canvas = await drawMessage(d);
  if (format === 'png') return canvasBlob(canvas, 'image/png');
  if (format === 'jpg') return canvasBlob(canvas, 'image/jpeg', 0.92);
  if (format === 'pdf') return pdfFrom(canvas, d.subject || 'Message');
  // JPEG XL: encoded by the server from a PNG.
  const png = await canvasBlob(canvas, 'image/png');
  const res = await postFile('/api/export/jxl', png, 'message.png');
  return new Blob([await res.blob()], { type: 'image/jxl' });
}

/** Makes the file and saves it: into the downloads, or in the Android app through its downloads. */
export async function exportMessage(d: MessageDetail, format: ExportFormat): Promise<string> {
  const info = EXPORT_FORMATS.find((f) => f.format === format)!;
  const name = exportFileName(d.subject || 'message', info.ext);
  const blob = await makeExport(d, format);
  const android = androidDownloads();
  if (android) {
    // Android's download manager fetches only web addresses: the server holds the file a few minutes.
    const res = await postFile('/api/export/hold', new Blob([blob], { type: info.mime }), name);
    const { url } = (await res.json()) as { url: string };
    const id = Number(android.download(new URL(url, location.href).href, name, info.mime));
    if (!(id >= 0)) throw new Error("The phone couldn't start the download");
  } else saveWithLink(blob, name);
  return name;
}
