// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const local = createRequire(import.meta.url)('../../desktop/localServer.cjs') as {
  serverEnv(base: Record<string, string>, o: { dataDir: string; port: number; token: string; secret: string; webDir: string }): Record<string, string>;
  choosePort(saved?: number): Promise<number>;
  secretKey(dataDir: string): string;
};

describe('"Run on this computer" (desktop)', () => {
  it('runs the server on 127.0.0.1 only, with sign-in through the token alone, whatever the user has set', () => {
    const env = local.serverEnv(
      { PATH: '/bin', HOME: '/home/me', DREYMAIL_PASSWORD_LOGIN: 'true', OIDC_ISSUER_URL: 'https://x', HOST: '0.0.0.0', NODE_OPTIONS: '--inspect' },
      { dataDir: '/d', port: 47811, token: 't'.repeat(43), secret: 's', webDir: '/w' },
    );
    expect(env).toMatchObject({
      PATH: '/bin',
      HOME: '/home/me',
      ELECTRON_RUN_AS_NODE: '1',
      HOST: '127.0.0.1',
      PORT: '47811',
      DREYMAIL_BASE_URL: 'http://127.0.0.1:47811',
      DREYMAIL_LOCAL_TOKEN: 't'.repeat(43),
      DREYMAIL_PASSWORD_LOGIN: 'false',
      DREYMAIL_REGISTRATION: 'closed',
      DREYMAIL_UPDATE_CHECK: 'false',
    });
    expect(env.OIDC_ISSUER_URL).toBeUndefined();
    expect(env.NODE_OPTIONS).toBeUndefined();
  });

  it('makes the secret key once and keeps it (it unlocks the stored passwords)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-local-'));
    const key = local.secretKey(dir);
    expect(key.length).toBeGreaterThanOrEqual(32);
    expect(local.secretKey(dir)).toBe(key);
    if (process.platform !== 'win32') expect(fs.statSync(path.join(dir, 'secret.key')).mode & 0o077).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the saved port while it is free and picks another when something else uses it', async () => {
    const busy = net.createServer();
    await new Promise<void>((r) => busy.listen(0, '127.0.0.1', () => r()));
    const taken = (busy.address() as net.AddressInfo).port;
    const free = await local.choosePort(undefined);
    expect(await local.choosePort(free)).toBe(free);
    expect(await local.choosePort(taken)).not.toBe(taken);
    busy.close();
  });
});
