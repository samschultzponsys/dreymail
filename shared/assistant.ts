// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import type { UnsubscribeOptions } from './unsubscribe.js';

/**
 * The AI mailbox assistant: rules per mailbox, what they do, and the record of what was done.
 * Rules are checked in order and the first that applies wins. A rule's exact conditions (if any)
 * must hold first; a rule with plain-language instructions then asks the AI, a rule without them
 * applies on its conditions alone and costs nothing.
 */

export type RuleAction =
  | { type: 'move'; folder: string }
  | { type: 'label'; name: string }
  | { type: 'archive' }
  | { type: 'read' }
  | { type: 'star' }
  | { type: 'trash' }
  | { type: 'spam' }
  /** Forward the message to an address (DreyMail 9.8). */
  | { type: 'forward'; to: string }
  /** Have the AI write a reply, saved in Drafts for the owner to check and send (9.8). */
  | { type: 'draftReply'; instructions: string }
  /** Unsubscribe with the sender's one-click link (RFC 8058) when the message has one (9.8). */
  | { type: 'unsubscribe' }
  /** An Outlook category (Outlook / Microsoft 365 mailboxes; a label elsewhere) (9.8). */
  | { type: 'category'; name: string }
  /** A follow-up flag due in `days` days (0 = no due date), with its reminder (26.12.24). */
  | { type: 'followUp'; days: number }
  /** Notify about it even when another action moves it out of the inbox (26.12.24). */
  | { type: 'notify' }
  /** No notification for it, though it stays in the inbox (26.12.24). */
  | { type: 'silence' };

export const RULE_ACTION_LABELS: Record<RuleAction['type'], string> = {
  move: 'Move to folder',
  label: 'Add label',
  archive: 'Archive',
  read: 'Mark as read',
  star: 'Star',
  trash: 'Move to Trash',
  spam: 'Mark as spam',
  forward: 'Forward to',
  draftReply: 'Draft a reply (AI)',
  unsubscribe: 'Unsubscribe (one click)',
  category: 'Outlook category',
  followUp: 'Flag for follow-up',
  notify: 'Notify me anyway',
  silence: "Don't notify me",
};

export interface RuleConditions {
  /** Sender name or address contains (case-insensitive). */
  from?: string;
  /** A recipient contains. */
  to?: string;
  /** Subject contains. */
  subject?: string;
  hasAttachment?: boolean;
}

export interface AssistantRule {
  id: string;
  name: string;
  /** Plain-language description of the mail this rule is for; '' = conditions only. */
  instructions: string;
  conditions: RuleConditions;
  actions: RuleAction[];
  enabled: boolean;
}

export type RuleInput = Omit<AssistantRule, 'id'>;

export interface MailboxAssistantSettings {
  accountId: string;
  /** The assistant acts on new mail in this mailbox. */
  enabled: boolean;
  connectionId: string | null;
  /** 1–4, see ACCURACY_LEVELS in shared/aiProviders.ts. */
  accuracy: number;
  /**
   * New mail stays out of the inbox list until the assistant has sorted it (26.12.12), at most
   * HOLD_MAX_MS; on by default.
   */
  holdNew: boolean;
}

/** New mail waits this long at most for the assistant before it shows in the inbox anyway. */
export const HOLD_MAX_MS = 90_000;

/** Learning mode of a mailbox. */
export interface LearningStatus {
  /** ISO times; null when learning was never started. */
  from: string | null;
  until: string | null;
  active: boolean;
  /** Ended and its suggestions not reviewed yet. */
  reviewDue: boolean;
  observations: number;
}

export const LEARNING_PERIODS = [
  { days: 3, label: '3 days' },
  { days: 7, label: '1 week' },
  { days: 14, label: '2 weeks' },
  { days: 30, label: '1 month' },
] as const;

/** A rule learning mode (or a look at the mail itself) proposes, with the evidence for it. */
export interface RuleSuggestion extends RuleInput {
  evidence: string;
  /**
   * How many of the messages read it is for (suggestions from the mail itself, 26.12.23): counted
   * exactly for a rule on exact conditions only, the AI's estimate when it has instructions.
   */
  matches?: number;
  matchesEstimated?: boolean;
}

/** Rules suggested from the mail itself (26.12.23): reading the inbox, then asking the AI. */
export interface MailSuggestStatus {
  running: boolean;
  phase: 'reading' | 'thinking' | null;
  /** Messages read so far, of `total`. */
  read: number;
  total: number;
  /** Kinds of mail the messages read fold into (one line each for the AI). */
  patterns: number;
  /** AI requests made so far, of `requests`. */
  asked: number;
  requests: number;
  suggestions: RuleSuggestion[] | null;
  /** E.g. only part of the mail was looked at, for the daily limit. */
  note: string | null;
  error: string | null;
  finishedAt: string | null;
}

