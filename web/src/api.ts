// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: signature API calls.
// Modified by samschultzponsys, 2026-11-13: administration API calls.
// Modified by samschultzponsys, 2026-11-13: DreyMail's own names (env vars, identifiers, comments).
// Modified by samschultzponsys, 2026-11-13: Android app: notifications and Firebase settings.
// Modified by samschultzponsys, 2026-11-13: your name; interface size.
// Modified by samschultzponsys, 2026-11-13: version and changelog at the bottom left; first name only by default.
// Modified by samschultzponsys, 2026-11-15: Outlook accounts; This device settings.
// Modified by samschultzponsys, 2026-11-15: Sign in with Google for Gmail.
// Modified by samschultzponsys, 2026-11-15: search filters and saved searches.
// Modified by samschultzponsys, 2026-11-15: roles, permissions and profile pictures.
// Modified by samschultzponsys, 2026-11-17: Settings → Storage.
// Modified by samschultzponsys, 2026-11-17: address suggestions for the mailbox written from.
// Modified by samschultzponsys, 2026-11-15: your own picture as a mailbox icon.
// Modified by samschultzponsys, 2026-11-15: AI mailbox assistant.
// Modified by samschultzponsys, 2026-11-15: copy codes, unsubscribe, block sender, mailbox health.
// Modified by samschultzponsys, 2026-11-15: send later and undo send.
// Modified by samschultzponsys, 2026-11-15: passkey sign-in.
// Modified by samschultzponsys, 2026-11-16: sidebar order.
// Modified by samschultzponsys, 2026-11-16: group pictures; right-click a group to edit it.
// Modified by samschultzponsys, 2026-11-17: a locked device (423) shows the lock screen.
// Modified by samschultzponsys, 2026-11-23: quick searches (quick=1).
// Modified by samschultzponsys, 2026-11-25: messages likely opened next fetched ahead (warmMessages).
// Modified by samschultzponsys, 2026-11-25: the first requests answered from those boot.js started; which ones remembered.
// Modified by samschultzponsys, 2026-11-25: the startup time reported (Settings → Server → Speed).
// Modified by samschultzponsys, 2026-11-30: Show original (message source).
// Modified by samschultzponsys, 2026-12-02: a reverse proxy refusing a large upload (413) gets a message that says so.
// Modified by samschultzponsys, 2026-12-02: sending and saving drafts report upload progress.
// Modified by samschultzponsys, 2026-12-04: a request that can't reach the server says so plainly.
// Modified by samschultzponsys, 2026-12-14: cleanup can go on where it stopped or start over.
// Modified by samschultzponsys, 2026-12-14: Check limits for an AI connection; its pace.
// Modified by samschultzponsys, 2026-12-14: every mailbox's cleanups (the corner indicator).
// Modified by samschultzponsys, 2026-12-14: requests say whether the server can be reached (offline mode).
// Modified by samschultzponsys, 2026-12-14: offline only when the server doesn't answer at all (one slow request is just an error).
// Modified by samschultzponsys, 2026-12-15: folder lists can be cancelled.
// Modified by samschultzponsys, 2026-12-15: rules suggested from the mail itself.
// Modified by samschultzponsys, 2026-12-16: the assistant's slow requests run as background jobs.
// Modified by samschultzponsys, 2026-12-21: messages fetched ahead say so (ahead=1).
// Modified by samschultzponsys, 2026-12-22: an autosaved draft removed when its message is discarded; pictures from the web fetched to attach.

import type { AiConnectionView, AiLimitReport } from '../../shared/aiProviders';
import type { AiSortActivity, AiSortOptions, AiSortStatus, AiUsageRow, AskAnswer, DigestSettings, InvoiceRow, InvoiceScanStatus, MailSummary, AssistantDecision, AssistantReport, AssistantRule, HistoryEntry, MailboxAssistantSettings, MailSuggestStatus, MailSuggestActivity, RuleCorrections, RuleMatches, RuleInput, RuleSuggestion, ScanStatus, SenderGroup, LearningStatus } from '../../shared/assistant';
import type { Permission, Role } from '../../shared/permissions';

export interface AiConnectionInput {
  name: string;
  preset: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  clearKey?: boolean;
  dailyLimit: number;
  perMinute: number;
  shared: boolean;
}
import type { SavedSearch } from '../../shared/search';

export interface RolesView {
  roles: Role[];
  defaultRole: string;
}
import type { MailboxGroupInput, MailboxGroupView, AccountFolders, AccountInput, AccountView, ActionResult, AdminUser, AuthMethods, ComposePayload, DomainName, DraftResult, FirebaseSettingsView, GoogleSettingsView, ListResponse, LoginSettingsInput, LoginSettingsView, Me, MessageAction, MessageDetail, MessageRef, MailTemplate, MergeStatus, TeamState, AssignedItem, MicrosoftSettingsView, OriginalMessage, Preferences, PushSubscriptionInput, ScheduledSend, SendResult, Signature, SignatureInput, StorageReport, VersionInfo } from '../../shared/types';
import { GATEWAY_STATUS, OfflineError, confirmOffline, noteAnswer, setOffline } from './offline';
import { inBackground } from './jobs';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly stale = false,
  ) {
    super(message);
  }
}

