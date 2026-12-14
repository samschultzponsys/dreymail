// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// "Run on this computer" (26.12.17): the desktop app runs DreyMail's server itself, with Electron's
// own Node.js, on 127.0.0.1 only. Mail, the cache, the search index and the assistant live in the
// app's data folder; no other server is involved.
'use strict';

const { fork } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

/** The port tried first; the one in use is kept in the settings (cookies and saved views belong to it). */
const DEFAULT_PORT = 47811;
const START_TIMEOUT_MS = 90_000;
const LOG_LIMIT = 5 * 1024 * 1024;

/** The server's secret key: made once, kept in the data folder (it unlocks stored passwords). */
function secretKey(dataDir) {
  const file = path.join(dataDir, 'secret.key');
  try {
    const key = fs.readFileSync(file, 'utf8').trim();
    if (key.length >= 32) return key;
  } catch {
    /* first start */
  }
  const key = crypto.randomBytes(48).toString('base64');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, key + '\n', { mode: 0o600 });
  return key;
}

/** True when nothing listens on 127.0.0.1:port. */
function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}

/** The saved port if it's free, else the default, else any free port. */
async function choosePort(saved) {
  for (const p of [saved, DEFAULT_PORT]) if (p && (await portFree(p))) return p;
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/**
 * The server's environment. Nothing DreyMail-specific from the user's own environment comes along:
 * the app decides how its server runs. Sign-in is only through the token the app holds.
 */
function serverEnv(base, { dataDir, port, token, secret, webDir }) {
  const env = {};
  for (const [k, v] of Object.entries(base)) if (!/^(DREYMAIL_|OIDC_|NODE_OPTIONS$|PORT$|HOST$|LOG_LEVEL$)/.test(k)) env[k] = v;
  return {
    ...env,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    DREYMAIL_BASE_URL: `http://127.0.0.1:${port}`,
    DREYMAIL_DATA_DIR: dataDir,
    DREYMAIL_SECRET_KEY: secret,
    DREYMAIL_WEB_DIR: webDir,
    DREYMAIL_LOCAL_TOKEN: token,
    DREYMAIL_PASSWORD_LOGIN: 'false',
    DREYMAIL_REGISTRATION: 'closed',
    // The desktop app updates itself (and its server with it).
    DREYMAIL_UPDATE_CHECK: 'false',
    // Problems only: the app can run for weeks in the tray, and every request would fill the log.
    LOG_LEVEL: 'warn',
  };
}

class LocalServer {
  /**
   * @param {{ serverDir: string, dataDir: string, savedPort?: number, onPort?: (port: number) => void, onCrash?: (log: string) => void }} opts
   */
  constructor(opts) {
    this.opts = opts;
    this.child = null;
    this.port = null;
    this.token = crypto.randomBytes(32).toString('base64url');
    this.starting = null;
    this.stopping = false;
    this.crashes = [];
    // app.exit() (after an update) skips the quit events: the server still goes with the app.
    process.on('exit', () => this.child?.kill());
  }

  get logFile() {
    return path.join(this.opts.dataDir, 'server.log');
  }

  get origin() {
    return this.port ? `http://127.0.0.1:${this.port}` : null;
  }

  /** The address that signs the app in and opens the inbox. */
  signInUrl() {
    return `${this.origin}/auth/local?token=${this.token}`;
  }

  /** Starts the server once; later calls wait for the same start. Resolves with the origin. */
  start() {
    if (this.child && this.port && !this.starting) return Promise.resolve(this.origin);
    this.starting ??= this.spawn().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  async spawn() {
    const { serverDir, dataDir } = this.opts;
    const entry = path.join(serverDir, 'dist', 'server', 'server', 'src', 'index.js');
    if (!fs.existsSync(entry)) throw new Error(`This copy of DreyMail has no server to run (${entry} is missing).`);
    fs.mkdirSync(dataDir, { recursive: true });
    const port = await choosePort(this.opts.savedPort);
    if (port !== this.opts.savedPort) this.opts.onPort?.(port);
    this.opts.savedPort = port;

    // Keep the log from growing without end: the last run's log stays as server.log.old.
    try {
      if (fs.statSync(this.logFile).size > LOG_LIMIT) fs.renameSync(this.logFile, this.logFile + '.old');
    } catch {
      /* no log yet */
    }
    const log = fs.openSync(this.logFile, 'a');
    fs.writeSync(log, `\n--- ${new Date().toISOString()} starting on 127.0.0.1:${port}\n`);

    this.stopping = false;
    const child = fork(entry, [], {
      cwd: serverDir,
      env: serverEnv(process.env, {
        dataDir,
        port,
        token: this.token,
        secret: secretKey(dataDir),
        webDir: path.join(serverDir, 'dist', 'web'),
      }),
      execArgv: ['--disable-warning=ExperimentalWarning'],
      stdio: ['ignore', log, log, 'ipc'],
      windowsHide: true,
    });
    fs.closeSync(log);
    this.child = child;

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error('The mail engine took too long to start.')), START_TIMEOUT_MS);
      const done = () => {
        clearTimeout(timer);
        child.off('message', onMessage);
        child.off('exit', onExit);
      };
      const fail = (err) => {
        done();
        child.kill();
        reject(err);
      };
      const onMessage = (m) => {
        if (m && m.ready) {
          done();
          resolve();
        }
      };
      const onExit = (code) => fail(new Error(`The mail engine stopped while starting (exit code ${code}).\n\n${this.tail()}`));
      child.on('message', onMessage);
      child.on('exit', onExit);
    });

    this.port = port;
    child.on('exit', (code) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.stopping) return;
      // Started again by itself, unless it keeps failing (3 times in 5 minutes).
      const now = Date.now();
      this.crashes = [...this.crashes.filter((t) => now - t < 5 * 60_000), now];
      if (this.crashes.length >= 3) return this.opts.onCrash?.(this.tail());
      setTimeout(() => void this.start().catch((err) => this.opts.onCrash?.(err.message)), 2000);
    });
    return this.origin;
  }

  /** Stops the server and waits for it (it closes its databases first). */
  stop() {
    const child = this.child;
    this.stopping = true;
    if (!child) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 8000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        child.send({ stop: true });
      } catch {
        child.kill();
      }
    }).finally(() => {
      if (this.child === child) this.child = null;
    });
  }

  /** The end of the log, for an error message. */
  tail(lines = 15) {
    try {
      return fs.readFileSync(this.logFile, 'utf8').trimEnd().split('\n').slice(-lines).join('\n');
    } catch {
      return '';
    }
  }
}

module.exports = { LocalServer, serverEnv, choosePort, secretKey, DEFAULT_PORT };
