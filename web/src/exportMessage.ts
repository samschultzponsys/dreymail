// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Saving a message as a picture (PNG, JPG, JPEG XL), a PDF or a Word file (26.12.45). The message
// is laid out as it prints (its header, then the server's sanitized body, in a frame that runs no
// scripts) and drawn into a picture; the PDF holds that picture page by page (A4), cut between
// lines of text, with its text laid invisibly over the picture so it can be selected, searched
// and copied (26.12.46). Word gets the message itself (text, links, tables, pictures), converted by the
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

/** A line of text on a PDF page, in points from the bottom left: where it starts, its baseline, its size and how wide it is. */
export interface PdfText {
  str: string;
  x: number;
  y: number;
  size: number;
  width: number;
}

/** Each character of the invisible text is half an em wide; each line is stretched to its measured width. */
const GLYPH_WIDTH = 500;
/** Characters per font: the text's fonts are simple (one byte a character), so 255 each. */
const PER_FONT = 255;

/** A ToUnicode CMap: a font's character codes (1 byte) to the characters they stand for. */
function toUnicodeCMap(chars: string[]): string {
  const pairs = chars.map((ch, i) => {
    let u = '';
    for (const unit of ch.split('')) u += unit.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase();
    return `<${(i + 1).toString(16).padStart(2, '0').toUpperCase()}> <${u}>`;
  });
  const blocks: string[] = [];
  for (let i = 0; i < pairs.length; i += 100) blocks.push(`${Math.min(100, pairs.length - i)} beginbfchar\n${pairs.slice(i, i + 100).join('\n')}\nendbfchar`);
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<00> <FF>',
    'endcodespacerange',
    ...blocks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
}

/**
 * A PDF of pictures, one per page (JPEG, full width, from below the top margin of an A4 page),
 * each with its text laid over it invisibly (text render mode 3, as scanned documents with OCR
 * text are), so it can be selected, searched and copied. Written by hand: a few objects, no
 * library needed. The text's fonts are Type 3 fonts defined in the PDF itself, with empty glyphs
 * (nothing to embed, nothing drawn); each character code maps to its Unicode character
 * (ToUnicode), which is what selecting and copying read.
 */
