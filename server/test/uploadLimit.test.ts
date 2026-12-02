// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { Me } from '../../shared/types.js';
import { buildApp, type App } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';

/** A multipart body: the compose payload and one file of `size` bytes. */
function form(size: number) {
  const boundary = 'dmtestboundary';
  const head = (extra: string) => `--${boundary}\r\nContent-Disposition: form-data; ${extra}\r\n`;
  const body = Buffer.concat([
    Buffer.from(`${head('name="payload"')}\r\n${JSON.stringify({ accountId: 'none' })}\r\n`),
    Buffer.from(`${head('name="files"; filename="big.jpg"')}Content-Type: image/jpeg\r\n\r\n`),
    Buffer.alloc(size, 1),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { body, type: `multipart/form-data; boundary=${boundary}` };
}

describe('attachment upload limit', () => {
  let ctx: App | null = null;
  afterEach(async () => {
    await ctx?.app.close();
    ctx = null;
  });

  it('tells the composer the limit, and one file over it gets a message naming it', async () => {
    const secret = crypto.randomBytes(48).toString('base64');
    const store = new Store(':memory:', new Keyring(secret).credentialKey);
    ctx = await buildApp(loadConfig({ DREYMAIL_SECRET_KEY: secret, DREYMAIL_MAX_UPLOAD_MB: '1' }), { store, logger: false, cacheFile: null });
    const reg = await ctx.app.inject({ method: 'POST', url: '/auth/password/register', payload: { username: 'sam', password: 'a long password' }, headers: { 'x-dreymail': '1' } });
    const cookie = `dm_session=${reg.cookies.find((c) => c.name === 'dm_session')!.value}`;
    const me = (await ctx.app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).json() as Me;
    expect(me.maxUploadBytes).toBe(1024 * 1024);

    const { body, type } = form(1024 * 1024 + 10);
    const res = await ctx.app.inject({ method: 'POST', url: '/api/send', payload: body, headers: { cookie, 'x-dreymail': '1', 'content-type': type } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('Attachments are too large (the limit is 1 MB in all)');
  });
});
