// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-12-16: where the cleanup's AI sort is, and what it did.

// Storage for the AI mailbox assistant (tables made by the migration in db.ts): AI connections
// with their sealed keys, each mailbox's settings and rules, the history of what was done, and
// requests per connection per day.

import crypto from 'node:crypto';
import { presetFor, type AiApi, type AiConnectionView } from '../../../shared/aiProviders.js';
import type { AiFeature, AiUsageRow, DigestSettings, InvoiceRow, AssistantDecision, AssistantReport, AssistantRule, HistoryEntry, LearningStatus, MailboxAssistantSettings, RuleAction, RuleConditions, RuleCorrections, RuleInput } from '../../../shared/assistant.js';
import type { Store } from '../db.js';

export interface ConnectionInput {
  name: string;
  preset: string;
  baseUrl: string;
  model: string;
  /** '' keeps the stored key. */
  apiKey: string;
  clearKey?: boolean;
  dailyLimit: number;
  /** Most requests a minute (0 = no pace) (26.12.13). */
  perMinute?: number;
}

export interface StoredConnection {
  id: string;
  userId: string | null;
  name: string;
  preset: string;
  api: AiApi;
  baseUrl: string;
  model: string;
  apiKey: string;
  dailyLimit: number;
  /** Most requests a minute, spaced out evenly (0 = as fast as it answers) (26.12.13). */
  perMinute?: number;
}

/** What undoing a history entry does: move messages back, or set flags back. */
export type UndoStep =
  | { type: 'move'; from: string; uidValidity: string; uids: number[]; to: string }
  | { type: 'flag'; folder: string; uidValidity: string; uids: number[]; flag: 'seen' | 'flagged'; value: boolean }
  | { type: 'label'; folder: string; uidValidity: string; uids: number[]; label: string; gmail: boolean };

const today = () => new Date().toISOString().slice(0, 10);
const json = <T>(s: string, fallback: T): T => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

export class AssistantStore {
  constructor(private readonly store: Store) {}

  private get db() {
    return this.store.db;
  }

  private keyContext(id: string) {
    return `ai-connection:${id}`;
  }

  // ---- access -----------------------------------------------------------------

  /** '' = as the role says, 'on' / 'off' = set for this user by an administrator. */
  access(userId: string): '' | 'on' | 'off' {
    const r = this.db.prepare('SELECT ai_access FROM users WHERE id = ?').get(userId) as { ai_access: string } | undefined;
    return r?.ai_access === 'on' || r?.ai_access === 'off' ? r.ai_access : '';
  }

  setAccess(userId: string, value: '' | 'on' | 'off') {
    this.db.prepare('UPDATE users SET ai_access = ? WHERE id = ?').run(value, userId);
  }

  acceptedTerms(userId: string): boolean {
    const r = this.db.prepare('SELECT ai_terms_at FROM users WHERE id = ?').get(userId) as { ai_terms_at: number } | undefined;
    return !!r?.ai_terms_at;
  }

  acceptTerms(userId: string) {
    this.db.prepare('UPDATE users SET ai_terms_at = ? WHERE id = ?').run(Date.now(), userId);
  }

  // ---- connections --------------------------------------------------------------

  private rowToConnection(r: Record<string, unknown>): StoredConnection {
    let apiKey = '';
    try {
      apiKey = r.api_key ? this.store.openSecret(this.keyContext(String(r.id)), String(r.api_key)) : '';
    } catch {
      /* unreadable: treat as missing */
    }
    return {
      id: String(r.id),
      userId: (r.user_id as string | null) ?? null,
      name: String(r.name),
      preset: String(r.preset),
      api: r.api as AiApi,
      baseUrl: String(r.base_url),
      model: String(r.model),
      apiKey,
      dailyLimit: Number(r.daily_limit),
      perMinute: Number(r.per_minute ?? 0),
    };
  }

  /** A connection the user may use: their own, or a shared one (if `shared` allowed). */
  connection(userId: string, id: string, allowShared: boolean): StoredConnection | null {
    const r = this.db.prepare('SELECT * FROM ai_connections WHERE id = ? AND (user_id = ? OR (user_id IS NULL AND ?))').get(id, userId, allowShared ? 1 : 0) as
      | Record<string, unknown>
      | undefined;
    return r ? this.rowToConnection(r) : null;
  }