// ---- starting quickly (DreyMail 14.4) -----------------------------------------------------------
// The data the app asks for in its first seconds is remembered per page (addresses only, never any
// mail), and public/boot.js asks for it again on the next start while the app's script is still
// downloading. The first request for each of them takes that answer instead of asking again.

const BOOT_KEY = 'dreymail.boot';
/** Requests in this long after the start are remembered. */
const LEARN_MS = 4000;
/** Answers boot.js got are used this long after the start, at most (the app asks again after that). */
const PRELOAD_MAX_AGE_MS = 15_000;
const inBrowser = typeof window !== 'undefined';
const bootRoute = inBrowser ? window.location.pathname + window.location.search : '';
const bootStarted = Date.now();
const learned: string[] = [];

interface Preload {
  at: number;
  requests: Record<string, Promise<Response> | undefined>;
}

function takePreload(url: string): Promise<Response> | null {
  if (!inBrowser) return null;
  const pre = (window as { __dmPreload?: Preload }).__dmPreload;
  if (!pre || Date.now() - pre.at > PRELOAD_MAX_AGE_MS) return null;
  const res = pre.requests[url];
  if (!res) return null;
  delete pre.requests[url];
  return res;
}

function learn(url: string) {
  if (!inBrowser || Date.now() - bootStarted > LEARN_MS || learned.includes(url) || learned.length >= 24) return;
  learned.push(url);
  if (learned.length === 1) window.setTimeout(saveLearned, LEARN_MS);
}

function saveLearned() {
  try {
    const saved = (JSON.parse(localStorage.getItem(BOOT_KEY) ?? 'null') as { v: number; routes: Record<string, string[]>; order: string[]; common: string[] } | null) ?? null;
    const next = saved?.v === 1 ? saved : { v: 1, routes: {}, order: [], common: [] };
    next.routes[bootRoute] = learned;
    // The few pages most recently started on; anything else starts with what isn't page-specific.
    next.order = [bootRoute, ...next.order.filter((r) => r !== bootRoute)].slice(0, 8);
    for (const r of Object.keys(next.routes)) if (!next.order.includes(r)) delete next.routes[r];
    next.common = learned.filter((u) => !/^\/api\/messages?[/?]/.test(u));
    localStorage.setItem(BOOT_KEY, JSON.stringify(next));
  } catch {
    /* storage off or full: starts as before */
  }
}

export async function request<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { 'x-dreymail': '1' };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res: Response | null = null;
  if (method === 'GET') {
    learn(url);
    const pre = takePreload(url);
    if (pre) res = await pre.catch(() => null);
  }
  try {
    res ??= await fetch(url, { method, headers, body: payload, credentials: 'same-origin', signal });
  } catch (err) {
    // A cancelled request stays a cancellation; anything else means the server wasn't reached.
    if ((err as Error).name === 'AbortError') throw err;
    // Offline only when DreyMail doesn't answer at all, not for one request that failed.
    if (await confirmOffline()) {
      setOffline(true);
      throw new OfflineError("Can't reach DreyMail right now. Check your connection and try again.");
    }
    throw new Error("That didn't reach DreyMail. Try again.");
  }
  // Nothing from DreyMail itself, only the reverse proxy in front of it: offline too, if DreyMail
  // doesn't answer at all; otherwise only this request took too long for the proxy.
  const gateway = GATEWAY_STATUS(res.status) && !(res.headers.get('content-type') ?? '').includes('json');
  if (gateway) {
    if (await confirmOffline()) {
      setOffline(true);
      throw new OfflineError("Can't reach DreyMail right now: the server isn't answering. It's tried again by itself.");
    }
    throw new ApiError(res.status === 504 ? 'That took too long: the server in front of DreyMail gave up waiting. Try again.' : `The server in front of DreyMail answered ${res.status}. Try again.`, res.status);
  }
  noteAnswer();
  setOffline(false);
  if (!res.ok) {
    let msg = res.statusText;
    let stale = false;
    try {
      const j = (await res.json()) as { error?: string; stale?: boolean };
      msg = j.error ?? msg;
      stale = !!j.stale;
    } catch {
      /* not JSON */
    }
    // A reverse proxy in front of DreyMail can refuse a large upload before it arrives (DreyMail).
    if (res.status === 413 && msg === res.statusText) msg = 'Too large: the server in front of DreyMail (a reverse proxy) refused the upload. Its upload size limit needs raising.';
    // DreyMail: this device is locked (idle lock): the lock screen takes over.
    if (res.status === 423) window.dispatchEvent(new Event('dreymail:locked'));
    throw new ApiError(msg, res.status, stale);
  }
  return (await res.json()) as T;
}