/** A rule suggestion job in the bottom-corner activity card (26.12.25): its progress, without the suggestions. */
export type MailSuggestActivity = Omit<MailSuggestStatus, 'suggestions'> & { accountId: string; suggested: number | null };

/** One message the assistant handled (or would handle, in a preview). */
export interface AssistantDecision {
  uid: number;
  uidValidity: string;
  folder: string;
  subject: string;
  from: string;
  date: string;
  ruleId: string | null;
  ruleName: string;
  reason: string;
  actions: RuleAction[];
  error?: string;
}

export interface HistoryEntry extends AssistantDecision {
  id: number;
  at: string;
  source: 'auto' | 'scan' | 'manual';
  /** Can still be undone (moves are moved back, flags restored). */
  undoable: boolean;
  undone: boolean;
}

export interface AssistantStatus {
  /** The user may use the assistant (role permission or a per-user switch). */
  allowed: boolean;
  /** The user accepted the "AI can make mistakes" notice. */
  acceptedTerms: boolean;
}

/** A one-time cleanup of existing mail (progress). */
export interface ScanStatus {
  running: boolean;
  total: number;
  done: number;
  acted: number;
  errors: number;
  lastError: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /**
   * Messages checked by earlier runs that a new run skips (26.12.12): it goes on from the oldest
   * one checked. 0 when it starts from the newest.
   */
  resumeChecked?: number;
  /** The run stopped at the AI connection's daily limit; it can go on tomorrow, or with a higher limit. */
  stoppedAtLimit?: boolean;
  /** Paused at the daily limit, it goes on by itself the next day (26.12.16). Stop ends that. */
  continuesTomorrow?: boolean;
}

/** Inbox mail of one sender (the senders cleanup). */
export interface SenderGroup {
  address: string;
  name: string;
  count: number;
  unread: number;
  latest: string;
  /** How to unsubscribe, from the List-Unsubscribe header: one-click (RFC 8058), a web page, or an email. */
  unsubscribe: UnsubscribeOptions | null;
}

/** Mail the assistant sorted that its owner then moved elsewhere, per rule (26.12.24). */
export interface RuleCorrections {
  ruleId: string;
  ruleName: string;
  count: number;
  items: { at: string; from: string; subject: string; sortedTo: string; movedTo: string }[];
}

/** Which inbox messages a rule (or a suggested one) would take (26.12.24). */
export interface RuleMatches {
  /** Messages whose exact conditions fit (all of them, not only those shown). */
  candidates: number;
  /** Candidates the AI was asked about (rules with instructions); equal to candidates otherwise. */
  checked: number;
  items: AssistantDecision[];
}

const within = (later: string | undefined, earlier: string | undefined) => !earlier || (!!later && later.toLowerCase().includes(earlier.trim().toLowerCase()));

/**
 * Rules that can never apply because an earlier rule takes all their mail first (26.12.24): an
 * enabled earlier rule on exact conditions only, whose conditions every message of the later rule
 * also meets. Returns the later rule's id → the earlier rule.
 */
export function hiddenRules(rules: AssistantRule[]): Map<string, AssistantRule> {
  const out = new Map<string, AssistantRule>();
  rules.forEach((b, i) => {
    if (!b.enabled) return;
    const a = rules.slice(0, i).find((r) => {
      if (!r.enabled || r.instructions.trim()) return false;
      const c = r.conditions;
      if (!c.from && !c.to && !c.subject && c.hasAttachment === undefined) return false;
      return within(b.conditions.from, c.from) && within(b.conditions.to, c.to) && within(b.conditions.subject, c.subject) && (c.hasAttachment === undefined || c.hasAttachment === b.conditions.hasAttachment);
    });
    if (a) out.set(b.id, a);
  });
  return out;
}

// ---- AI features beyond sorting (26.12.24) ---------------------------------------------------

/** What an AI request was for, on the usage page. */
export type AiFeature = 'sort' | 'learning' | 'suggest' | 'reply' | 'ask' | 'digest' | 'invoices' | 'summary' | 'template' | 'aisort';
export const AI_FEATURE_LABELS: Record<AiFeature, string> = {
  sort: 'Sorting mail',
  aisort: 'AI sort (cleanup)',
  learning: 'Learning mode',
  suggest: 'Suggesting rules',
  reply: 'Reply drafts',
  ask: 'Ask your mail',
  digest: 'Daily digests',
  invoices: 'Invoices',
  summary: 'Summaries',
  template: 'Filling templates',
};