  listConnections(userId: string, allowShared: boolean): AiConnectionView[] {
    const rows = this.db
      .prepare('SELECT * FROM ai_connections WHERE user_id = ? OR (user_id IS NULL AND ?) ORDER BY user_id IS NULL, created_at')
      .all(userId, allowShared ? 1 : 0) as Record<string, unknown>[];
    const links = this.db.prepare('SELECT account_id, connection_id FROM ai_mailboxes WHERE user_id = ?').all(userId) as { account_id: string; connection_id: string | null }[];
    const day = today();
    return rows.map((r) => {
      const c = this.rowToConnection(r);
      const used = this.db.prepare('SELECT requests FROM ai_usage WHERE connection_id = ? AND day = ?').get(c.id, day) as { requests: number } | undefined;
      return {
        id: c.id,
        name: c.name,
        preset: c.preset,
        api: c.api,
        baseUrl: c.baseUrl,
        model: c.model,
        hasKey: !!c.apiKey,
        dailyLimit: c.dailyLimit,
        perMinute: c.perMinute ?? 0,
        shared: c.userId === null,
        accountIds: links.filter((l) => l.connection_id === c.id).map((l) => l.account_id),
        usedToday: used?.requests ?? 0,
      };
    });
  }

  /** Creates (id null) or changes a connection; `owner` null = shared. Null if not found. */
  saveConnection(owner: string | null, id: string | null, input: ConnectionInput): string | null {
    const preset = presetFor(input.preset) ?? presetFor('custom')!;
    const existing = id ? (this.db.prepare('SELECT * FROM ai_connections WHERE id = ? AND user_id IS ?').get(id, owner) as Record<string, unknown> | undefined) : undefined;
    if (id && !existing) return null;
    const connId = id ?? crypto.randomUUID();
    const oldKey = existing ? this.rowToConnection(existing).apiKey : '';
    const key = input.clearKey ? '' : input.apiKey.trim() || oldKey;
    const sealed = key ? this.store.sealSecret(this.keyContext(connId), key) : '';
    if (existing) {
      this.db
        .prepare('UPDATE ai_connections SET name = ?, preset = ?, api = ?, base_url = ?, model = ?, api_key = ?, daily_limit = ?, per_minute = ? WHERE id = ?')
        .run(input.name, preset.id, preset.api, input.baseUrl, input.model, sealed, input.dailyLimit, input.perMinute ?? 0, connId);
    } else {
      this.db
        .prepare('INSERT INTO ai_connections (id, user_id, name, preset, api, base_url, model, api_key, daily_limit, per_minute, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(connId, owner, input.name, preset.id, preset.api, input.baseUrl, input.model, sealed, input.dailyLimit, input.perMinute ?? 0, Date.now());
    }
    return connId;
  }

  deleteConnection(owner: string | null, id: string): boolean {
    return this.db.prepare('DELETE FROM ai_connections WHERE id = ? AND user_id IS ?').run(id, owner).changes > 0;
  }

  /** Counts one request (and its tokens) against today's limit. */
  recordUsage(connectionId: string, inputTokens: number, outputTokens: number, feature: AiFeature = 'sort') {
    this.db
      .prepare(
        `INSERT INTO ai_usage (connection_id, day, requests, input_tokens, output_tokens) VALUES (?, ?, 1, ?, ?)
         ON CONFLICT (connection_id, day) DO UPDATE SET requests = requests + 1, input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens`,
      )
      .run(connectionId, today(), inputTokens, outputTokens);
    // Per feature too, for the usage page (26.12.24).
    this.db
      .prepare(
        `INSERT INTO ai_usage_features (connection_id, day, feature, requests, input_tokens, output_tokens) VALUES (?, ?, ?, 1, ?, ?)
         ON CONFLICT (connection_id, day, feature) DO UPDATE SET requests = requests + 1, input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens`,
      )
      .run(connectionId, today(), feature, inputTokens, outputTokens);
  }

  /** Requests and tokens per day and feature for these connections, the last `days` days. */
  usage(connectionIds: string[], days: number): AiUsageRow[] {
    if (!connectionIds.length) return [];
    const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
    const rows = this.db
      .prepare(`SELECT * FROM ai_usage_features WHERE day >= ? AND connection_id IN (${connectionIds.map(() => '?').join(',')}) ORDER BY day DESC, feature`)
      .all(since, ...connectionIds) as { connection_id: string; day: string; feature: string; requests: number; input_tokens: number; output_tokens: number }[];
    return rows.map((r) => ({ connectionId: r.connection_id, day: r.day, feature: r.feature as AiFeature, requests: r.requests, inputTokens: r.input_tokens, outputTokens: r.output_tokens }));
  }

  // ---- daily digests (26.12.24) --------------------------------------------------------------

  digest(userId: string, accountId: string): DigestSettings {
    const r = this.db.prepare('SELECT digest_hour, digest_tz, digest_last FROM ai_mailboxes WHERE account_id = ? AND user_id = ?').get(accountId, userId) as
      | { digest_hour: number; digest_tz: string; digest_last: string }
      | undefined;
    return { hour: r?.digest_hour ?? -1, timeZone: r?.digest_tz || 'UTC', last: r?.digest_last ?? '' };
  }

  setDigest(userId: string, accountId: string, hour: number, timeZone: string) {
    // The mailbox's settings row first (it may not exist yet).
    this.db.prepare('INSERT INTO ai_mailboxes (account_id, user_id) VALUES (?, ?) ON CONFLICT (account_id) DO NOTHING').run(accountId, userId);
    this.db.prepare('UPDATE ai_mailboxes SET digest_hour = ?, digest_tz = ? WHERE account_id = ? AND user_id = ?').run(hour, timeZone, accountId, userId);
  }

  digestSent(userId: string, accountId: string, day: string) {
    this.db.prepare('UPDATE ai_mailboxes SET digest_last = ? WHERE account_id = ? AND user_id = ?').run(day, accountId, userId);
  }

  digestMailboxes(): { userId: string; accountId: string; hour: number; timeZone: string; last: string }[] {
    return (this.db.prepare('SELECT user_id, account_id, digest_hour, digest_tz, digest_last FROM ai_mailboxes WHERE digest_hour >= 0').all() as { user_id: string; account_id: string; digest_hour: number; digest_tz: string; digest_last: string }[]).map(
      (r) => ({ userId: r.user_id, accountId: r.account_id, hour: r.digest_hour, timeZone: r.digest_tz || 'UTC', last: r.digest_last }),
    );
  }

  // ---- invoices (26.12.24) ---------------------------------------------------------------------

  hasInvoice(accountId: string, messageId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM ai_invoices WHERE account_id = ? AND message_id = ?').get(accountId, messageId);
  }

  saveInvoice(userId: string, messageId: string, i: Omit<InvoiceRow, 'id'>) {
    this.db
      .prepare(
        `INSERT INTO ai_invoices (user_id, account_id, message_id, folder, uid_validity, uid, received, sender, subject, kind, vendor, number, amount, currency, issued, due, location)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (account_id, message_id) DO UPDATE SET folder = excluded.folder, uid_validity = excluded.uid_validity, uid = excluded.uid, kind = excluded.kind, vendor = excluded.vendor,
           number = excluded.number, amount = excluded.amount, currency = excluded.currency, issued = excluded.issued, due = excluded.due, location = excluded.location`,
      )
      .run(userId, i.accountId, messageId, i.folder, i.uidValidity, i.uid, i.received, i.sender, i.subject, i.kind, i.vendor, i.number, i.amount, i.currency, i.issued, i.due, i.location);
  }

  invoices(userId: string): InvoiceRow[] {
    const rows = this.db.prepare('SELECT * FROM ai_invoices WHERE user_id = ? ORDER BY received DESC LIMIT 5000').all(userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id),
      accountId: String(r.account_id),
      folder: String(r.folder),
      uidValidity: String(r.uid_validity),
      uid: Number(r.uid),
      received: String(r.received),
      sender: String(r.sender),
      subject: String(r.subject),
      kind: String(r.kind) as InvoiceRow['kind'],
      vendor: String(r.vendor),
      number: String(r.number),
      amount: r.amount === null ? null : Number(r.amount),
      currency: String(r.currency),
      issued: String(r.issued),
      due: String(r.due),
      location: String(r.location),
    }));
  }

  updateInvoice(userId: string, id: number, fields: Partial<Pick<InvoiceRow, 'vendor' | 'number' | 'amount' | 'currency' | 'issued' | 'due' | 'location' | 'kind'>>) {
    const cols = Object.keys(fields).filter((k) => ['vendor', 'number', 'amount', 'currency', 'issued', 'due', 'location', 'kind'].includes(k));
    if (!cols.length) return;
    this.db.prepare(`UPDATE ai_invoices SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ? AND user_id = ?`).run(...cols.map((c) => (fields as Record<string, string | number | null>)[c] ?? null), id, userId);
  }

  deleteInvoice(userId: string, id: number) {
    this.db.prepare('DELETE FROM ai_invoices WHERE id = ? AND user_id = ?').run(id, userId);
  }

  usedToday(connectionId: string): number {
    const r = this.db.prepare('SELECT requests FROM ai_usage WHERE connection_id = ? AND day = ?').get(connectionId, today()) as { requests: number } | undefined;
    return r?.requests ?? 0;
  }

  // ---- mailboxes ---------------------------------------------------------------------

  mailbox(userId: string, accountId: string): MailboxAssistantSettings {
    const r = this.db.prepare('SELECT * FROM ai_mailboxes WHERE account_id = ? AND user_id = ?').get(accountId, userId) as
      | { enabled: number; connection_id: string | null; accuracy: number; hold_new?: number }
      | undefined;
    return { accountId, enabled: r?.enabled === 1, connectionId: r?.connection_id ?? null, accuracy: r?.accuracy ?? 4, holdNew: (r?.hold_new ?? 1) === 1 };
  }

  saveMailbox(userId: string, s: MailboxAssistantSettings) {
    this.db
      .prepare(
        `INSERT INTO ai_mailboxes (account_id, user_id, connection_id, enabled, accuracy, hold_new) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (account_id) DO UPDATE SET connection_id = excluded.connection_id, enabled = excluded.enabled, accuracy = excluded.accuracy, hold_new = excluded.hold_new`,
      )
      .run(s.accountId, userId, s.connectionId, s.enabled ? 1 : 0, Math.min(4, Math.max(1, Math.round(s.accuracy))), s.holdNew === false ? 0 : 1);
  }

  /**
   * Where "Sort existing mail" stopped in this mailbox's inbox (26.12.12): messages below UID
   * `below` (of that UIDVALIDITY) are still to be checked; `checked` were checked so far.
   */
  scanCursor(userId: string, accountId: string): { uidValidity: string; below: number; checked: number } | null {
    const r = this.db.prepare('SELECT scan_uidvalidity, scan_below, scan_checked FROM ai_mailboxes WHERE account_id = ? AND user_id = ?').get(accountId, userId) as
      | { scan_uidvalidity: string; scan_below: number; scan_checked: number }
      | undefined;
    return r && r.scan_uidvalidity ? { uidValidity: r.scan_uidvalidity, below: r.scan_below, checked: r.scan_checked } : null;
  }

  setScanCursor(userId: string, accountId: string, c: { uidValidity: string; below: number; checked: number } | null) {
    this.saveMailbox(userId, this.mailbox(userId, accountId)); // the row exists
    this.db
      .prepare('UPDATE ai_mailboxes SET scan_uidvalidity = ?, scan_below = ?, scan_checked = ? WHERE account_id = ? AND user_id = ?')
      .run(c?.uidValidity ?? '', c?.below ?? 0, c?.checked ?? 0, accountId, userId);
  }

  // ---- work that survives a restart (26.12.16) ---------------------------------------------

  /** A cleanup's messages still to go (0 = none) and the day it paused at the daily limit ('' = not paused). */
  setScanRun(userId: string, accountId: string, left: number, pausedDay = '') {
    this.saveMailbox(userId, this.mailbox(userId, accountId)); // the row exists
    this.db.prepare('UPDATE ai_mailboxes SET scan_left = ?, scan_paused_day = ? WHERE account_id = ? AND user_id = ?').run(Math.max(0, left), pausedDay, accountId, userId);
  }

  scanRun(userId: string, accountId: string): { left: number; pausedDay: string } {
    const r = this.db.prepare('SELECT scan_left, scan_paused_day FROM ai_mailboxes WHERE account_id = ? AND user_id = ?').get(accountId, userId) as
      | { scan_left: number; scan_paused_day: string }
      | undefined;
    return { left: r?.scan_left ?? 0, pausedDay: r?.scan_paused_day ?? '' };
  }

  /** Cleanups with messages still to go, every user's. */
  unfinishedScans(): { userId: string; accountId: string; left: number; pausedDay: string }[] {
    return (this.db.prepare('SELECT user_id, account_id, scan_left, scan_paused_day FROM ai_mailboxes WHERE scan_left > 0').all() as {
      user_id: string;
      account_id: string;
      scan_left: number;
      scan_paused_day: string;
    }[]).map((r) => ({ userId: r.user_id, accountId: r.account_id, left: r.scan_left, pausedDay: r.scan_paused_day }));
  }

  /** New inbox mail the assistant hasn't finished sorting. */
  pendingNew(userId: string, accountId: string): { uidValidity: string; uids: number[]; since: number } | null {
    const r = this.db.prepare('SELECT pending_new FROM ai_mailboxes WHERE account_id = ? AND user_id = ?').get(accountId, userId) as { pending_new: string } | undefined;
    const p = r?.pending_new ? json<{ uidValidity: string; uids: number[]; since: number } | null>(r.pending_new, null) : null;
    return p && Array.isArray(p.uids) && p.uids.length ? p : null;
  }

  addPendingNew(userId: string, accountId: string, uidValidity: string, uids: number[]) {
    const p = this.pendingNew(userId, accountId);
    const same = p && p.uidValidity === uidValidity ? p : null;
    const next = { uidValidity, uids: [...new Set([...(same?.uids ?? []), ...uids])].slice(-500), since: same?.since ?? Date.now() };
    this.saveMailbox(userId, this.mailbox(userId, accountId));
    this.db.prepare('UPDATE ai_mailboxes SET pending_new = ? WHERE account_id = ? AND user_id = ?').run(JSON.stringify(next), accountId, userId);
  }

  removePendingNew(userId: string, accountId: string, uids: number[]) {
    const p = this.pendingNew(userId, accountId);
    if (!p) return;
    const left = p.uids.filter((u) => !uids.includes(u));
    this.db
      .prepare('UPDATE ai_mailboxes SET pending_new = ? WHERE account_id = ? AND user_id = ?')
      .run(left.length ? JSON.stringify({ ...p, uids: left }) : '', accountId, userId);
  }

  /** Mailboxes with new mail not sorted yet, every user's. */
  mailboxesWithPendingNew(): { userId: string; accountId: string }[] {
    return (this.db.prepare("SELECT user_id, account_id FROM ai_mailboxes WHERE pending_new != ''").all() as { user_id: string; account_id: string }[]).map((r) => ({
      userId: r.user_id,
      accountId: r.account_id,
    }));
  }

  /** Points these mailboxes at a connection (others that used it keep it unless listed in `release`). */
  assignConnection(userId: string, connectionId: string | null, accountIds: string[], release: string[]) {
    for (const accountId of release) {
      this.db.prepare('UPDATE ai_mailboxes SET connection_id = NULL WHERE account_id = ? AND user_id = ? AND connection_id = ?').run(accountId, userId, connectionId);
    }
    for (const accountId of accountIds) this.saveMailbox(userId, { ...this.mailbox(userId, accountId), connectionId });
  }

  /** Every (user, mailbox) with the assistant switched on, or learning. */
  enabledMailboxes(): { userId: string; accountId: string }[] {
    return (this.db.prepare('SELECT user_id, account_id FROM ai_mailboxes WHERE enabled = 1 OR learning_until > ?').all(Date.now()) as { user_id: string; account_id: string }[]).map((r) => ({
      userId: r.user_id,
      accountId: r.account_id,
    }));
  }

  // ---- learning mode ---------------------------------------------------------------------

  learning(userId: string, accountId: string): LearningStatus {
    const r = this.db.prepare('SELECT learning_from, learning_until, review_after FROM ai_mailboxes WHERE account_id = ? AND user_id = ?').get(accountId, userId) as
      | { learning_from: number; learning_until: number; review_after: number }
      | undefined;
    const now = Date.now();
    const n = (this.db.prepare('SELECT COUNT(*) AS n FROM ai_observations WHERE account_id = ? AND user_id = ?').get(accountId, userId) as { n: number }).n;
    if (!r || !r.learning_from) return { from: null, until: null, active: false, reviewDue: false, observations: n };
    return {
      from: new Date(r.learning_from).toISOString(),
      until: new Date(r.learning_until).toISOString(),
      active: r.learning_until > now,
      // review_after 0 = reviewed (or never due); otherwise due once learning ended and the reminder time passed.
      reviewDue: r.review_after > 0 && r.learning_until <= now && r.review_after <= now,
      observations: n,
    };
  }

  /** Start (or extend) learning until `until`; a fresh start forgets earlier observations. */
  startLearning(userId: string, accountId: string, until: number, fresh: boolean) {
    this.saveMailbox(userId, this.mailbox(userId, accountId));
    const now = Date.now();
    if (fresh) this.db.prepare('DELETE FROM ai_observations WHERE account_id = ? AND user_id = ?').run(accountId, userId);
    this.db
      .prepare('UPDATE ai_mailboxes SET learning_from = CASE WHEN ? OR learning_from = 0 THEN ? ELSE learning_from END, learning_until = ?, review_after = ? WHERE account_id = ? AND user_id = ?')
      .run(fresh ? 1 : 0, now, until, until, accountId, userId);
  }

  /** End learning now; the review becomes due. */
  stopLearning(userId: string, accountId: string) {
    const now = Date.now();
    this.db.prepare('UPDATE ai_mailboxes SET learning_until = ?, review_after = ? WHERE account_id = ? AND user_id = ? AND learning_until > ?').run(now, now, accountId, userId, now);
  }

  /** Review done (0) or postponed until `when`. */
  setReviewAfter(userId: string, accountId: string, when: number) {
    this.db.prepare('UPDATE ai_mailboxes SET review_after = ? WHERE account_id = ? AND user_id = ?').run(when, accountId, userId);
  }

  /** Mailboxes of this user whose learning ended and want a review. */
  reviewsDue(userId: string): string[] {
    const now = Date.now();
    return (this.db.prepare('SELECT account_id FROM ai_mailboxes WHERE user_id = ? AND learning_from > 0 AND learning_until <= ? AND review_after > 0 AND review_after <= ?').all(userId, now, now) as { account_id: string }[]).map(
      (r) => r.account_id,
    );
  }

  observe(userId: string, accountId: string, o: { kind: string; messageId: string; sender: string; subject: string; detail?: Record<string, unknown> }) {
    this.db
      .prepare('INSERT INTO ai_observations (user_id, account_id, at, kind, message_id, sender, subject, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(userId, accountId, Date.now(), o.kind, o.messageId, o.sender.slice(0, 320), o.subject.slice(0, 300), JSON.stringify(o.detail ?? {}));
    // At most 20,000 observations per mailbox.
    this.db
      .prepare('DELETE FROM ai_observations WHERE account_id = ? AND id NOT IN (SELECT id FROM ai_observations WHERE account_id = ? ORDER BY id DESC LIMIT 20000)')
      .run(accountId, accountId);
  }

  observations(userId: string, accountId: string): { at: number; kind: string; messageId: string; sender: string; subject: string; detail: Record<string, unknown> }[] {
    return (this.db.prepare('SELECT at, kind, message_id, sender, subject, detail FROM ai_observations WHERE account_id = ? AND user_id = ? ORDER BY id').all(accountId, userId) as Record<string, unknown>[]).map((r) => ({
      at: Number(r.at),
      kind: String(r.kind),
      messageId: String(r.message_id),
      sender: String(r.sender),
      subject: String(r.subject),
      detail: json<Record<string, unknown>>(String(r.detail), {}),
    }));
  }

  // ---- rules ---------------------------------------------------------------------------

  listRules(userId: string, accountId: string): AssistantRule[] {
    const rows = this.db.prepare('SELECT * FROM ai_rules WHERE user_id = ? AND account_id = ? ORDER BY position, created_at').all(userId, accountId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      instructions: String(r.instructions),
      conditions: json<RuleConditions>(String(r.conditions), {}),
      actions: json<RuleAction[]>(String(r.actions), []),
      enabled: r.enabled === 1,
    }));
  }

  saveRule(userId: string, accountId: string, id: string | null, input: RuleInput): string | null {
    if (id) {
      const n = this.db
        .prepare('UPDATE ai_rules SET name = ?, instructions = ?, conditions = ?, actions = ?, enabled = ? WHERE id = ? AND user_id = ? AND account_id = ?')
        .run(input.name, input.instructions, JSON.stringify(input.conditions), JSON.stringify(input.actions), input.enabled ? 1 : 0, id, userId, accountId).changes;
      return n ? id : null;
    }
    const ruleId = crypto.randomUUID();
    const pos = (this.db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM ai_rules WHERE account_id = ?').get(accountId) as { p: number }).p;
    this.db
      .prepare('INSERT INTO ai_rules (id, user_id, account_id, name, instructions, conditions, actions, enabled, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(ruleId, userId, accountId, input.name, input.instructions, JSON.stringify(input.conditions), JSON.stringify(input.actions), input.enabled ? 1 : 0, pos, Date.now());
    return ruleId;
  }

  deleteRule(userId: string, accountId: string, id: string): boolean {
    return this.db.prepare('DELETE FROM ai_rules WHERE id = ? AND user_id = ? AND account_id = ?').run(id, userId, accountId).changes > 0;
  }

  /** New order of a mailbox's rules (ids not listed keep their place after the listed ones). */
  reorderRules(userId: string, accountId: string, ids: string[]) {
    ids.forEach((id, i) => this.db.prepare('UPDATE ai_rules SET position = ? WHERE id = ? AND user_id = ? AND account_id = ?').run(i, id, userId, accountId));
  }

  // ---- history ---------------------------------------------------------------------

  addHistory(userId: string, accountId: string, source: HistoryEntry['source'], decision: AssistantDecision, undo: UndoStep[]): number {
    const r = this.db
      .prepare('INSERT INTO ai_history (user_id, account_id, at, source, decision, undo) VALUES (?, ?, ?, ?, ?, ?)')
      .run(userId, accountId, Date.now(), source, JSON.stringify(decision), JSON.stringify(undo));
    // Keep the newest 2,000 entries per mailbox.
    this.db
      .prepare('DELETE FROM ai_history WHERE account_id = ? AND id NOT IN (SELECT id FROM ai_history WHERE account_id = ? ORDER BY id DESC LIMIT 2000)')
      .run(accountId, accountId);
    return Number(r.lastInsertRowid);
  }

  listHistory(userId: string, accountId: string, limit = 200): HistoryEntry[] {
    const rows = this.db.prepare('SELECT * FROM ai_history WHERE user_id = ? AND account_id = ? ORDER BY id DESC LIMIT ?').all(userId, accountId, limit) as Record<string, unknown>[];
    return rows.map((r) => {
      const undo = json<UndoStep[]>(String(r.undo), []);
      return {
        ...json<AssistantDecision>(String(r.decision), {} as AssistantDecision),
        id: Number(r.id),
        at: new Date(Number(r.at)).toISOString(),
        source: r.source as HistoryEntry['source'],
        undoable: undo.length > 0 && r.undone !== 1,
        undone: r.undone === 1,
      };
    });
  }

  /** The History tab's report (26.12.24): what each rule did over the past `days`, from the history log. */
  report(userId: string, accountId: string, days: number): AssistantReport {
    const since = Date.now() - days * 86_400_000;
    const rows = this.db
      .prepare("SELECT decision, undone FROM ai_history WHERE user_id = ? AND account_id = ? AND at > ? AND source IN ('auto', 'scan') ORDER BY id DESC")
      .all(userId, accountId, since) as { decision: string; undone: number }[];
    const per = new Map<string, { matched: number; undone: number }>();
    const out: AssistantReport = { days, checked: rows.length, acted: 0, undone: 0, errors: 0, recentErrors: [], rules: [], requests: 0 };
    for (const r of rows) {
      const d = json<AssistantDecision>(r.decision, {} as AssistantDecision);
      if (d.error) {
        out.errors++;
        if (out.recentErrors.length < 5 && !out.recentErrors.includes(d.error)) out.recentErrors.push(d.error);
        continue;
      }
      if (!d.ruleId) continue;
      out.acted++;
      if (r.undone === 1) out.undone++;
      const g = per.get(d.ruleId) ?? { matched: 0, undone: 0 };
      g.matched++;
      if (r.undone === 1) g.undone++;
      per.set(d.ruleId, g);
    }
    const corrections = this.db
      .prepare('SELECT rule_id, COUNT(*) AS n FROM ai_corrections WHERE user_id = ? AND account_id = ? AND at > ? GROUP BY rule_id')
      .all(userId, accountId, since) as { rule_id: string; n: number }[];
    const fixed = new Map(corrections.map((c) => [c.rule_id, Number(c.n)]));
    out.rules = this.listRules(userId, accountId)
      .map((rule) => ({ ruleId: rule.id, name: rule.name, enabled: rule.enabled, matched: per.get(rule.id)?.matched ?? 0, undone: per.get(rule.id)?.undone ?? 0, corrections: fixed.get(rule.id) ?? 0 }))
      .sort((a, b) => b.matched - a.matched);
    const box = this.mailbox(userId, accountId);
    if (box.connectionId) {
      const day = new Date(since).toISOString().slice(0, 10);
      const u = this.db.prepare('SELECT COALESCE(SUM(requests), 0) AS n FROM ai_usage WHERE connection_id = ? AND day > ?').get(box.connectionId, day) as { n: number };
      out.requests = Number(u.n);
    }
    return out;
  }

  historyUndo(userId: string, accountId: string, id: number): UndoStep[] | null {
    const r = this.db.prepare('SELECT undo, undone FROM ai_history WHERE id = ? AND user_id = ? AND account_id = ?').get(id, userId, accountId) as
      | { undo: string; undone: number }
      | undefined;
    if (!r || r.undone === 1) return null;
    return json<UndoStep[]>(r.undo, []);
  }

  markUndone(id: number) {
    this.db.prepare('UPDATE ai_history SET undone = 1 WHERE id = ?').run(id);
  }

  // ---- corrections (26.12.24) --------------------------------------------------------------

  /**
   * The newest sorting (in the last 30 days) that left a message in `folder` with UID `uid`: what
   * the assistant did, so a move by its owner afterwards can be noted against the rule.
   */
  sortedInto(userId: string, accountId: string, folder: string, uid: number): { ruleId: string; ruleName: string; from: string; subject: string } | null {
    const rows = this.db
      .prepare("SELECT decision, undo FROM ai_history WHERE user_id = ? AND account_id = ? AND at > ? AND undone = 0 AND source IN ('auto', 'scan') ORDER BY id DESC LIMIT 2000")
      .all(userId, accountId, Date.now() - 30 * 86_400_000) as { decision: string; undo: string }[];
    for (const r of rows) {
      const step = json<UndoStep[]>(r.undo, []).find((s) => s.type === 'move');
      if (step && step.type === 'move' && step.from === folder && step.uids.includes(uid)) {
        const d = json<AssistantDecision>(r.decision, {} as AssistantDecision);
        if (d.ruleId) return { ruleId: d.ruleId, ruleName: d.ruleName, from: d.from, subject: d.subject };
      }
    }
    return null;
  }

  addCorrection(userId: string, accountId: string, c: { ruleId: string; ruleName: string; sender: string; subject: string; sortedTo: string; movedTo: string }) {
    this.db
      .prepare('INSERT INTO ai_corrections (user_id, account_id, at, rule_id, rule_name, sender, subject, sorted_to, moved_to) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(userId, accountId, Date.now(), c.ruleId, c.ruleName, c.sender.slice(0, 300), c.subject.slice(0, 300), c.sortedTo, c.movedTo);
    this.db.prepare('DELETE FROM ai_corrections WHERE account_id = ? AND id NOT IN (SELECT id FROM ai_corrections WHERE account_id = ? ORDER BY id DESC LIMIT 500)').run(accountId, accountId);
  }

  /** Corrections per rule, newest first. */
  corrections(userId: string, accountId: string): RuleCorrections[] {
    const rows = this.db
      .prepare('SELECT * FROM ai_corrections WHERE user_id = ? AND account_id = ? ORDER BY id DESC')
      .all(userId, accountId) as { rule_id: string; rule_name: string; sender: string; subject: string; sorted_to: string; moved_to: string; at: number }[];
    const by = new Map<string, RuleCorrections>();
    for (const r of rows) {
      const g = by.get(r.rule_id) ?? { ruleId: r.rule_id, ruleName: r.rule_name, count: 0, items: [] };
      g.count++;
      if (g.items.length < 10) g.items.push({ at: new Date(r.at).toISOString(), from: r.sender, subject: r.subject, sortedTo: r.sorted_to, movedTo: r.moved_to });
      by.set(r.rule_id, g);
    }
    return [...by.values()].sort((a, b) => b.count - a.count);
  }

  dismissCorrections(userId: string, accountId: string, ruleId: string) {
    this.db.prepare('DELETE FROM ai_corrections WHERE user_id = ? AND account_id = ? AND rule_id = ?').run(userId, accountId, ruleId);
  }

  // ---- the cleanup's AI sort (26.12.31) -----------------------------------------------------

  aiSortState<T>(userId: string, accountId: string): T | null {
    const r = this.db.prepare('SELECT state FROM ai_sort_runs WHERE user_id = ? AND account_id = ?').get(userId, accountId) as { state: string } | undefined;
    return r ? json<T | null>(r.state, null) : null;
  }

  setAiSortState(userId: string, accountId: string, state: unknown | null) {
    if (state === null) this.db.prepare('DELETE FROM ai_sort_runs WHERE user_id = ? AND account_id = ?').run(userId, accountId);
    else this.db.prepare('INSERT INTO ai_sort_runs (user_id, account_id, state) VALUES (?, ?, ?) ON CONFLICT(user_id, account_id) DO UPDATE SET state = excluded.state').run(userId, accountId, JSON.stringify(state));
  }

  /** Every saved AI sort, every user's (to go on after a restart or the daily limit). */
  aiSortStates<T>(): { userId: string; accountId: string; state: T }[] {
    return (this.db.prepare('SELECT user_id, account_id, state FROM ai_sort_runs').all() as { user_id: string; account_id: string; state: string }[])
      .map((r) => ({ userId: r.user_id, accountId: r.account_id, state: json<T | null>(r.state, null) }))
      .filter((r): r is { userId: string; accountId: string; state: T } => r.state !== null);
  }

  /** What an AI sort moved where, and why (kept for the run's rule suggestions, the newest 5,000). */
  addAiSortLog(userId: string, accountId: string, e: { sender: string; subject: string; from: string; to: string; reason: string }) {
    this.db
      .prepare('INSERT INTO ai_sort_log (user_id, account_id, sender, subject, from_folder, to_folder, reason) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(userId, accountId, e.sender.slice(0, 300), e.subject.slice(0, 200), e.from.slice(0, 500), e.to.slice(0, 500), e.reason.slice(0, 300));
  }

  trimAiSortLog(userId: string, accountId: string) {
    this.db
      .prepare('DELETE FROM ai_sort_log WHERE user_id = ? AND account_id = ? AND id NOT IN (SELECT id FROM ai_sort_log WHERE user_id = ? AND account_id = ? ORDER BY id DESC LIMIT 5000)')
      .run(userId, accountId, userId, accountId);
  }

  clearAiSortLog(userId: string, accountId: string) {
    this.db.prepare('DELETE FROM ai_sort_log WHERE user_id = ? AND account_id = ?').run(userId, accountId);
  }

  aiSortLogCount(userId: string, accountId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM ai_sort_log WHERE user_id = ? AND account_id = ?').get(userId, accountId) as { n: number }).n;
  }

  aiSortLog(userId: string, accountId: string): { sender: string; subject: string; from: string; to: string; reason: string }[] {
    return (this.db.prepare('SELECT sender, subject, from_folder, to_folder, reason FROM ai_sort_log WHERE user_id = ? AND account_id = ? ORDER BY id').all(userId, accountId) as Record<string, string>[]).map((r) => ({
      sender: r.sender!,
      subject: r.subject!,
      from: r.from_folder!,
      to: r.to_folder!,
      reason: r.reason!,
    }));
  }
}
