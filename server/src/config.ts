// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: sign-in values from the environment are recorded as UI overrides; DREYMAIL_ADMIN_USERS.
// Modified by samschultzponsys, 2026-11-13: DREYMAIL_* environment variables; old names are rejected.
// Modified by samschultzponsys, 2026-11-13: DreyMail's own names (env vars, identifiers, comments).
// Modified by samschultzponsys, 2026-11-13: Android app notifications (Firebase).
// Modified by samschultzponsys, 2026-11-13: version and changelog at the bottom left; first name only by default.
// Modified by samschultzponsys, 2026-11-15: Outlook / Microsoft 365 accounts (Microsoft sign-in, Graph sending).
// Modified by samschultzponsys, 2026-11-15: Sign in with Google for Gmail.
// Modified by samschultzponsys, 2026-11-15: automatic single sign-on, with /login to get to the sign-in page.
// Modified by samschultzponsys, 2026-11-17: DREYMAIL_CACHE_FOLDER_MESSAGES (every folder cached).
// Modified by samschultzponsys, 2026-11-17: keeps the environment it was read from (server settings saved in the UI).
// Modified by samschultzponsys, 2026-11-23: more messages kept per folder by default (searched from the index).
// Modified by samschultzponsys, 2026-11-25: messages up to 25 MB kept by default (was 1 MB), so mail with photos opens from the copy.
// Modified by samschultzponsys, 2026-11-25: up to 50 MB (the largest message shown), so the biggest photo mail is kept too.
// Modified by samschultzponsys, 2026-11-25: DREYMAIL_IMAP_CONNECTIONS (connections per mailbox); DREYMAIL_CACHE_BACKGROUND_MBIT.
// Modified by samschultzponsys, 2026-11-27: how often a folder is checked whole without CONDSTORE (tests).
// Modified by samschultzponsys, 2026-12-14: on-device sign-in for the desktop app (DREYMAIL_LOCAL_TOKEN).

import path from 'node:path';
import { parseHostSuffix } from '../../shared/devHosts.js';
import type { TlsMode } from '../../shared/types.js';
import { oldEnvErrors } from './upgrade.js';
import { TEMPLATE_TOKENS, unknownTokens, type AccountDefaultsConfig } from './accountDefaults.js';

export interface Config {
  /** The environment this configuration was read from (DreyMail: settings saved in the UI go under it). */
  sourceEnv: NodeJS.ProcessEnv;
  production: boolean;
  host: string;
  port: number;
  baseUrl: URL;
  secretKey: string;
  dataDir: string;
  trustProxy: boolean;
  logLevel: string;
  oidc: {
    issuerUrl: string;
    clientId: string;
    clientSecret: string;
    scopes: string;
    /** Button text on the login page, e.g. "Authentik". */
    label: string;
  } | null;
  /** Username/password login. */
  passwordLogin: boolean;
  /**
   * Who may create a password account: anyone (`open`), only the very first user of an empty
   * instance (`first`), or nobody (`closed`).
   */
  registration: Registration;
  /** Development-only login bypass. Never honoured when NODE_ENV=production. */
  devLogin: boolean;
  /**
   * Set by the desktop app when it runs DreyMail on the computer itself: a secret the app passes to
   * /auth/local to sign its one user in. Null on every other server.
   */
  localToken: string | null;
  /**
   * Development-only: extra hostnames (ending in this suffix) the app may be served from, e.g. via
   * several reverse-proxied dev ports. Always null when NODE_ENV=production.
   */
  devAllowedHostSuffix: string | null;
  /** Refuse IMAP/SMTP hosts that resolve to private/internal addresses. */
  blockPrivateMailHosts: boolean;
  /** Close pooled IMAP connections after this many ms without use. */
  imapIdleTimeoutMs: number;
  /** Most IMAP connections one mailbox may have open at once, the inbox watcher included (DreyMail 14.5). */
  imapConnections: number;
  /** Largest message (bytes) the server will download for display. */
  maxMessageBytes: number;
  /** Largest total upload size (bytes) for compose attachments. */
  maxUploadBytes: number;
  /** Local copies of INBOX and Sent (see cache/store.ts); null = off, every request goes to IMAP. */
  cache: CacheConfig | null;
  webDir: string;
  /** Contact for push services (VAPID `sub`): a mailto: or https: URL. */
  vapidSubject: string;
  /** What new mail accounts start with (templates with {username} etc.). */
  accountDefaults: AccountDefaultsConfig;
  /**
   * Sign-in values given as environment variables (DreyMail). These override what an administrator
   * sets in the UI, which then shows them as locked. Unset fields are absent.
   */
  loginEnv: LoginEnv;
  /** Usernames or emails that are always administrators (DREYMAIL_ADMIN_USERS), lower case. */
  adminUsers: string[];
  /** Microsoft app registration (Outlook sign-in) set in the environment; overrides the UI. */
  microsoftEnv: { clientId?: string; clientSecret?: string; tenant?: string };
  /** Google OAuth client (Sign in with Google for Gmail) set in the environment; overrides the UI. */
  googleEnv: { clientId?: string; clientSecret?: string };
  /** Check GitHub for a newer DreyMail release (DREYMAIL_UPDATE_CHECK, default on). */
  updateCheck: boolean;
  /** Firebase (Android app notifications) set in the environment; overrides the UI. */
  firebaseEnv: { serviceAccount?: string; apiKey?: string; appId?: string; senderId?: string };
}

