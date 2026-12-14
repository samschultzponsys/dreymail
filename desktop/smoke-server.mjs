// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Checks the server staged for "Run on this computer" (stage-server.mjs) the way the app uses it:
// starts it, signs in with the app's token, opens the inbox page, stops it. Run by the Release
// workflow on every push to main, so a release never carries a server that doesn't start.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { LocalServer } = createRequire(import.meta.url)('./localServer.cjs');
const desktop = path.dirname(fileURLToPath(import.meta.url));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dreymail-smoke-'));
const server = new LocalServer({ serverDir: path.join(desktop, 'server'), dataDir });
const check = (ok, what) => {
  if (!ok) throw new Error(what);
};

try {
  await server.start();
  const signIn = await fetch(server.signInUrl(), { redirect: 'manual' });
  check(signIn.status === 302, `sign-in answered ${signIn.status}`);
  const cookie = (signIn.headers.get('set-cookie') ?? '').split(';')[0];
  const me = await fetch(`${server.origin}/api/me`, { headers: { cookie } });
  check(me.ok, `/api/me answered ${me.status}`);
  const page = await fetch(`${server.origin}/`);
  check(page.ok && (await page.text()).includes('<div id="root">'), 'the web app is missing');
  const refused = await fetch(`${server.origin}/auth/local?token=wrong`, { redirect: 'manual' });
  check(refused.status === 403, `a wrong token answered ${refused.status}`);
  console.log(`The bundled server starts and signs in (${server.origin}).`);
} catch (err) {
  console.error(server.tail(40));
  throw err;
} finally {
  await server.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
