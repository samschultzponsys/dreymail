// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Saving a message as a picture, PDF or Word file (26.12.45): the parts that need no browser.

import { describe, expect, it } from 'vitest';
import { buildPdf, drawScale, EXPORT_FORMATS, exportFileName, pageCuts, wordHtml } from '../src/exportMessage';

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
    for (let n = 1; n <= 9; n++) {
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