export const refQuery = (r: MessageRef) =>
  `accountId=${encodeURIComponent(r.accountId)}&folder=${encodeURIComponent(r.folder)}&uid=${r.uid}&uidValidity=${r.uidValidity}`;

export interface MailboxSel {
  /** null = unified inbox */
  accountId: string | null;
  folder: string;
}

export type RemoteMode = 'auto' | 'load' | 'block';

/** Until when first pages of message lists ask the server to check with the mail server first (after Refresh). */
let freshUntil = 0;

export const api = {
  me: () => request<Me>('GET', '/api/me'),
  savePreferences: (p: Preferences) => request<Preferences>('PUT', '/api/preferences', p),
  saveName: (name: string) => request<{ name: string }>('PUT', '/api/me/name', { name }),
  version: () => request<VersionInfo>('GET', '/api/version'),
  microsoftAvailable: () => request<{ available: boolean }>('GET', '/api/oauth/microsoft'),
  googleAvailable: () => request<{ available: boolean }>('GET', '/api/oauth/google'),
  startGoogle: (color: string) => request<{ url: string }>('POST', '/api/oauth/google/start', { color }),
  adminGoogle: () => request<GoogleSettingsView>('GET', '/api/admin/google'),
  adminSaveGoogle: (s: { clientId: string; clientSecret: string }) => request<GoogleSettingsView>('PUT', '/api/admin/google', s),
  startMicrosoft: (color: string) => request<{ url: string }>('POST', '/api/oauth/microsoft/start', { color }),
  adminMicrosoft: () => request<MicrosoftSettingsView>('GET', '/api/admin/microsoft'),
  adminSaveMicrosoft: (s: { clientId: string; clientSecret: string; tenant: string; secretExpires?: string | null }) => request<MicrosoftSettingsView>('PUT', '/api/admin/microsoft', s),
  changelog: () => request<{ markdown: string }>('GET', '/api/changelog'),
  logout: () => request<{ redirect: string }>('POST', '/auth/logout'),
  authMethods: () => request<AuthMethods>('GET', '/auth/methods'),
  passwordLogin: (username: string, password: string) => request<{ ok: true }>('POST', '/auth/password/login', { username, password }),
  register: (username: string, password: string) => request<{ ok: true }>('POST', '/auth/password/register', { username, password }),
  changePassword: (current: string, next: string) => request<{ ok: true }>('PUT', '/api/password', { current, next }),

  accounts: () => request<AccountView[]>('GET', '/api/accounts'),
  groups: () => request<MailboxGroupView[]>('GET', '/api/groups'),
  sidebarOrder: (order: { groups: string[]; accounts: { id: string; groupId: string | null }[] }) =>
    request<{ groups: MailboxGroupView[]; accounts: AccountView[] }>('PUT', '/api/sidebar-order', order),
  setPinnedFolders: (accountId: string, folders: string[]) => request<{ ok: boolean }>('PUT', `/api/accounts/${encodeURIComponent(accountId)}/pinned`, { folders }),
  saveGroup: (g: MailboxGroupInput, id?: string) => request<MailboxGroupView[]>(id ? 'PUT' : 'POST', id ? `/api/groups/${encodeURIComponent(id)}` : '/api/groups', g),
  deleteGroup: (id: string) => request<MailboxGroupView[]>('DELETE', `/api/groups/${encodeURIComponent(id)}`),
  setGroupIcon: (id: string, image: string) => request<MailboxGroupView[]>('PUT', `/api/groups/${encodeURIComponent(id)}/icon`, { image }),
  deleteGroupIcon: (id: string) => request<MailboxGroupView[]>('DELETE', `/api/groups/${encodeURIComponent(id)}/icon`),
  testAccount: (account: AccountInput, id?: string) => request<{ ok: true }>('POST', '/api/accounts/test', { account, id }),
  createAccount: (a: AccountInput) => request<AccountView>('POST', '/api/accounts', a),
  updateAccount: (id: string, a: AccountInput) => request<AccountView>('PUT', `/api/accounts/${encodeURIComponent(id)}`, a),
  deleteAccount: (id: string) => request<{ ok: true }>('DELETE', `/api/accounts/${encodeURIComponent(id)}`),
  signatures: () => request<Signature[]>('GET', '/api/signatures'),
  adminUsers: () => request<AdminUser[]>('GET', '/api/admin/users'),
  adminStorage: () => request<StorageReport>('GET', '/api/admin/storage'),
  adminClearCache: (userId: string, accountId?: string) =>
    request<StorageReport>('DELETE', `/api/admin/users/${encodeURIComponent(userId)}/cache${accountId ? `/${encodeURIComponent(accountId)}` : ''}`),
  adminFirebase: () => request<FirebaseSettingsView>('GET', '/api/admin/firebase'),
  adminSaveFirebase: (s: { serviceAccount: string; apiKey: string; appId: string; senderId: string }) => request<FirebaseSettingsView>('PUT', '/api/admin/firebase', s),
  androidPush: () => request<{ firebase: { projectId: string; apiKey: string; appId: string; senderId: string } | null }>('GET', '/api/push/android'),
  registerAndroidToken: (token: string, keys: { p256dh: string; auth: string }) => request<{ ok: true }>('POST', '/api/push/android', { token, keys }),
  adminCreateUser: (u: { username: string; password: string; roleId?: string }) => request<AdminUser[]>('POST', '/api/admin/users', u),
  adminPatchUser: (id: string, patch: { roleId?: string; password?: string; aiAccess?: '' | 'on' | 'off' }) => request<AdminUser[]>('PATCH', `/api/admin/users/${encodeURIComponent(id)}`, patch),
  adminSetPicture: (id: string, image: string) => request<AdminUser[]>('PUT', `/api/admin/users/${encodeURIComponent(id)}/picture`, { image }),
  adminDeletePicture: (id: string) => request<AdminUser[]>('DELETE', `/api/admin/users/${encodeURIComponent(id)}/picture`),
  adminRoles: () => request<RolesView>('GET', '/api/admin/roles'),
  adminSaveRole: (id: string | null, r: { name: string; permissions: Permission[] }) =>
    request<RolesView>(id ? 'PUT' : 'POST', id ? `/api/admin/roles/${encodeURIComponent(id)}` : '/api/admin/roles', r),
  adminDeleteRole: (id: string) => request<RolesView>('DELETE', `/api/admin/roles/${encodeURIComponent(id)}`),
  adminDefaultRole: (roleId: string) => request<RolesView>('PUT', '/api/admin/roles-default', { roleId }),
  unsubscribe: (oneClick: string) => request<{ ok: true }>('POST', '/api/unsubscribe', { oneClick }),
  blocked: () => request<{ accountId: string; address: string; createdAt: string }[]>('GET', '/api/blocked'),
  block: (accountId: string, address: string) => request<{ moved: number }>('POST', '/api/blocked', { accountId, address }),
  unblock: (accountId: string, address: string) => request<{ accountId: string; address: string; createdAt: string }[]>('DELETE', '/api/blocked', { accountId, address }),

  // AI mailbox assistant
  assistantStatus: () => request<{ allowed: boolean; acceptedTerms: boolean; canShare: boolean }>('GET', '/api/assistant/status'),
  acceptAssistantTerms: () => request<{ ok: true }>('POST', '/api/assistant/terms'),
  aiConnections: () => request<AiConnectionView[]>('GET', '/api/assistant/connections'),
  saveAiConnection: (id: string | null, c: AiConnectionInput) =>
    request<AiConnectionView[]>(id ? 'PUT' : 'POST', id ? `/api/assistant/connections/${encodeURIComponent(id)}` : '/api/assistant/connections', c),
  deleteAiConnection: (id: string) => request<AiConnectionView[]>('DELETE', `/api/assistant/connections/${encodeURIComponent(id)}`),
  aiConnectionMailboxes: (id: string, accountIds: string[]) => request<AiConnectionView[]>('PUT', `/api/assistant/connections/${encodeURIComponent(id)}/mailboxes`, { accountIds }),
  aiModels: (t: { id?: string; preset: string; baseUrl: string; apiKey: string }) => inBackground<{ models: string[] }>('POST', '/api/assistant/connections/models', t, 'Listing AI models'),
  aiLimits: (t: { id?: string; preset: string; baseUrl: string; apiKey: string; model: string }) => inBackground<AiLimitReport>('POST', '/api/assistant/connections/limits', t, 'Checking AI limits'),
  aiTest: (t: { id?: string; preset: string; baseUrl: string; apiKey: string; model: string }) => inBackground<{ ok: boolean }>('POST', '/api/assistant/connections/test', t, 'Testing the AI connection'),
  assistantMailbox: (accountId: string) => request<{ settings: MailboxAssistantSettings; rules: AssistantRule[] }>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}`),
  saveAssistantSettings: (accountId: string, s: Omit<MailboxAssistantSettings, 'accountId'>) =>
    request<MailboxAssistantSettings>('PUT', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/settings`, s),
  saveAssistantRule: (accountId: string, id: string | null, r: RuleInput) =>
    request<AssistantRule[]>(id ? 'PUT' : 'POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/rules${id ? `/${encodeURIComponent(id)}` : ''}`, r),
  deleteAssistantRule: (accountId: string, id: string) => request<AssistantRule[]>('DELETE', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/rules/${encodeURIComponent(id)}`),
  orderAssistantRules: (accountId: string, ids: string[]) => request<AssistantRule[]>('PUT', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/rules-order`, { ids }),
  assistantPreview: (accountId: string, limit: number, rule?: RuleInput) =>
    inBackground<{ decisions: AssistantDecision[] }>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/preview`, { limit, ...(rule ? { rule } : {}) }, 'Testing rules on recent mail', { accountId, tab: 'test' }),
  assistantApply: (accountId: string, d: AssistantDecision) =>
    request<{ ok: true }>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/apply`, { ruleId: d.ruleId, folder: d.folder, uidValidity: d.uidValidity, uid: d.uid, subject: d.subject, from: d.from }),
  assistantReviewsDue: () => request<string[]>('GET', '/api/assistant/reviews-due'),
  assistantLearning: (accountId: string) => request<LearningStatus>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/learning`),
  assistantStartLearning: (accountId: string, days: number) => request<LearningStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/learning`, { days }),
  assistantStopLearning: (accountId: string) => request<LearningStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/learning/stop`),
  assistantSuggest: (accountId: string) => inBackground<{ suggestions: RuleSuggestion[] }>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/learning/suggest`, undefined, 'Suggesting rules from learning', { accountId, tab: 'learning' }),
  assistantMailSuggest: (accountId: string) => request<MailSuggestStatus>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/suggest-from-mail`),
  assistantStartMailSuggest: (accountId: string, limit: number, focus: string, folders = false) => request<MailSuggestStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/suggest-from-mail`, { limit, focus, folders }),
  /** Which inbox messages a rule would take (26.12.24). */
  assistantMatches: (accountId: string, rule: RuleInput) => inBackground<RuleMatches>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/matches`, rule, 'Finding the mail a rule would take', { accountId, tab: 'rules' }),
  assistantCorrections: (accountId: string) => request<RuleCorrections[]>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/corrections`),
  assistantDismissCorrections: (accountId: string, ruleId: string) => request<RuleCorrections[]>('DELETE', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/corrections/${encodeURIComponent(ruleId)}`),
  assistantStopMailSuggest: (accountId: string) => request<MailSuggestStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/suggest-from-mail/stop`),
  assistantReview: (accountId: string, what: 'done' | 'later') => request<LearningStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/learning/${what}`),
  /** Cleanups of every mailbox, for the corner indicator (26.12.15). */
  assistantSuggests: () => request<MailSuggestActivity[]>('GET', '/api/assistant/suggests'),
  assistantScans: () => request<(ScanStatus & { accountId: string })[]>('GET', '/api/assistant/scans'),
  assistantScan: (accountId: string) => request<ScanStatus>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/scan`),
  /** restart: from the newest message again instead of where the last run stopped (26.12.12). */
  assistantStartScan: (accountId: string, limit: number, restart = false, ruleIds?: string[]) =>
    request<ScanStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/scan`, { limit, ...(restart ? { restart } : {}), ...(ruleIds ? { ruleIds } : {}) }),
  assistantStopScan: (accountId: string) => request<ScanStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/scan/stop`),
  // The cleanup's AI sort, without rules (26.12.31).
  aiSorts: () => request<AiSortActivity[]>('GET', '/api/assistant/aisorts'),
  aiSort: (accountId: string) => request<AiSortStatus>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/aisort`),
  aiSortFolders: (accountId: string) => request<string[]>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/aisort/folders`),
  aiSortStart: (accountId: string, options: AiSortOptions) => request<AiSortStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/aisort`, options),
  aiSortContinue: (accountId: string) => request<AiSortStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/aisort`, { continue: true }),
  aiSortStop: (accountId: string) => request<AiSortStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/aisort/stop`),
  aiSortClear: (accountId: string) => request<AiSortStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/aisort/clear`),
  aiSortSuggest: (accountId: string) => inBackground<AiSortStatus>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/aisort/suggest`, undefined, 'Suggesting rules from the AI sort', { accountId, tab: 'cleanup' }),
  aiSortApplyOrder: (accountId: string, items: ({ existing: string } | { rule: RuleInput })[]) =>
    request<AssistantRule[]>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/aisort/order`, { items }),
  assistantSenders: (accountId: string, limit: number) => inBackground<SenderGroup[]>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/senders?limit=${limit}`, undefined, 'Grouping the inbox by sender', { accountId, tab: 'cleanup' }),
  assistantArchiveSender: (accountId: string, address: string) => inBackground<{ archived: number }>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/senders/archive`, { address }, `Archiving mail from ${address}`, { accountId, tab: 'cleanup' }),
  assistantUnsubscribe: (accountId: string, oneClick: string) => inBackground<{ ok: true }>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/senders/unsubscribe`, { oneClick }, 'Unsubscribing', { accountId, tab: 'cleanup' }),
  // ---- AI features beyond sorting, and templates (26.12.24) ----
  assistantAsk: (question: string, accountId?: string) => inBackground<AskAnswer>('POST', '/api/assistant/ask', { question, ...(accountId ? { accountId } : {}) }, 'Asking your mail', accountId ? { accountId, tab: 'ask' } : null),
  assistantSummarize: (refs: MessageRef[]) => inBackground<MailSummary>('POST', '/api/assistant/summarize', { refs }, 'Summarizing'),
  assistantDigest: (accountId: string) => request<DigestSettings>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/digest`),
  assistantSetDigest: (accountId: string, hour: number, timeZone: string) => request<DigestSettings>('PUT', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/digest`, { hour, timeZone }),
  assistantDigestNow: (accountId: string) => inBackground<{ subject: string; text: string }>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/digest/now`, undefined, 'Writing the digest', { accountId, tab: 'setup' }),
  invoices: () => request<{ invoices: InvoiceRow[]; status: InvoiceScanStatus }>('GET', '/api/assistant/invoices'),
  invoiceScan: (accountId: string, folder: string, limit: number) => request<InvoiceScanStatus>('POST', '/api/assistant/invoices/scan', { accountId, folder, limit }),
  invoiceStatus: () => request<InvoiceScanStatus>('GET', '/api/assistant/invoices/status'),
  invoiceStop: () => request<InvoiceScanStatus>('POST', '/api/assistant/invoices/stop'),
  invoiceUpdate: (id: number, fields: Partial<InvoiceRow>) => request<{ ok: true }>('PATCH', `/api/assistant/invoices/${id}`, fields),
  invoiceDelete: (id: number) => request<{ ok: true }>('DELETE', `/api/assistant/invoices/${id}`),
  aiUsage: () => request<{ connections: { id: string; name: string; dailyLimit: number }[]; rows: AiUsageRow[] }>('GET', '/api/assistant/usage'),
  templates: () => request<MailTemplate[]>('GET', '/api/templates'),
  saveTemplate: (id: string | null, t: { name: string; subject: string; body: string; shared: boolean }) => request<MailTemplate[]>(id ? 'PUT' : 'POST', `/api/templates${id ? `/${encodeURIComponent(id)}` : ''}`, t),
  deleteTemplate: (id: string) => request<MailTemplate[]>('DELETE', `/api/templates/${encodeURIComponent(id)}`),
  fillTemplate: (accountId: string, body: string, ref: MessageRef | null, note = '') => inBackground<{ text: string }>('POST', '/api/templates/fill', { accountId, body, ref, note }, 'Filling in a template'),
  teamState: (accountId: string, messageId: string) => request<TeamState>('GET', `/api/team/${encodeURIComponent(accountId)}?messageId=${encodeURIComponent(messageId)}`),
  teamAssign: (accountId: string, body: { messageId: string; assignee: string | null; status: 'open' | 'done'; subject: string; sender: string; folder: string; uidValidity: string; uid: number }) =>
    request<TeamState>('PUT', `/api/team/${encodeURIComponent(accountId)}/assign`, body),
  teamNote: (accountId: string, messageId: string, text: string) => request<TeamState>('POST', `/api/team/${encodeURIComponent(accountId)}/notes`, { messageId, text }),
  teamDeleteNote: (accountId: string, messageId: string, id: number) => request<TeamState>('DELETE', `/api/team/${encodeURIComponent(accountId)}/notes/${id}?messageId=${encodeURIComponent(messageId)}`),
  teamAssigned: () => request<{ items: AssignedItem[]; hasTeam: boolean }>('GET', '/api/team/assigned'),
  aliases: () => request<Record<string, string[]>>('GET', '/api/aliases'),
  setAliases: (accountId: string, addresses: string[]) => request<Record<string, string[]>>('PUT', `/api/aliases/${encodeURIComponent(accountId)}`, { addresses }),
  assistantReport: (accountId: string, days: number) => request<AssistantReport>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/report?days=${days}`),
  assistantHistory: (accountId: string) => request<HistoryEntry[]>('GET', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/history`),
  assistantUndo: (accountId: string, id: number) => inBackground<HistoryEntry[]>('POST', `/api/assistant/mailbox/${encodeURIComponent(accountId)}/history/${id}/undo`, undefined, 'Undoing', { accountId, tab: 'history' }),

  setAccountIcon: (id: string, image: string) => request<AccountView>('PUT', `/api/accounts/${encodeURIComponent(id)}/icon`, { image }),
  deleteAccountIcon: (id: string) => request<AccountView>('DELETE', `/api/accounts/${encodeURIComponent(id)}/icon`),
  setPicture: (image: string) => request<{ avatar: string | null }>('PUT', '/api/me/picture', { image }),
  deletePicture: () => request<{ avatar: string | null }>('DELETE', '/api/me/picture'),
  setGravatar: (on: boolean) => request<{ avatar: string | null }>('PUT', '/api/me/gravatar', { on }),
  adminDeleteUser: (id: string) => request<AdminUser[]>('DELETE', `/api/admin/users/${encodeURIComponent(id)}`),
  adminLogin: () => request<LoginSettingsView>('GET', '/api/admin/login'),
  adminSaveLogin: (s: LoginSettingsInput) => request<LoginSettingsView>('PUT', '/api/admin/login', s),
  adminTestLogin: (s: { issuerUrl: string; clientId: string; clientSecret: string }) => request<{ ok: true; issuer: string }>('POST', '/api/admin/login/test', s),
  createSignature: (s: SignatureInput) => request<Signature>('POST', '/api/signatures', s),
  updateSignature: (id: string, s: SignatureInput) => request<Signature>('PUT', `/api/signatures/${encodeURIComponent(id)}`, s),
  deleteSignature: (id: string) => request<{ ok: true }>('DELETE', `/api/signatures/${encodeURIComponent(id)}`),

  folders: (accountId?: string, signal?: AbortSignal) => request<AccountFolders[]>('GET', accountId ? `/api/folders?accountId=${encodeURIComponent(accountId)}` : '/api/folders', undefined, signal),

  /** The user asked to refresh: the next message lists must not come from a cache that may be behind. */
  requestFresh: () => {
    freshUntil = Date.now() + 5000;
  },

  messages: (sel: MailboxSel, cursor: string | null, q: string, unread: boolean, filter = '', quick = false, signal?: AbortSignal) => {
    const p = new URLSearchParams();
    if (sel.accountId) {
      p.set('accountId', sel.accountId);
      p.set('folder', sel.folder);
    }
    if (cursor) p.set('cursor', cursor);
    if (q) p.set('q', q);
    if (unread) p.set('unread', '1');
    if (filter) p.set('filter', filter);
    if (quick) p.set('quick', '1');
    else if (!cursor && Date.now() < freshUntil) p.set('fresh', '1');
    // A search left (another folder opened, the box cleared) is cancelled, so the server stops it (DreyMail 12.8).
    return request<ListResponse>('GET', `/api/messages?${p.toString()}`, undefined, signal);
  },
  /** auto: the server applies the sender-domain allowlist; load / block: override it. */
  /** ahead (26.12.40): fetched ahead, not opened; the server keeps its connection for opening free. */
  message: (r: MessageRef, remote: RemoteMode, ahead = false) =>
    request<MessageDetail>('GET', `/api/message?${refQuery(r)}${remote === 'auto' ? '' : `&remote=${remote === 'load' ? 1 : 0}`}${ahead ? '&ahead=1' : ''}`),
  /** Messages likely opened next: the server fetches their content ahead (DreyMail 14.0). */
  /** How long starting took, until the mail list showed (Settings → Server → Speed, DreyMail 14.5). */
  reportStartup: (ms: number) =>
    request<{ ok: true }>('POST', '/api/speed/startup', { ms: Math.round(ms), remembered: inBrowser && !!(window as { __dmPreload?: { remembered?: boolean } }).__dmPreload?.remembered }),
  warmMessages: (refs: MessageRef[]) => request<{ ok: true }>('POST', '/api/messages/warm', { refs }),
  /** Show original: the source and a summary of its authentication results. */
  original: (r: MessageRef) => request<OriginalMessage>('GET', `/api/message/original?${refQuery(r)}`),
  originalDownloadUrl: (r: MessageRef) => `/api/message/original/download?${refQuery(r)}`,
  attachmentUrl: (r: MessageRef, index: number) => `/api/attachment?${refQuery(r)}&index=${index}`,
  action: (messages: MessageRef[], action: MessageAction) => request<ActionResult>('POST', '/api/messages/actions', { messages, action }),

  send: (payload: ComposePayload, files: File[], sendAt?: Date, onProgress?: (pct: number) => void) =>
    upload<SendResult & { scheduled?: ScheduledSend }>('/api/send', composeForm(payload, files, sendAt), onProgress),
  /** Mail merge (26.12.24): one message per row, sent by the server. */
  mergeSend: (payload: ComposePayload, files: File[], merge: { rows: Record<string, string>[]; emailColumn: string }) => {
    const form = composeForm(payload, files);
    form.append('merge', JSON.stringify(merge));
    return upload<MergeStatus>('/api/send/merge', form);
  },
  mergeStatus: () => request<{ status: MergeStatus | null }>('GET', '/api/send/merge'),
  mergeStop: () => request<{ status: MergeStatus | null }>('POST', '/api/send/merge/stop'),
  scheduled: () => request<ScheduledSend[]>('GET', '/api/scheduled'),
  cancelScheduled: (id: string) => request<ScheduledSend[]>('DELETE', `/api/scheduled/${encodeURIComponent(id)}`),
  undoScheduled: (id: string) =>
    request<{ payload: ComposePayload; files: { filename: string; contentType: string; content: string }[] }>('POST', `/api/scheduled/${encodeURIComponent(id)}/undo`),
  sendScheduledNow: (id: string) => request<ScheduledSend[]>('POST', `/api/scheduled/${encodeURIComponent(id)}/send`),
  saveDraft: (payload: ComposePayload, files: File[], onProgress?: (pct: number) => void) => upload<DraftResult>('/api/drafts', composeForm(payload, files), onProgress),
  discardDraft: (ref: MessageRef) => request<{ ok: true }>('POST', '/api/drafts/discard', { ref }),
  /** A picture from a web page, by its address, fetched by the server to attach (26.12.44). */
  remoteImage: async (url: string): Promise<Blob> => {
    const res = await fetch('/api/compose/remote-image', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'x-dreymail': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) throw new Error("Couldn't get that picture");
    return res.blob();
  },
  imageDomains: () => request<DomainName[]>('GET', '/api/image-domains'),
  addImageDomain: (domain: string) => request<DomainName[]>('POST', '/api/image-domains', { domain }),
  removeImageDomain: (domain: string) => request<DomainName[]>('DELETE', `/api/image-domains/${encodeURIComponent(domain)}`),

  pushKey: () => request<{ publicKey: string }>('GET', '/api/push'),
  addPushSubscription: (sub: PushSubscriptionInput) => request<{ ok: true }>('POST', '/api/push/subscriptions', sub),
  removePushSubscription: (endpoint: string) => request<{ ok: true }>('DELETE', '/api/push/subscriptions', { endpoint }),
  testPush: () => request<{ delivered: number }>('POST', '/api/push/test'),

  savedSearches: () => request<SavedSearch[]>('GET', '/api/searches'),
  saveSearch: (s: Omit<SavedSearch, 'id'>) => request<SavedSearch[]>('POST', '/api/searches', s),
  deleteSearch: (id: string) => request<SavedSearch[]>('DELETE', `/api/searches/${encodeURIComponent(id)}`),

  recipients: (q: string, from?: string) =>
    request<{ name: string; address: string; directory?: boolean }[]>('GET', `/api/recipients?q=${encodeURIComponent(q)}${from ? `&from=${encodeURIComponent(from)}` : ''}`),
};

