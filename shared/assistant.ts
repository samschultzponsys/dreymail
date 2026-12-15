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
  /** A follow-up flag due in `days` days (0 = no due date), with its reminder (26.12.23). */
  | { type: 'followUp'; days: number }
  /** Notify about it even when another action moves it out of the inbox (26.12.23). */
  | { type: 'notify' }
  /** No notification for it, though it stays in the inbox (26.12.23). */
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

/** Mail the assistant sorted that its owner then moved elsewhere, per rule (26.12.23). */
export interface RuleCorrections {
  ruleId: string;
  ruleName: string;
  count: number;
  items: { at: string; from: string; subject: string; sortedTo: string; movedTo: string }[];
}

/** Which inbox messages a rule (or a suggested one) would take (26.12.23). */
export interface RuleMatches {
  /** Messages whose exact conditions fit (all of them, not only those shown). */
  candidates: number;
  /** Candidates the AI was asked about (rules with instructions); equal to candidates otherwise. */
  checked: number;
  items: AssistantDecision[];
}

const within = (later: string | undefined, earlier: string | undefined) => !earlier || (!!later && later.toLowerCase().includes(earlier.trim().toLowerCase()));

/**
 * Rules that can never apply because an earlier rule takes all their mail first (26.12.23): an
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