export interface LoginEnv {
  issuerUrl?: string;
  clientId?: string;
  clientSecret?: string;
  scopes?: string;
  label?: string;
  passwordLogin?: boolean;
  registration?: Registration;
  oidcAutoLogin?: boolean;
}

/** Environment variable behind each sign-in field (shown in the UI next to locked fields). */
export const LOGIN_ENV_NAMES: Record<keyof LoginEnv, string> = {
  issuerUrl: 'OIDC_ISSUER_URL',
  clientId: 'OIDC_CLIENT_ID',
  clientSecret: 'OIDC_CLIENT_SECRET',
  scopes: 'OIDC_SCOPES',
  label: 'OIDC_LABEL',
  passwordLogin: 'DREYMAIL_PASSWORD_LOGIN',
  registration: 'DREYMAIL_REGISTRATION',
  oidcAutoLogin: 'DREYMAIL_OIDC_AUTO_LOGIN',
};

export interface CacheConfig {
  /** Newest messages kept per cached folder (INBOX and Sent). */
  messagesPerFolder: number;
  /** Newest messages kept of every other folder, filled in the background (DreyMail); 0 = only INBOX and Sent. */
  messagesPerOtherFolder: number;
  /** Largest message (bytes) whose content is kept. */
  maxBodyBytes: number;
  /** Total message content (bytes) kept per account; the least recently read goes first. */
  bodyBytesPerAccount: number;
  /**
   * How fast filling the copy in the background (content kept, the search index) may download,
   * per mailbox, in bytes a second; 0 = no limit (DreyMail 14.5). New mail and opening messages
   * are never held back.
   */
  backgroundBytesPerSecond?: number;
  /** Without CONDSTORE: how often a folder's whole cached range is checked, in ms (DreyMail 26.11; tests). Default 5 minutes. */
  fullCheckMs?: number;
}

export type Registration = 'open' | 'first' | 'closed';