/** AI requests and tokens per connection, day and feature. */
export interface AiUsageRow {
  connectionId: string;
  day: string;
  feature: AiFeature;
  requests: number;
  inputTokens: number;
  outputTokens: number;
}

/** An answer from your mail, with the messages it came from. */
export interface AskAnswer {
  answer: string;
  sources: { accountId: string; folder: string; uid: number; uidValidity: string; subject: string; from: string; date: string }[];
  /** What was searched for. */
  searched: string[];
}

/** A message or conversation in a few lines. */
export interface MailSummary {
  summary: string;
  /** Things someone is asked to do, with who and when where it says. */
  actions: string[];
}

/** A mailbox's daily digest: at this hour (0–23, -1 = off) in this time zone. */
export interface DigestSettings {
  hour: number;
  timeZone: string;
  /** The day of the last digest (YYYY-MM-DD in its time zone), '' = never. */
  last: string;
}

/** An invoice, bill, receipt or statement read from mail. */
export interface InvoiceRow {
  id: number;
  accountId: string;
  folder: string;
  uidValidity: string;
  uid: number;
  received: string;
  sender: string;
  subject: string;
  kind: 'invoice' | 'receipt' | 'statement' | 'bill' | 'credit' | 'other';
  vendor: string;
  number: string;
  amount: number | null;
  currency: string;
  /** YYYY-MM-DD or ''. */
  issued: string;
  due: string;
  location: string;
}

/** Reading invoices from a mailbox (progress). */
export interface InvoiceScanStatus {
  running: boolean;
  /** Messages looked at (headers), of `total`. */
  looked: number;
  total: number;
  /** That looked like invoices and were read by the AI. */
  candidates: number;
  read: number;
  found: number;
  error: string | null;
  finishedAt: string | null;
}

/** What the assistant did in a mailbox over the past days (26.12.24): the History tab's report. */
export interface AssistantReport {
  days: number;
  /** Messages it looked at (new mail and cleanups). */
  checked: number;
  /** Of those, ones a rule acted on. */
  acted: number;
  /** Actions the owner undid. */
  undone: number;
  errors: number;
  /** The newest few error messages, newest first. */
  recentErrors: string[];
  /** Every current rule, with what it did; most matches first. */
  rules: { ruleId: string; name: string; enabled: boolean; matched: number; undone: number; corrections: number }[];
  /** AI requests in that time on the mailbox's AI connection (every feature, every mailbox on it). */
  requests: number;
}

// ---- the cleanup's AI sort (26.12.31) ------------------------------------------------------------

/** What an AI sort goes through and how: no rules, the AI picks each message's folder. */
export interface AiSortOptions {
  /** Folders to go through, each newest first (INBOX, and any others, also ones mail was sorted into). */
  folders: string[];
  /** At most this many messages in all. */
  limit: number;
  /** How to sort, in the owner's words ("by restaurant location: Elm Street, Main St, …"). */
  focus: string;
  /** The AI may make a folder when none fits (at most 40 a run). */
  newFolders: boolean;
  /** Where new folders go ('' = the top level). */
  parent: string;
  /** How much of each message the AI reads (1–4, as the mailbox's accuracy setting). */
  accuracy: number;
}

/** One place in a suggested rule order: one of the mailbox's rules as it is, or a new rule. */
export type OrderedRule = { existing: string; name: string; note: string } | { rule: RuleSuggestion };

export interface AiSortStatus {
  running: boolean;
  phase: 'sorting' | 'suggesting' | null;
  /** Messages to go through in this run, and how many were. */
  total: number;
  done: number;
  moved: number;
  errors: number;
  lastError: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** Folders the AI made. */
  created: string[];
  stoppedAtLimit?: boolean;
  /** Paused at the daily limit: goes on by itself tomorrow. */
  continuesTomorrow?: boolean;
  /** A run that stopped part way and can go on. */
  canContinue?: boolean;
  options: AiSortOptions | null;
  /** Rules suggested from what the run did, in the order they should be checked (the mailbox's own rules among them). */
  suggestions: OrderedRule[] | null;
  suggestError: string | null;
  /** Messages the run moved that suggestions can learn from. */
  logged: number;
}

export type AiSortActivity = Omit<AiSortStatus, 'suggestions' | 'options'> & { accountId: string; suggested: number | null };