export function buildPdf(
  pages: { jpeg: Uint8Array; width: number; height: number; text?: PdfText[] }[],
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
  const stream = (n: number, data: string) => {
    const bytes = enc.encode(data);
    obj(n, () => {
      push(`<< /Length ${bytes.length} >>\nstream\n`);
      push(bytes);
      push('\nendstream');
    });
  };
  // Every character gets a font (number) and a code in it, in the order they first appear.
  const chars: string[] = [];
  const where = new Map<string, number>();
  /** The text as runs of one font each: [font, hex codes]. */
  const encodeText = (str: string): [number, string][] => {
    const out: [number, string][] = [];
    for (const ch of str) {
      let i = where.get(ch);
      if (i === undefined) {
        i = chars.length;
        chars.push(ch);
        where.set(ch, i);
      }
      const font = Math.floor(i / PER_FONT);
      const code = ((i % PER_FONT) + 1).toString(16).padStart(2, '0');
      const last = out[out.length - 1];
      if (last && last[0] === font) last[1] += code;
      else out.push([font, code]);
    }
    return out;
  };
  const contents = pages.map((p) => {
    const pxWidth = opts.pixelWidth ?? p.width;
    const drawW = (p.width / pxWidth) * W;
    const drawH = (p.height / pxWidth) * W;
    let c = `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} 0 ${(H - M - drawH).toFixed(2)} cm /Im0 Do Q`;
    const lines = (p.text ?? []).filter((t) => t.str.trim() && t.size > 0 && t.width > 0);
    if (lines.length) {
      c += '\nBT 3 Tr';
      for (const t of lines) {
        const parts = encodeText(t.str);
        const n = parts.reduce((k, [, hex]) => k + hex.length / 2, 0);
        if (!n) continue;
        const stretch = (t.width / ((n * GLYPH_WIDTH * t.size) / 1000)) * 100;
        c += `\n${stretch.toFixed(2)} Tz 1 0 0 1 ${t.x.toFixed(2)} ${t.y.toFixed(2)} Tm`;
        for (const [font, hex] of parts) c += ` /F${font + 1} ${t.size.toFixed(2)} Tf <${hex}> Tj`;
      }
      c += '\nET';
    }
    return c;
  });
  const fonts = Math.ceil(chars.length / PER_FONT);
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  // 1 catalog, 2 pages, 3 info, 4 the empty glyph; per font: the font and its ToUnicode; then per
  // page: page, contents, image.
  const fontId = (f: number) => 5 + f * 2;
  const FIRST = 5 + fonts * 2;
  const pageIds = pages.map((_, i) => FIRST + i * 3);
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  obj(3, () => push(`<< /Producer (DreyMail)${opts.title ? ` /Title ${pdfText(opts.title)}` : ''} >>`));
  stream(4, `${GLYPH_WIDTH} 0 0 0 0 0 d1`);
  for (let f = 0; f < fonts; f++) {
    const mine = chars.slice(f * PER_FONT, (f + 1) * PER_FONT);
    const names = mine.map((_, i) => `/g${i + 1}`);
    obj(fontId(f), () =>
      push(
        `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 0 0] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << ${names.map((g) => `${g} 4 0 R`).join(' ')} >> ` +
          `/Encoding << /Type /Encoding /Differences [1 ${names.join(' ')}] >> /FirstChar 1 /LastChar ${mine.length} /Widths [${mine.map(() => GLYPH_WIDTH).join(' ')}] ` +
          `/Resources << >> /ToUnicode ${fontId(f) + 1} 0 R >>`,
      ),
    );
    stream(fontId(f) + 1, toUnicodeCMap(mine));
  }
  const fontRes = fonts ? ` /Font << ${Array.from({ length: fonts }, (_, f) => `/F${f + 1} ${fontId(f)} 0 R`).join(' ')} >>` : '';
  pages.forEach((p, i) => {
    const id = pageIds[i]!;
    obj(id, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${id + 2} 0 R >>${fontRes} >> /Contents ${id + 1} 0 R >>`));
    stream(id + 1, contents[i]!);
    obj(id + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push('\nendstream');
    });
  });
  const count = FIRST + pages.length * 3;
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

/** A line of the laid-out message: its words, where it is (CSS pixels from the top left) and its font size. */
export interface TextRun {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
}

/** One word where it was laid out. */
export interface WordBox {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
}

/**
 * Words joined into lines: next to each other on the same line (tops within a few pixels, the
 * next word starting where the last ended or a little after). A space goes between them unless
 * they touch (as "plan" and "," split by markup do).
 */
export function joinWords(words: WordBox[]): TextRun[] {
  const runs: TextRun[] = [];
  let cur: TextRun | null = null;
  for (const wd of words) {
    const gap = cur ? wd.x - (cur.x + cur.w) : 0;
    const sameLine = cur && Math.abs(wd.y - cur.y) < Math.max(2, cur.size * 0.3) && gap > -1 && gap < cur.size * 1.5 && Math.abs(wd.size - cur.size) < cur.size * 0.35;
    if (cur && sameLine) {
      cur.str += (gap > cur.size * 0.12 ? ' ' : '') + wd.str;
      cur.w = wd.x + wd.w - cur.x;
      cur.h = Math.max(cur.h, wd.h);
    } else {
      if (cur) runs.push(cur);
      cur = { ...wd };
    }
  }
  if (cur) runs.push(cur);
  return runs;
}

/** The words of a laid-out document, in reading order, where each is on the page. */
function layoutWords(doc: Document): WordBox[] {
  const words: WordBox[] = [];
  const win = doc.defaultView;
  if (!win) return words;
  const range = doc.createRange();
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('style,script,title,head') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.data;
    if (!text.trim()) continue;
    const el = node.parentElement!;
    const style = win.getComputedStyle(el);
    if (style.visibility === 'hidden') continue;
    const size = parseFloat(style.fontSize) || 14;
    for (const m of text.matchAll(/\S+/g)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const rects = range.getClientRects();
      if (!rects.length) continue;
      // A word broken over two lines (a long address): one piece per line, the letters shared out by width.
      if (rects.length === 1) {
        const r = rects[0]!;
        if (r.width > 0 && r.height > 0) words.push({ str: m[0], x: r.left, y: r.top, w: r.width, h: r.height, size });
        continue;
      }
      const total = Array.from(rects).reduce((n, r) => n + r.width, 0) || 1;
      let at = 0;
      Array.from(rects).forEach((r, i) => {
        const take = i === rects.length - 1 ? m[0].length - at : Math.round((r.width / total) * m[0].length);
        const piece = m[0].slice(at, at + take);
        at += take;
        if (piece && r.width > 0 && r.height > 0) words.push({ str: piece, x: r.left, y: r.top, w: r.width, h: r.height, size });
      });
    }
  }
  return words;
}

/**
 * The text of each page of the PDF, in points: lines (CSS pixels, drawn at `scale`) on the page
 * whose cut holds their middle, measured from the page's top margin.
 */
export function pageText(runs: TextRun[], cuts: { y: number; h: number }[], scale: number, pixelWidth: number, page = PDF_PAGE): PdfText[][] {
  const k = page.width / pixelWidth;
  const out: PdfText[][] = cuts.map(() => []);
  for (const r of runs) {
    const mid = (r.y + r.h / 2) * scale;
    const i = cuts.findIndex((c) => mid >= c.y && mid < c.y + c.h);
    if (i < 0) continue;
    // The baseline: below the middle of the line box by about a third of the font size.
    const baseline = (r.y + r.h / 2 + r.size * 0.32) * scale - cuts[i]!.y;
    out[i]!.push({ str: r.str, x: r.x * scale * k, y: page.height - page.margin - baseline * k, size: r.size * scale * k, width: r.w * scale * k });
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

/** The message drawn: the picture, its lines of text and how much it was enlarged. */
export interface DrawnMessage {
  canvas: HTMLCanvasElement;
  runs: TextRun[];
  scale: number;
}

/** Lays the message out in a hidden frame (no scripts) and draws it into a canvas, noting where its text is. */
export async function drawMessage(d: MessageDetail): Promise<DrawnMessage> {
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
    const runs = joinWords(layoutWords(doc));
    const scale = drawScale(height);
    const { domToCanvas } = await import('modern-screenshot');
    const drawn = await domToCanvas(doc.documentElement, { width: LAYOUT_WIDTH, height, scale, backgroundColor: '#ffffff' });
    // Drawn on a canvas of the frame's document, which goes away with the frame: copied onto one of this page.
    const canvas = document.createElement('canvas');
    canvas.width = drawn.width;
    canvas.height = drawn.height;
    canvas.getContext('2d')?.drawImage(drawn, 0, 0);
    // The drawing may be a pixel or so off a whole multiple; positions follow the drawing's width.
    return { canvas, runs, scale: canvas.width / LAYOUT_WIDTH };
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

async function pdfFrom({ canvas, runs, scale }: DrawnMessage, title: string): Promise<Blob> {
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
  const cuts = pageCuts(canvas.height, pageHeight, isBlankRow);
  const text = pageText(runs, cuts, scale, w);
  for (const [i, cut] of cuts.entries()) {
    band.clear();
    const page = document.createElement('canvas');
    page.width = w;
    page.height = cut.h;
    const pctx = page.getContext('2d')!;
    pctx.fillStyle = '#fff';
    pctx.fillRect(0, 0, w, cut.h);
    pctx.drawImage(canvas, 0, cut.y, w, cut.h, 0, 0, w, cut.h);
    const jpeg = new Uint8Array(await (await canvasBlob(page, 'image/jpeg', 0.92)).arrayBuffer());
    pages.push({ jpeg, width: w, height: cut.h, text: text[i] });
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
  const drawn = await drawMessage(d);
  const { canvas } = drawn;
  if (format === 'png') return canvasBlob(canvas, 'image/png');
  if (format === 'jpg') return canvasBlob(canvas, 'image/jpeg', 0.92);
  if (format === 'pdf') return pdfFrom(drawn, d.subject || 'Message');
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