function bool(v: string | undefined, def: boolean): boolean {
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

function int(v: string | undefined, def: number): number {
  const n = v ? Number.parseInt(v, 10) : NaN;
  return Number.isFinite(n) ? n : def;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const port = int(env.PORT, 8080);
  const errors: string[] = oldEnvErrors(env);

  const secretKey = env.DREYMAIL_SECRET_KEY ?? '';
  if (secretKey.length < 32) errors.push('DREYMAIL_SECRET_KEY must be set to at least 32 characters');

  let baseUrl: URL;
  try {
    baseUrl = new URL(env.DREYMAIL_BASE_URL || `http://localhost:${port}`);
  } catch {
    errors.push('DREYMAIL_BASE_URL is not a valid URL');
    baseUrl = new URL(`http://localhost:${port}`);
  }

  const oidc = env.OIDC_ISSUER_URL
    ? {
        issuerUrl: env.OIDC_ISSUER_URL,
        clientId: env.OIDC_CLIENT_ID ?? '',
        clientSecret: env.OIDC_CLIENT_SECRET ?? '',
        scopes: env.OIDC_SCOPES || 'openid email profile',
        label: env.OIDC_LABEL?.trim() || 'Single sign-on',
      }
    : null;
  if (oidc && !oidc.clientId) errors.push('OIDC_CLIENT_ID is required when OIDC_ISSUER_URL is set');

  // Without OIDC, password login is the default; with OIDC it has to be switched on explicitly, so
  // existing single sign-on setups don't suddenly accept passwords.
  const passwordLogin = bool(env.DREYMAIL_PASSWORD_LOGIN, !oidc);
  const registration = (env.DREYMAIL_REGISTRATION || 'first').toLowerCase() as Registration;
  if (!['open', 'first', 'closed'].includes(registration)) {
    errors.push('DREYMAIL_REGISTRATION must be open, first or closed');
  }

  const devLogin = !production && bool(env.DREYMAIL_DEV_LOGIN, false);
  const localToken = env.DREYMAIL_LOCAL_TOKEN || null;
  if (localToken && localToken.length < 32) errors.push('DREYMAIL_LOCAL_TOKEN must be at least 32 characters');
  if (!oidc && !passwordLogin && !devLogin && !localToken) {
    errors.push('Enable a login method: OIDC_ISSUER_URL, DREYMAIL_PASSWORD_LOGIN=true (or DREYMAIL_DEV_LOGIN=true outside production)');
  }

  let devAllowedHostSuffix: string | null = null;
  if (!production) {
    try {
      devAllowedHostSuffix = parseHostSuffix(env.DREYMAIL_DEV_ALLOWED_HOST_SUFFIX);
    } catch (err) {
      errors.push((err as Error).message);
    }
  }

  const vapidSubject =
    env.DREYMAIL_VAPID_SUBJECT ||
    (baseUrl.protocol === 'https:' ? baseUrl.origin : `mailto:postmaster@${baseUrl.hostname}`);
  if (!/^(mailto:\S+@\S+|https:\/\/\S+)$/.test(vapidSubject)) {
    errors.push('DREYMAIL_VAPID_SUBJECT must be a mailto: or https: URL');
  }

  const accountDefaults = loadAccountDefaults(env, errors);

  // Server-wide limits, never per user: one user must not be able to fill the disk.
  const cache: CacheConfig | null = bool(env.DREYMAIL_CACHE, true)
    ? {
        messagesPerFolder: int(env.DREYMAIL_CACHE_MESSAGES, 20000),
        messagesPerOtherFolder: int(env.DREYMAIL_CACHE_FOLDER_MESSAGES, 10000),
        maxBodyBytes: Math.round(Number(env.DREYMAIL_CACHE_MAX_BODY_MB || 50) * 1024 * 1024),
        bodyBytesPerAccount: int(env.DREYMAIL_CACHE_ACCOUNT_MB, 200) * 1024 * 1024,
        backgroundBytesPerSecond: Math.round((Number(env.DREYMAIL_CACHE_BACKGROUND_MBIT || 20) * 1e6) / 8),
      }
    : null;
  if (cache && !(cache.messagesPerFolder >= 50 && cache.messagesPerFolder <= 100_000)) {
    errors.push('DREYMAIL_CACHE_MESSAGES must be between 50 and 100000');
  }
  if (cache && !(cache.messagesPerOtherFolder === 0 || (cache.messagesPerOtherFolder >= 50 && cache.messagesPerOtherFolder <= 100_000))) {
    errors.push('DREYMAIL_CACHE_FOLDER_MESSAGES must be 0 or between 50 and 100000');
  }
  if (cache && !(cache.maxBodyBytes >= 0 && cache.bodyBytesPerAccount >= 0)) {
    errors.push('DREYMAIL_CACHE_MAX_BODY_MB and DREYMAIL_CACHE_ACCOUNT_MB must not be negative');
  }

  if (errors.length) throw new Error(`Invalid configuration:\n  - ${errors.join('\n  - ')}`);

  return {
    sourceEnv: env,
    production,
    host: env.HOST || '0.0.0.0',
    port,
    baseUrl,
    secretKey,
    dataDir: path.resolve(env.DREYMAIL_DATA_DIR || './data'),
    trustProxy: bool(env.DREYMAIL_TRUST_PROXY, false),
    logLevel: env.LOG_LEVEL || 'info',
    oidc,
    passwordLogin,
    registration,
    devLogin,
    localToken,
    devAllowedHostSuffix,
    blockPrivateMailHosts: bool(env.DREYMAIL_BLOCK_PRIVATE_MAIL_HOSTS, false),
    imapIdleTimeoutMs: int(env.DREYMAIL_IMAP_IDLE_TIMEOUT, 300) * 1000,
    // Gmail allows 15 per account across all mail apps, Outlook a similar few: room is left for yours.
    imapConnections: Math.min(20, Math.max(5, int(env.DREYMAIL_IMAP_CONNECTIONS, 6))),
    maxMessageBytes: int(env.DREYMAIL_MAX_MESSAGE_MB, 50) * 1024 * 1024,
    maxUploadBytes: int(env.DREYMAIL_MAX_UPLOAD_MB, 25) * 1024 * 1024,
    cache,
    webDir: path.resolve(env.DREYMAIL_WEB_DIR || './dist/web'),
    vapidSubject,
    accountDefaults,
    loginEnv: loginEnvFrom(env, passwordLogin, registration),
    updateCheck: bool(env.DREYMAIL_UPDATE_CHECK, true),
    microsoftEnv: {
      ...(env.DREYMAIL_MICROSOFT_CLIENT_ID ? { clientId: env.DREYMAIL_MICROSOFT_CLIENT_ID } : {}),
      ...(env.DREYMAIL_MICROSOFT_CLIENT_SECRET ? { clientSecret: env.DREYMAIL_MICROSOFT_CLIENT_SECRET } : {}),
      ...(env.DREYMAIL_MICROSOFT_TENANT ? { tenant: env.DREYMAIL_MICROSOFT_TENANT } : {}),
    },
    googleEnv: {
      ...(env.DREYMAIL_GOOGLE_CLIENT_ID ? { clientId: env.DREYMAIL_GOOGLE_CLIENT_ID } : {}),
      ...(env.DREYMAIL_GOOGLE_CLIENT_SECRET ? { clientSecret: env.DREYMAIL_GOOGLE_CLIENT_SECRET } : {}),
    },
    firebaseEnv: {
      ...(env.DREYMAIL_FIREBASE_SERVICE_ACCOUNT ? { serviceAccount: env.DREYMAIL_FIREBASE_SERVICE_ACCOUNT } : {}),
      ...(env.DREYMAIL_FIREBASE_API_KEY ? { apiKey: env.DREYMAIL_FIREBASE_API_KEY } : {}),
      ...(env.DREYMAIL_FIREBASE_APP_ID ? { appId: env.DREYMAIL_FIREBASE_APP_ID } : {}),
      ...(env.DREYMAIL_FIREBASE_SENDER_ID ? { senderId: env.DREYMAIL_FIREBASE_SENDER_ID } : {}),
    },
    adminUsers: (env.DREYMAIL_ADMIN_USERS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  };
}

function loginEnvFrom(env: NodeJS.ProcessEnv, passwordLogin: boolean, registration: Registration): LoginEnv {
  const set = (name: string) => (env[name] ?? '') !== '';
  const out: LoginEnv = {};
  if (set('OIDC_ISSUER_URL')) out.issuerUrl = env.OIDC_ISSUER_URL!;
  if (set('OIDC_CLIENT_ID')) out.clientId = env.OIDC_CLIENT_ID!;
  if (set('OIDC_CLIENT_SECRET')) out.clientSecret = env.OIDC_CLIENT_SECRET!;
  if (set('OIDC_SCOPES')) out.scopes = env.OIDC_SCOPES!;
  if (set('OIDC_LABEL')) out.label = env.OIDC_LABEL!.trim();
  if (set('DREYMAIL_PASSWORD_LOGIN')) out.passwordLogin = passwordLogin;
  if (set('DREYMAIL_REGISTRATION')) out.registration = registration;
  if (set('DREYMAIL_OIDC_AUTO_LOGIN')) out.oidcAutoLogin = bool(env.DREYMAIL_OIDC_AUTO_LOGIN, false);
  return out;
}

function loadAccountDefaults(env: NodeJS.ProcessEnv, errors: string[]): AccountDefaultsConfig {
  const template = (name: string) => {
    const v = env[name]?.trim() ?? '';
    const unknown = unknownTokens(v);
    if (unknown.length) {
      errors.push(`${name} uses unknown token(s) ${unknown.map((t) => `{${t}}`).join(', ')}; use ${TEMPLATE_TOKENS.map((t) => `{${t}}`).join(', ')}`);
    }
    return v;
  };
  const server = (kind: 'IMAP' | 'SMTP') => {
    const portName = `DREYMAIL_DEFAULT_${kind}_PORT`;
    const tlsName = `DREYMAIL_DEFAULT_${kind}_SECURITY`;
    const rawPort = env[portName]?.trim();
    const port = rawPort ? Number(rawPort) : null;
    if (port !== null && !(Number.isInteger(port) && port >= 1 && port <= 65535)) errors.push(`${portName} must be a port number`);
    const rawTls = env[tlsName]?.trim().toLowerCase();
    const tls = rawTls ? (rawTls as TlsMode) : null;
    if (tls && !['tls', 'starttls', 'none'].includes(tls)) errors.push(`${tlsName} must be tls, starttls or none`);
    return { host: template(`DREYMAIL_DEFAULT_${kind}_HOST`), port, tls };
  };
  return {
    name: template('DREYMAIL_DEFAULT_ACCOUNT_LABEL'),
    displayName: template('DREYMAIL_DEFAULT_DISPLAY_NAME'),
    email: template('DREYMAIL_DEFAULT_EMAIL'),
    imap: server('IMAP'),
    smtp: server('SMTP'),
    user: template('DREYMAIL_DEFAULT_MAIL_USERNAME'),
    // Taken literally (no tokens, not trimmed): braces and spaces can be part of a password.
    password: env.DREYMAIL_DEFAULT_MAIL_PASSWORD ?? '',
  };
}
