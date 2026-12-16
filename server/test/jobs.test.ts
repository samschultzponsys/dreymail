// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import crypto from 'node:crypto';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';
import { Jobs, registerJobRoutes } from '../src/jobs.js';

/** An app whose users are their cookie ("u=sam"), with a slow request and one that fails. */
async function app() {
  const a = Fastify();
  a.decorateRequest('user', null);
  a.addHook('preHandler', async (req, reply) => {
    const id = /u=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
    if (!id) return reply.code(401).send({ error: 'Not logged in' });
    (req as { user: unknown }).user = { id };
    if (req.method !== 'GET' && req.headers['x-dreymail'] !== '1') return reply.code(403).send({ error: 'Missing CSRF header' });
  });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  a.post('/api/slow', async (req) => {
    await gate;
    return { echo: req.body, user: (req as { user: { id: string } }).user.id };
  });
  a.get('/api/fails', async (_req, reply) => reply.code(400).send({ error: 'No AI connection' }));
  registerJobRoutes(a, new Jobs());
  await a.ready();
  return { a, release };
}

describe('background jobs (26.12.32)', () => {
  it('answer at once, run the request as the same user, and keep the result', async () => {
    const { a, release } = await app();
    const start = await a.inject({ method: 'POST', url: '/api/jobs', headers: { cookie: 'u=sam', 'x-dreymail': '1' }, payload: { method: 'POST', url: '/api/slow', body: { n: 1 }, label: 'Slow thing', where: { accountId: 'acc', tab: 'cleanup' } } });
    expect(start.statusCode).toBe(200);
    const job = start.json() as { id: string; running: boolean };
    expect(job.running).toBe(true);
    // Another user can't see it.
    expect((await a.inject({ method: 'GET', url: `/api/jobs/${job.id}`, headers: { cookie: 'u=eve' } })).statusCode).toBe(404);
    expect((await a.inject({ method: 'GET', url: '/api/jobs', headers: { cookie: 'u=sam' } })).json()).toMatchObject([{ id: job.id, label: 'Slow thing', running: true, where: { accountId: 'acc', tab: 'cleanup' } }]);
    release();
    await new Promise((r) => setTimeout(r, 20));
    const done = (await a.inject({ method: 'GET', url: `/api/jobs/${job.id}`, headers: { cookie: 'u=sam' } })).json();
    expect(done).toMatchObject({ running: false, status: 200, error: null, result: { echo: { n: 1 }, user: 'sam' } });
  });

  it('carry an error answer, and refuse what is not an API request', async () => {
    const { a } = await app();
    const h = { cookie: 'u=sam', 'x-dreymail': '1' };
    const job = (await a.inject({ method: 'POST', url: '/api/jobs', headers: h, payload: { method: 'GET', url: '/api/fails' } })).json() as { id: string };
    await new Promise((r) => setTimeout(r, 20));
    expect((await a.inject({ method: 'GET', url: `/api/jobs/${job.id}`, headers: h })).json()).toMatchObject({ running: false, status: 400, error: 'No AI connection' });
    for (const url of ['/auth/methods', '/api/jobs', '/api/../auth/x', 'https://evil.example/api/x']) {
      expect((await a.inject({ method: 'POST', url: '/api/jobs', headers: h, payload: { method: 'GET', url } })).statusCode).toBe(400);
    }
  });

  it('runs through the real app as the signed-in user', async () => {
    const secret = crypto.randomBytes(48).toString('base64');
    const store = new Store(':memory:', new Keyring(secret).credentialKey);
    const ctx = await buildApp(loadConfig({ DREYMAIL_SECRET_KEY: secret, DREYMAIL_REGISTRATION: 'open' }), { store, logger: false });
    try {
      const res = await ctx.app.inject({ method: 'POST', url: '/auth/password/register', payload: { username: 'sam', password: 'a long password' }, headers: { 'x-dreymail': '1' } });
      const cookie = `dm_session=${res.cookies.find((c) => c.name === 'dm_session')!.value}`;
      const started = await ctx.app.inject({ method: 'POST', url: '/api/jobs', headers: { cookie, 'x-dreymail': '1' }, payload: { method: 'GET', url: '/api/assistant/status', label: 'Status', where: null } });
      expect(started.statusCode).toBe(200);
      let job = started.json();
      for (let i = 0; i < 50 && job.running; i++) {
        await new Promise((r) => setTimeout(r, 10));
        job = (await ctx.app.inject({ method: 'GET', url: `/api/jobs/${job.id}`, headers: { cookie } })).json();
      }
      expect(job).toMatchObject({ running: false, status: 200, error: null, result: { allowed: true } });
      // Without a session there are no jobs.
      expect((await ctx.app.inject({ method: 'GET', url: `/api/jobs/${job.id}` })).statusCode).toBe(401);
    } finally {
      await ctx.app.close();
    }
  });
});
