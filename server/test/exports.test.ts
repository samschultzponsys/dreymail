// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Saving a message as JPEG XL or Word, and files held for the Android app (26.12.45).

import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { htmlToDocx, onlyCarriedPictures } from '../src/export/docx.js';
import { attachmentDisposition, encodeJxl, ExportError, HeldFiles, safeFileName } from '../src/export/exports.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';

function png(w: number, h: number): Buffer {
  const img = new PNG({ width: w, height: h });
  for (let i = 0; i < img.data.length; i += 4) img.data.set([34, 211, 238, 255], i);
  return PNG.sync.write(img);
}
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('JPEG XL', () => {
  it('encodes a PNG', async () => {
    const out = await encodeJxl(png(64, 48));
    expect(out.subarray(0, 2).toString('hex')).toBe('ff0a');
  });
  it('refuses what is not a PNG', async () => {
    await expect(encodeJxl(Buffer.from('nope'))).rejects.toBeInstanceOf(ExportError);
  });
});

describe('Word', () => {
  it('keeps only pictures carried in the HTML', () => {
    const html = `<p>x</p><img src="data:image/png;base64,${PIXEL}" srcset="https://a.example/b.png 2x"><img src="http://169.254.169.254/latest"><img src='//evil.example/x.png'><svg><image href="https://e/x"/></svg><style>p{}</style>`;
    const out = onlyCarriedPictures(html);
    expect(out).toContain(`data:image/png;base64,${PIXEL}`);
    expect(out).not.toMatch(/169\.254|evil\.example|a\.example|<svg|<style/);
  });
  it('makes a .docx with the text and the picture', async () => {
    const out = await htmlToDocx(`<h1>Plan</h1><p>Hello <b>team</b></p><img src="data:image/png;base64,${PIXEL}" width="10" height="10"><table><tr><td>A</td></tr></table>`, 'Plan');
    expect(out.subarray(0, 2).toString()).toBe('PK');
    const s = out.toString('latin1');
    expect(s).toContain('word/document.xml');
    expect(s).toMatch(/word\/media\//);
  });
});

describe('held files', () => {
  it('are kept for their owner only, for a while', () => {
    let now = 0;
    const held = new HeldFiles(1000, 100, () => now);
    const t = held.hold('u1', 'a.pdf', 'application/pdf', Buffer.from('pdf'));
    expect(held.take('u2', t)).toBeNull();
    expect(held.take('u1', t)?.name).toBe('a.pdf');
    now = 1001;
    expect(held.take('u1', t)).toBeNull();
  });
  it('make room by dropping the oldest, and refuse what is too large', () => {
    const held = new HeldFiles(60_000, 10);
    const a = held.hold('u', 'a', 't', Buffer.alloc(6));
    const b = held.hold('u', 'b', 't', Buffer.alloc(6));
    expect(held.take('u', a)).toBeNull();
    expect(held.take('u', b)).not.toBeNull();
    expect(() => held.hold('u', 'c', 't', Buffer.alloc(11))).toThrow(ExportError);
  });
  it('names files safely', () => {
    expect(safeFileName('../../etc/passwd')).toBe('.._.._etc_passwd');
    expect(safeFileName('..')).toBe('message');
    expect(attachmentDisposition('Plan “Q1”.pdf')).toBe(`attachment; filename="Plan _Q1_.pdf"; filename*=UTF-8''Plan%20%E2%80%9CQ1%E2%80%9D.pdf`);
  });
});

describe('export endpoints over HTTP', () => {
  it('encode JPEG XL, make Word files and hold files for downloading', async () => {
    const secret = crypto.randomBytes(48).toString('base64');
    const ctx = await buildApp(loadConfig({ DREYMAIL_SECRET_KEY: secret }), { store: new Store(':memory:', new Keyring(secret).credentialKey), logger: false });
    const form = (name: string, type: string, body: Buffer) => {
      const boundary = 'dmtest' + crypto.randomBytes(6).toString('hex');
      return {
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`), body, Buffer.from(`\r\n--${boundary}--\r\n`)]),
      };
    };
    try {
      const reg = await ctx.app.inject({ method: 'POST', url: '/auth/password/register', payload: { username: 'sam', password: 'a long password' }, headers: { 'x-dreymail': '1' } });
      const cookie = `dm_session=${reg.cookies.find((c) => c.name === 'dm_session')!.value}`;
      const h = { cookie, 'x-dreymail': '1' };

      const p = form('m.png', 'image/png', png(20, 10));
      const jxl = await ctx.app.inject({ method: 'POST', url: '/api/export/jxl', headers: { ...h, ...p.headers }, payload: p.payload });
      expect(jxl.statusCode).toBe(200);
      expect(jxl.headers['content-type']).toBe('image/jxl');
      expect(jxl.rawPayload.subarray(0, 2).toString('hex')).toBe('ff0a');

      const bad = form('m.png', 'image/png', Buffer.from('not a png'));
      expect((await ctx.app.inject({ method: 'POST', url: '/api/export/jxl', headers: { ...h, ...bad.headers }, payload: bad.payload })).statusCode).toBe(400);

      const w = form('m.html', 'text/html', Buffer.from('<h1>Plan</h1><p>Hi</p>'));
      const docx = await ctx.app.inject({ method: 'POST', url: '/api/export/docx?title=Plan', headers: { ...h, ...w.headers }, payload: w.payload });
      expect(docx.statusCode).toBe(200);
      expect(docx.rawPayload.subarray(0, 2).toString()).toBe('PK');

      const f = form('Plan Q1.pdf', 'application/pdf', Buffer.from('%PDF-1.4 test'));
      const hold = await ctx.app.inject({ method: 'POST', url: '/api/export/hold', headers: { ...h, ...f.headers }, payload: f.payload });
      const { url } = hold.json() as { url: string };
      expect(url).toMatch(/^\/api\/export\/held\/[\w-]+\/Plan%20Q1\.pdf$/);
      const got = await ctx.app.inject({ method: 'GET', url, headers: { cookie } });
      expect(got.statusCode).toBe(200);
      expect(got.headers['content-type']).toBe('application/pdf');
      expect(got.headers['content-disposition']).toContain('attachment');
      expect(got.body).toBe('%PDF-1.4 test');
      expect((await ctx.app.inject({ method: 'GET', url })).statusCode).toBe(401);
    } finally {
      await ctx.app.close();
    }
  }, 30_000);
});
