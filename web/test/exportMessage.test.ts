// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Saving a message as a picture, PDF or Word file (26.12.45): the parts that need no browser.

import { describe, expect, it } from 'vitest';
import { buildPdf, drawScale, EXPORT_FORMATS, exportFileName, joinWords, pageCuts, pageText, wordHtml } from '../src/exportMessage';
import { onPrintKey, setPrintable } from '../src/print';

const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');

describe('file names', () => {
  it('uses the subject without characters file systems refuse', () => {
    expect(exportFileName('Re: Plan / Q1 <draft>?', 'pdf')).toBe('Re_ Plan _ Q1 _draft_.pdf');
    expect(exportFileName('  ', 'png')).toBe('message.png');
    expect(exportFileName('...hidden', 'jxl')).toBe('hidden.jxl');
    expect(exportFileName('x'.repeat(300), 'docx')).toHaveLength(125);
  });
  it('offers every format', () => {
    expect(EXPORT_FORMATS.map((f) => f.ext)).toEqual(['pdf', 'docx', 'png', 'jpg', 'jxl']);
  });
});

describe('drawing size', () => {
  it('is sharp for ordinary messages and smaller for very long ones', () => {
    expect(drawScale(2000)).toBe(2);
    expect(drawScale(30_000)).toBe(1);
    expect(drawScale(1_000_000)).toBe(0.25);
  });
});

describe('page cuts', () => {
  it('cuts at a blank row in the lowest fifth of a page', () => {
    const blank = new Set([90, 190]);
    expect(pageCuts(250, 100, (y) => blank.has(y))).toEqual([
      { y: 0, h: 91 },
      { y: 91, h: 100 },
      { y: 191, h: 59 },
    ]);
  });
  it('cuts at the page end when no row is blank, and covers everything', () => {
    const cuts = pageCuts(1050, 100, () => false);
    expect(cuts).toHaveLength(11);
    expect(cuts.reduce((n, c) => n + c.h, 0)).toBe(1050);
    expect(cuts.at(-1)).toEqual({ y: 1000, h: 50 });
  });
  it('ignores blank rows too high up the page', () => {
    expect(pageCuts(300, 100, (y) => y === 10)[0]).toEqual({ y: 0, h: 100 });
  });
});

describe('the PDF', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
  const pdf = buildPdf(
    [
      { jpeg, width: 1600, height: 2000 },
      { jpeg, width: 1600, height: 500 },
    ],
    { title: 'Plan “Q1”', pixelWidth: 1600 },
  );
  const s = text(pdf);

  it('has a page per picture, A4, with the title', () => {
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s).toContain('/Count 2');
    expect(s.match(/\/MediaBox \[0 0 595.28 841.89\]/g)).toHaveLength(2);
    expect(s).toContain('/Filter /DCTDecode');
    expect(s).toContain('/Title <FEFF0050006C0061006E0020201C00510031201D>');
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('has a cross-reference table that points at its objects', () => {
    const startxref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(startxref, startxref + 4)).toBe('xref');
    const rows = s.slice(startxref).split('\n').slice(3);
    for (let n = 1; n <= 10; n++) {
      const at = Number(rows[n - 1]!.slice(0, 10));
      expect(s.slice(at, at + `${n} 0 obj`.length)).toBe(`${n} 0 obj`);
    }
  });

  it('draws each picture full width, below the top margin', () => {
    // 2000 px of a 1600 px wide picture on a 595.28 pt page: 744.10 pt tall, 28 pt from the top.
    expect(s).toContain('q 595.28 0 0 744.10 0 69.79 cm /Im0 Do Q');
  });
});

describe('Word', () => {
  it('keeps the header and pictures the message carries, and drops others', () => {
    const html = wordHtml({
      subject: 'Hi',
      from: [{ name: 'Sam', address: 'sam@example.com' }],
      to: [],
      cc: [],
      date: '2026-12-20T10:00:00Z',
      attachments: [],
      css: '',
      html: '<p>One</p><img src="data:image/png;base64,AAAA"><img src="https://tracker.example/p.gif"><img src="/api/x">',
      text: null,
    } as never);
    expect(html).toContain('<h1>Hi</h1>');
    expect(html).toContain('Sam &lt;sam@example.com&gt;');
    expect(html).toContain('data:image/png;base64,AAAA');
    expect(html).not.toContain('tracker.example');
    expect(html).not.toContain('/api/x');
    expect(html).not.toContain('<style>');
  });
});

