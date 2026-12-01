// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Outlook event ids are long (about 150 characters, more once wrapped with their calendar): every
// change to an Outlook event was refused with "Bad Request" by Fastify's 100-character limit on
// address parts until 26.12.4.

import crypto from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { occurrences, type CalendarEvent } from '../../shared/calendar.js';
import { buildApp, type App } from '../src/app.js';
import type { Http } from '../src/calendar/remote.js';
import { loadConfig } from '../src/config.js';
import { Keyring } from '../src/crypto.js';
import { Store } from '../src/db.js';

const secret = crypto.randomBytes(48).toString('base64');
const OUTLOOK_ID = 'AAMkAGI2TG93AGQ0LTRmODYtNGZjZS1iZmY0LWI3MDJlNWVjZmY2ZQBGAAAAAACq2nU5ajcdTJZxdKkwKfZLBwCx0ZqHmdBwSb7d1Q3gYwF8AAAAAAENAACx0ZqHmdBwSb7d1Q3gYwF8AADKtbS0AAA=';
let ctx: App | null = null;
afterEach(async () => {
  await ctx?.app.close();
  ctx = null;
});

it('moves and deletes an Outlook event with a real-length id (26.12.4)', async () => {
  const seen: { method: string; path: string; body: any }[] = [];
  const http: Http = async (url, init) => {
    const u = new URL(url);
    seen.push({ method: init.method, path: decodeURIComponent(u.pathname), body: init.body ? JSON.parse(init.body) : undefined });
    const j = (x: unknown) => ({ ok: true, status: 200, text: async () => (x === undefined ? '' : JSON.stringify(x)), headers: { get: () => null } });
    if (u.pathname === '/v1.0/me/calendars') return j({ value: [{ id: 'c1', name: 'Calendar', canEdit: true, isDefaultCalendar: true }] });
    if (u.pathname.endsWith('/calendarView'))
      return j({
        value: [
          {
            id: OUTLOOK_ID,
            subject: 'Sync',
            isOrganizer: true,
            start: { dateTime: '2026-12-03T15:00:00.0000000' },
            end: { dateTime: '2026-12-03T16:00:00.0000000' },
            organizer: { emailAddress: { address: 'sam@work.example', name: 'Sam' } },
            attendees: [{ emailAddress: { address: 'ada@work.example', name: 'Ada' }, type: 'required', status: { response: 'declined' } }],
            type: 'singleInstance',
          },
        ],
      });
    if (init.method === 'PATCH' || init.method === 'DELETE') return j(undefined);
    if (init.method === 'POST' && u.pathname.endsWith('/cancel')) return j(undefined);
    return { ok: false, status: 404, text: async () => '{}', headers: { get: () => null } };
  };
  const tokenFetch = async () => ({ ok: true, status: 200, json: async () => ({ access_token: 'm-at', expires_in: 3600 }), text: async () => '' });
  const store = new Store(':memory:', new Keyring(secret).credentialKey);
  ctx = await buildApp(loadConfig({ DREYMAIL_SECRET_KEY: secret, DREYMAIL_BASE_URL: 'https://mail.example.com', DREYMAIL_REGISTRATION: 'open', DREYMAIL_MICROSOFT_CLIENT_ID: 'id', DREYMAIL_MICROSOFT_CLIENT_SECRET: 's' }), {
    store,
    logger: false,
    cacheFile: null,
    microsoftFetch: tokenFetch as never,
    calendarFetch: http,
  });
  const res = await ctx.app.inject({ method: 'POST', url: '/auth/password/register', payload: { username: 'sam', password: 'a long password' }, headers: { 'x-dreymail': '1' } });
  const headers = { cookie: `dm_session=${res.cookies.find((c) => c.name === 'dm_session')!.value}`, 'x-dreymail': '1' };
  store.saveMicrosoftAccount(store.listUsers()[0]!.id, { email: 'sam@work.example', name: 'Work', displayName: 'Sam', color: '#3b82f6', refreshToken: 'rt' });
  await ctx.app.inject({ method: 'GET', url: '/api/calendars', headers });
  const events = (await ctx.app.inject({ method: 'GET', url: '/api/events?from=2026-11-30T00:00:00.000Z&to=2026-12-07T00:00:00.000Z', headers })).json() as CalendarEvent[];
  const o = occurrences(events[0]!, Date.parse('2026-11-30'), Date.parse('2026-12-07'))[0]!;
  expect(o.id.length).toBeGreaterThan(200);

  // Dragged two hours later, as the calendar sends it.
  const start = Date.parse(o.occurrenceStart) + 2 * 3600_000;
  const put = await ctx.app.inject({
    method: 'PUT',
    url: `/api/events/${encodeURIComponent(o.id)}`,
    headers,
    payload: { ...o, start: new Date(start).toISOString(), end: new Date(start + 3600_000).toISOString(), instance: false, timeZone: 'America/Chicago', notify: true, move: true },
  });
  expect(put.statusCode).toBe(200);
  expect(seen.find((s) => s.method === 'PATCH')).toMatchObject({ path: `/v1.0/me/events/${OUTLOOK_ID}`, body: { start: { dateTime: '2026-12-03T11:00:00', timeZone: 'America/Chicago' } } });

  const del = await ctx.app.inject({ method: 'DELETE', url: `/api/events/${encodeURIComponent(o.id)}`, headers });
  expect(del.statusCode).toBe(200);
});