/**
 * POSTs a form like `request`, reporting upload progress (fetch can't), so the composer can show
 * how far a message with attachments has got (DreyMail).
 */
function upload<T>(url: string, form: FormData, onProgress?: (pct: number) => void): Promise<T> {
  if (!onProgress || typeof XMLHttpRequest === 'undefined') return request<T>('POST', url, form);
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('x-dreymail', '1');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
    };
    // Only the reverse proxy answered, or nothing did: offline when DreyMail doesn't answer at all, as in request().
    const failed = (msg: string, status: number) =>
      void confirmOffline().then((down) => {
        if (down) setOffline(true);
        reject(down ? new OfflineError(msg) : new ApiError(status === 504 ? 'That took too long: the server in front of DreyMail gave up waiting. Try again.' : 'Could not reach DreyMail; try again.', status));
      });
    xhr.onerror = () => failed('Could not reach DreyMail; check the connection and try again', 0);
    xhr.onload = () => {
      const gateway = GATEWAY_STATUS(xhr.status) && !(xhr.getResponseHeader('content-type') ?? '').includes('json');
      if (gateway) return failed("Can't reach DreyMail right now: the server isn't answering.", xhr.status);
      setOffline(false);
      type Body = { error?: string; stale?: boolean } | null;
      let body: Body = null;
      try {
        body = JSON.parse(xhr.responseText) as Body;
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body as T);
      let msg = body?.error ?? xhr.statusText ?? 'Request failed';
      if (xhr.status === 413 && !body?.error) msg = 'Too large: the server in front of DreyMail (a reverse proxy) refused the upload. Its upload size limit needs raising.';
      if (xhr.status === 423) window.dispatchEvent(new Event('dreymail:locked'));
      reject(new ApiError(msg, xhr.status, !!body?.stale));
    };
    xhr.send(form);
  });
}

function composeForm(payload: ComposePayload, files: File[], sendAt?: Date): FormData {
  const form = new FormData();
  form.append('payload', JSON.stringify(payload));
  if (sendAt) form.append('sendAt', sendAt.toISOString());
  for (const f of files) form.append('files', f, f.name);
  return form;
}
export const fetchJson = request;