describe('selectable text in the PDF (26.12.46)', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  it('lays the text over the picture invisibly, with each character mapped to Unicode', () => {
    const s = text(buildPdf([{ jpeg, width: 100, height: 100, text: [{ str: 'Hi ü', x: 10, y: 700, size: 12, width: 24 }] }]));
    expect(s).toContain('BT 3 Tr');
    expect(s).toContain('/Subtype /Type3');
    // 4 characters, half an em each at 12 pt = 24 pt: no stretching needed.
    expect(s).toContain('100.00 Tz 1 0 0 1 10.00 700.00 Tm /F1 12.00 Tf <01020304> Tj');
    expect(s).toContain('<01> <0048>');
    expect(s).toContain('<04> <00FC>');
  });
  it('maps characters outside the first 16 bits, and uses a second font past 255 characters', () => {
    const many = Array.from({ length: 300 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join('') + '🐿';
    const s = text(buildPdf([{ jpeg, width: 100, height: 100, text: [{ str: many, x: 0, y: 0, size: 10, width: 100 }] }]));
    expect(s).toContain('/F2 10.00 Tf');
    expect(s).toContain('<D83DDC3F>');
    expect(s.match(/\/Subtype \/Type3/g)).toHaveLength(2);
  });
  it('joins words on a line, with spaces only where there was a gap', () => {
    const w = (str: string, x: number, y: number, wd: number) => ({ str, x, y, w: wd, h: 18, size: 14 });
    expect(joinWords([w('Here', 0, 0, 30), w('is', 34, 0, 10), w('plan', 48, 0, 28), w(',', 76, 0, 3), w('Next', 0, 20, 30)]).map((r) => r.str)).toEqual(['Here is plan,', 'Next']);
  });
  it('puts each line on the page that holds it, measured in points', () => {
    const runs = [
      { str: 'A', x: 10, y: 10, w: 100, h: 20, size: 14 },
      { str: 'B', x: 10, y: 600, w: 100, h: 20, size: 14 },
    ];
    const pages = pageText(runs, [{ y: 0, h: 1000 }, { y: 1000, h: 1000 }], 2, 1600);
    expect(pages[0]!.map((t) => t.str)).toEqual(['A']);
    expect(pages[1]!.map((t) => t.str)).toEqual(['B']);
    const k = 595.28 / 1600;
    expect(pages[0]![0]!.x).toBeCloseTo(20 * k);
    expect(pages[0]![0]!.width).toBeCloseTo(200 * k);
    expect(pages[0]![0]!.size).toBeCloseTo(28 * k);
    expect(pages[1]![0]!.y).toBeCloseTo(841.89 - 28 - ((600 + 10 + 14 * 0.32) * 2 - 1000) * k);
  });
});

describe('Ctrl+P (26.12.46)', () => {
  const key = (over: Partial<KeyboardEvent> = {}) => {
    const e = { key: 'p', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, prevented: false, preventDefault() { this.prevented = true; }, ...over };
    return e;
  };
  it('prints the open message', () => {
    const printed: string[] = [];
    setPrintable({ subject: 'Plan' } as never);
    const e = key();
    expect(onPrintKey(e, { print: (d) => printed.push(d.subject) })).toBe(true);
    expect(e.prevented).toBe(true);
    expect(printed).toEqual(['Plan']);
    expect(onPrintKey(key({ ctrlKey: false, metaKey: true }), { print: (d) => printed.push(d.subject) })).toBe(true);
    setPrintable(null);
  });
  it('leaves the browser alone with nothing open; the desktop app prints the page', () => {
    let page = 0;
    const e = key();
    expect(onPrintKey(e, { printPage: () => page++ })).toBe(false);
    expect(e.prevented).toBe(false);
    expect(onPrintKey(key(), { desktop: true, printPage: () => page++ })).toBe(true);
    expect(page).toBe(1);
  });
  it('ignores other keys', () => {
    expect(onPrintKey(key({ key: 'o' }), { desktop: true, printPage: () => undefined })).toBe(false);
    expect(onPrintKey(key({ shiftKey: true }), { desktop: true, printPage: () => undefined })).toBe(false);
    expect(onPrintKey(key({ ctrlKey: false }), { desktop: true, printPage: () => undefined })).toBe(false);
  });
});
