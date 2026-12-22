// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: unifiedInbox preference (All inboxes on/off).
// Modified by samschultzponsys, 2026-11-13: Signature types.
// Modified by samschultzponsys, 2026-11-13: notify event for the desktop app.
// Modified by samschultzponsys, 2026-11-13: Android app notifications (Firebase).
// Modified by samschultzponsys, 2026-11-13: your name; interface size.
// Modified by samschultzponsys, 2026-11-13: version and changelog at the bottom left; first name only by default.
// Modified by samschultzponsys, 2026-11-15: account sign-in kind (password or Microsoft).
// Modified by samschultzponsys, 2026-11-15: Sign in with Google for Gmail.
// Modified by samschultzponsys, 2026-11-15: roles and permissions; profile pictures.
// Modified by samschultzponsys, 2026-11-15: choose what the bottom left shows (photo, name or both).
// Modified by samschultzponsys, 2026-11-15: mailbox icons.
// Modified by samschultzponsys, 2026-11-15: your own picture as a mailbox icon.
// Modified by samschultzponsys, 2026-11-15: AI mailbox assistant.
// Modified by samschultzponsys, 2026-11-15: source code link (AGPL §13) with attribution.
// Modified by samschultzponsys, 2026-11-15: copy codes, unsubscribe, block sender, mailbox health.
// Modified by samschultzponsys, 2026-11-15: send later and undo send.
// Modified by samschultzponsys, 2026-11-15: passkey sign-in.
// Modified by samschultzponsys, 2026-11-15: automatic inbox tabs.
// Modified by samschultzponsys, 2026-11-15: automatic single sign-on, with /login to get to the sign-in page.
// Modified by samschultzponsys, 2026-11-15: connecting single sign-on to an existing account.
// Modified by samschultzponsys, 2026-11-16: notifications can show the start of the message.
// Modified by samschultzponsys, 2026-11-16: buttons pinned to each message (preference).
// Modified by samschultzponsys, 2026-11-16: group pictures; right-click a group to edit it.
// Modified by samschultzponsys, 2026-11-17: single sign-on status says whether disconnecting needs a new password.
// Modified by samschultzponsys, 2026-11-17: auto-replies.
// Modified by samschultzponsys, 2026-11-17: space used per user (Settings → Storage).
// Modified by samschultzponsys, 2026-11-17: Not spam action.
// Modified by samschultzponsys, 2026-11-17: Mark as spam; address suggestions scope.
// Modified by samschultzponsys, 2026-11-17: reminder events over the WebSocket.
// Modified by samschultzponsys, 2026-11-18: importance and read receipts; the plain slide transition; follow-up flags; directory suggestions; shared mailboxes; S/MIME.
// Modified by samschultzponsys, 2026-11-24: the live connection's hello carries the server's version (13.8).
// Modified by samschultzponsys, 2026-11-27: mailbox and group changes reach the user's other devices at once.
// Modified by samschultzponsys, 2026-11-30: Show original (message source, SPF/DKIM/DMARC summary).
// Modified by samschultzponsys, 2026-12-02: Me.maxUploadBytes (the composer checks attachment sizes).
// Modified by samschultzponsys, 2026-12-15: reply templates, assignments, views and other additions.
// Modified by samschultzponsys, 2026-12-16: frequently invited people for events.
// Modified by samschultzponsys, 2026-12-21: presence names the browser's push subscription (per-device notification skipping).
// Modified by samschultzponsys, 2026-12-22: a saved draft's attachments come back with the answer.

// Types shared between the server API and the web client.

import type { AddressLines } from './addressLines.js';
import type { Permission } from './permissions.js';
import type { UnsubscribeOptions } from './unsubscribe.js';
import type { InviteView } from './calendar.js';
import type { MailCategory } from './categories.js';
import type { Importance } from './importance.js';

export type TlsMode = 'tls' | 'starttls' | 'none';

export interface AccountInput {
  name: string;
  displayName: string;
  email: string;
  color: string;
  /** Icon key from shared/mailboxIcons.ts; '' or missing = none. */
  icon?: string;
  imap: { host: string; port: number; tls: TlsMode; user: string; password?: string };
  smtp: { host: string; port: number; tls: TlsMode; user: string; password?: string };
  appendSent: boolean;
  /** Conversations as threads (default) or every message on its own (DreyMail). */
  threaded?: boolean;
}

/** Account as returned to the browser. Never contains passwords. */
export interface AccountView {
  id: string;
  name: string;
  displayName: string;
  email: string;
  color: string;
  /** Icon key from shared/mailboxIcons.ts, 'image' for an uploaded picture, '' for the coloured dot (DreyMail). */
  icon: string;
  /** URL of the uploaded picture (whether or not it is the chosen icon), or null. */
  iconImage: string | null;
  imap: { host: string; port: number; tls: TlsMode; user: string };
  smtp: { host: string; port: number; tls: TlsMode; user: string };
  appendSent: boolean;
  /** How DreyMail signs in (DreyMail): a password, or Microsoft / Google sign-in (OAuth). */
  auth: AccountAuth;
  /** A shared Microsoft 365 mailbox opened with this mailbox's sign-in (DreyMail 10.5). */
  sharedOf?: string | null;
  /** The mailbox group it belongs to, if any (DreyMail). */
  groupId?: string | null;
  /** Conversations shown as threads (true) or every message on its own (DreyMail). */
  threaded?: boolean;
  /** Folders pinned in the sidebar; the rest hide behind "show all" (empty: all shown) (DreyMail). */
  pinnedFolders?: string[];
}

/** A group of mailboxes: a sidebar section with its own color, icon and notification switch (DreyMail). */
export interface MailboxGroupView {
  id: string;
  name: string;
  color: string;
  /** Icon key (shared/mailboxIcons.ts), or '' for none. */
  icon: string;
  /** New-mail notifications for its mailboxes. */
  notify: boolean;
  /** Its mailboxes take the group's color and icon. */
  follow: boolean;
  accountIds: string[];
  /** URL of the group's own picture, when that is its icon (icon 'image') (DreyMail 7.2). */
  iconImage?: string | null;
}

export type MailboxGroupInput = Omit<MailboxGroupView, 'id' | 'iconImage'>;

export type AccountAuth = 'password' | 'microsoft' | 'google';

/**
 * What the "Add account" form starts with for this user: the admin's defaults with tokens such as
 * {username} already filled in. Fields without a default are empty.
 */
export interface AccountDefaults {
  name: string;
  displayName: string;
  email: string;
  imap: { host: string; port: number; tls: TlsMode; user: string };
  smtp: { host: string; port: number; tls: TlsMode; user: string };
  /**
   * The admin set a default password. It never reaches the browser: a blank password on a new
   * account is replaced by it on the server, but only while the server is the default one.
   */
  password: boolean;
}

export type SpecialUse = 'inbox' | 'sent' | 'drafts' | 'trash' | 'archive' | 'junk' | 'all' | 'flagged' | 'snoozed';

export interface FolderView {
  path: string;
  name: string;
  delimiter: string;
  parentPath: string;
  specialUse: SpecialUse | null;
  selectable: boolean;
  unread: number | null;
  total: number | null;
}

export interface AccountFolders {
  /** The last known list, sent at once while a fresh one is fetched (DreyMail). */
  refreshing?: boolean;
  accountId: string;
  folders: FolderView[];
  error?: string;
}

export interface Address {
  name: string;
  address: string;
}

export interface MessageSummary {
  accountId: string;
  folder: string;
  uid: number;
  uidValidity: string;
  messageId: string | null;
  /** Parent's Message-ID; with `references`, what ties the message to its conversation. */
  inReplyTo: string | null;
  references: string[];
  subject: string;
  from: Address[];
  to: Address[];
  date: string;
  snippet: string;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  draft: boolean;
  hasAttachments: boolean;
  size: number;
  /** Automatic inbox tab (DreyMail). */
  category?: MailCategory;
  /** High or low importance (DreyMail). */
  importance?: Importance;
  /** ISO time the message returns to the inbox, while it waits in the Snoozed folder. */
  snoozedUntil?: string;
  /** Flagged for follow-up, with its due date if any (DreyMail). */
  followUp?: FollowUp;
  /** Gmail: the message's other labels (DreyMail 10.9). */
  labels?: string[];
}

/** A follow-up flag (DreyMail 10.1): due (ISO) or no date. */
export interface FollowUp {
  due: string | null;
}

/** Per-account position in a mailbox stream. */
export interface AccountCursor {
  uidValidity: string;
  /** Messages with UID strictly below this value have not been returned yet. */
  beforeUid: number;
  done: boolean;
}

export interface ListResponse {
  messages: MessageSummary[];
  /**
   * More messages of the listed messages' conversations that are not in `messages`: your replies
   * in the Sent folder, and older ones from the listed folder.
   */
  related: MessageSummary[];
  /** Opaque cursor for the next page, or null when every source is exhausted. */
  cursor: string | null;
  /** Accounts that could not be queried, with a human-readable reason. */
  /** Mailboxes (and, for searches of many folders, the folder: DreyMail 12.6) that couldn't be read. */
  errors: { accountId: string; folder?: string; error: string }[];
  /** Only what DreyMail's copy holds (a quick search; the full one follows) (DreyMail 12.8). */
  partial?: boolean;
  /** True if the server noticed a UIDVALIDITY change and the client should reload. */
  reset: boolean;
}

export interface AttachmentView {
  index: number;
  filename: string;
  mimeType: string;
  size: number;
  inline: boolean;
  contentId: string | null;
}

export type HtmlStyle = 'simple' | 'designed';

/** A message waiting to be sent (send later / undo send) (DreyMail). */
export interface ScheduledSend {
  id: string;
  accountId: string;
  sendAt: string;
  subject: string;
  to: string;
  status: 'pending' | 'sending' | 'failed';
  error: string;
  /** When it was sent (or scheduled): a short wait from then is "undo send", longer is send later. */
  createdAt: string;
}

/** One check in an Authentication-Results header, e.g. `dkim=pass header.d=example.com`. */
export interface AuthCheck {
  /** spf, dkim, dmarc, arc, bimi, … */
  method: string;
  /** pass, fail, softfail, neutral, none, temperror, permerror, … */
  result: string;
  /** Properties such as `smtp.mailfrom=…`, `header.d=…`, `header.from=…`. */
  details: string[];
  /** The server's own note, e.g. "domain of a@b.com designates 1.2.3.4 as permitted sender". */
  comment: string;
}

/** "Show original": a message's source with a summary of the headers that matter when mail goes astray. */
export interface OriginalSummary {
  messageId: string | null;
  date: string | null;
  from: string | null;
  to: string | null;
  subject: string | null;
  /** The server that wrote the Authentication-Results header the checks come from. */
  authServer: string | null;
  /** No Authentication-Results header: the checks come from ARC-Authentication-Results. */
  authFromArc: boolean;
  checks: AuthCheck[];
  /** How many Received headers (servers the message passed through). */
  hops: number;
}

export interface OriginalMessage {
  summary: OriginalSummary;
  /** The source as text (the first 2 MB when larger: see `truncated`). */
  source: string;
  size: number;
  truncated: boolean;
}

export interface MessageDetail {
  accountId: string;
  folder: string;
  uid: number;
  uidValidity: string;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  subject: string;
  from: Address[];
  to: Address[];
  cc: Address[];
  /** Only present on drafts and sent copies that kept the header. */
  bcc: Address[];
  replyTo: Address[];
  date: string;
  seen: boolean;
  flagged: boolean;
  text: string | null;
  /** Sanitized HTML document body, safe to put in a sandboxed iframe srcdoc. */
  html: string | null;
  /** Sanitized stylesheet from the message's own <style> elements. */
  css: string;
  htmlStyle: HtmlStyle | null;
  remoteContentBlocked: number;
  remoteContentLoaded: boolean;
  /** Some pictures are still downloading on the server: ask again shortly (DreyMail 13.3). */
  imagesPending?: boolean;
  /** Domain of the From address, if it has a valid one. */
  senderDomain: DomainName | null;
  /** Allowlisted domain that made remote images load automatically. */
  imagesAllowedBy: DomainName | null;
  /** The sender is allowlisted, but the message failed DMARC so images were not loaded automatically. */
  allowlistSkipped: 'dmarc-fail' | null;
  attachments: AttachmentView[];
  /** ISO time the message returns to the inbox, while it waits in the Snoozed folder. */
  snoozedUntil?: string;
  /** How to unsubscribe, if the message is from a mailing list (DreyMail). */
  unsubscribe?: UnsubscribeOptions | null;
  /** A calendar invitation (or its update, cancellation or answer) in the message (DreyMail). */
  invite?: InviteView | null;
  /** A one-time code found in the message (DreyMail). */
  code?: string | null;
  /** High or low importance (DreyMail). */
  importance?: Importance;
  /** The sender asked for a read receipt, to this address, and none was sent or declined yet (DreyMail). */
  receiptTo?: string | null;
  /** Flagged for follow-up (DreyMail). */
  followUp?: FollowUp;
  /** S/MIME: encrypted and/or signed, and what the signature check found (DreyMail 10.6). */
  smime?: {
    encrypted: boolean;
    undecryptable?: boolean;
    signed: boolean;
    valid?: boolean;
    trusted?: boolean;
    matchesSender?: boolean;
    signer?: { email: string; name: string; issuer: string };
    problem?: string;
  };
}

/** A domain in its stored ASCII (punycode) form and its human-readable form. */
export interface DomainName {
  domain: string;
  display: string;
}

export type MessageAction =
  | { type: 'seen'; value: boolean }
  | { type: 'flagged'; value: boolean }
  | { type: 'move'; destination: string }
  | { type: 'archive' }
  | { type: 'delete' }
  /** Move to the Snoozed folder until `until` (ISO time), then back to the inbox. Again on a snoozed message: change the time. */
  | { type: 'snooze'; until: string }
  /** Back to the inbox right away. */
  | { type: 'unsnooze' }
  /** Not spam: back to the inbox, marked as not junk, and the sender unblocked (DreyMail). */
  | { type: 'notJunk' }
  /** Spam: to the Junk folder (made if missing), marked as junk (DreyMail). */
  | { type: 'junk' };

/** Where moved messages ended up, so the move can be undone by moving them back. */
export interface UndoInfo {
  accountId: string;
  folder: string;
  uidValidity: string;
  uids: number[];
  restoreTo: string;
}

export interface ActionResult {
  undo: UndoInfo[];
  /** True if messages were permanently deleted (expunged from Trash). */
  permanent: boolean;
  /** Folders that had to be created (e.g. a missing Archive). */
  createdFolders: string[];
  /** Blocked-sender entries removed because their mail was marked as not spam (DreyMail). */
  unblocked?: string[];
}

export type SwipeAction = 'none' | 'delete' | 'archive' | 'toggleRead' | 'toggleFlag';

export interface MessageRef {
  accountId: string;
  folder: string;
  uid: number;
  uidValidity: string;
}

export interface ComposePayload {
  accountId: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  html: string;
  inReplyTo: string | null;
  references: string[];
  /** Attachments carried over from an existing message (forward / draft edit). */
  forwardFrom: (MessageRef & { indices: number[] }) | null;
  /** Existing draft to replace when saving or sending. */
  replaceDraft: MessageRef | null;
  /** Message being replied to; flagged as answered after sending. */
  answering: MessageRef | null;
  /** High or low importance (DreyMail). */
  importance?: Importance | null;
  /** Ask for a read receipt (DreyMail). */
  readReceipt?: boolean;
  /** S/MIME: sign and/or encrypt (DreyMail 10.6). */
  sign?: boolean;
  encrypt?: boolean;
  /** Send as another of the mailbox's addresses (26.12.24); its own address when absent. */
  fromAddress?: string;
  /** Remind me if no reply in this many days (26.12.24). */
  remindNoReply?: number;
}

export interface SendResult {
  messageId: string;
  savedToSent: boolean;
  warning: string | null;
}

/** A mail merge sending on the server (26.12.24). */
export interface MergeStatus {
  running: boolean;
  total: number;
  sent: number;
  failed: { to: string; error: string }[];
  /** Rows without a usable address. */
  skipped: number;
  stopped?: boolean;
  startedAt: string;
  finishedAt?: string | null;
}

export interface DraftResult {
  draft: MessageRef | null;
  /** The saved draft's attachments (26.12.44); absent: fetch the draft to learn them. */
  attachments?: AttachmentView[];
}

/** full: sender and subject in phone notifications; minimal: only "New message" and the account. */
export type NotificationContent = 'full' | 'preview' | 'minimal';

/** Phone screen transitions: off, a plain slide (DreyMail's own, the default), or the running squirrel at a speed. */
export type TransitionSpeed = 'off' | 'slide' | 'fast' | 'medium' | 'slow';

export type FooterIdentity = 'both' | 'name' | 'photo';

/** Small buttons on each message of a conversation (DreyMail). */
export type MessageButton = 'reply' | 'replyAll' | 'forward' | 'archive' | 'delete' | 'flag' | 'seen';
export const MESSAGE_BUTTONS: readonly MessageButton[] = ['reply', 'replyAll', 'forward', 'archive', 'delete', 'flag', 'seen'];
export const DEFAULT_MESSAGE_BUTTONS: MessageButton[] = ['reply', 'replyAll', 'forward', 'delete'];
/** Where and how big each message's buttons are (DreyMail 12.9). */
export interface MessageButtonStyle {
  /** 'bar': a bar at the top of the message that stays in view; 'header': small icons beside the date. */
  place: 'bar' | 'header';
  size: 'small' | 'medium' | 'large';
  /** Names next to the icons. */
  labels: boolean;
}
export const DEFAULT_MESSAGE_BUTTON_STYLE: MessageButtonStyle = { place: 'bar', size: 'medium', labels: true };

/** How a user's cache space is split across their mailboxes (DreyMail 12.3): evenly, or by shares (percent). */
export interface CacheSplit {
  mode: 'even' | 'custom';
  shares: Record<string, number>;
}

/** A folder pinned to the bar above the message list (DreyMail 12.1). */
export interface TopFolder {
  accountId: string;
  folder: string;
}

export interface Preferences {
  theme: 'system' | 'light' | 'dark';
  pageSize: number;
  markReadOnOpen: boolean;
  swipeLeft: SwipeAction;
  swipeRight: SwipeAction;
  notificationContent: NotificationContent;
  /**
   * Android app (26.12.38, on by default): every new-mail notification reaches the phone, also while
   * the app is open, and stays until dismissed there, even when the mail is read on another device.
   * Off: skipped while the app is in use, and removed once the mail is read anywhere.
   */
  phoneAlwaysNotify: boolean;
  /** On phones, the squirrel runs across the screen when switching views. */
  screenTransitions: TransitionSpeed;
  /** Show senders' pictures (Gravatar, Libravatar, their domain's icon) instead of initials. */
  contactPhotos: boolean;
  /** Show the unified "All inboxes" view. Off: every account stays separate and the app opens on the first account. */
  unifiedInbox: boolean;
  /** Bottom left shows the full name; off (default) shows only the first name. */
  showFullName: boolean;
  /** Bottom left (DreyMail): photo and name, name only, or photo only. */
  footerIdentity: FooterIdentity;
  /** Seconds a sent message waits so it can be undone (0 = send at once, at most 600) (DreyMail). */
  undoSendSeconds: number;
  /** Inbox split into Personal / Updates / Newsletters tabs (DreyMail; off by default since 12.1). */
  inboxTabs: boolean;
  /** Folders pinned to the bar above the message list, in their order (DreyMail 12.1). */
  topFolders?: TopFolder[];
  /** How the cache space is split across mailboxes (DreyMail 12.3; default evenly). */
  cacheSplit?: CacheSplit;
  /** Load images by themselves in mail from your own mailboxes' domains (DreyMail). */
  imagesOwnDomains: boolean;
  /** … from people you know: written to, had mail from, or in your contacts (DreyMail; wider since 12.1). */
  imagesContacts: boolean;
  /** Load images in all mail, except Junk (DreyMail 12.1). */
  imagesEveryone?: boolean;
  /** … when every image is on the sender's own domain (DreyMail; they can see you opened it). */
  imagesSenderHosted: boolean;
  /** Sidebar entries shown: Calendar, Scheduled, Saved searches (DreyMail). */
  sidebarCalendar: boolean;
  sidebarScheduled: boolean;
  sidebarSearches: boolean;
  /** Buttons pinned to each message's header in a conversation (DreyMail). */
  messageButtons: MessageButton[];
  /** Where and how big they are (DreyMail 12.9). */
  messageButtonStyle?: MessageButtonStyle;
  /** A conversation's messages newest first (the default since 13.2) or oldest first. */
  threadOrder?: 'newest' | 'oldest';
  /** Whose addresses are suggested when writing (DreyMail): all mailboxes, the sending one, its group, or chosen ones. */
  suggestScope: SuggestScope;
  /** The mailboxes for suggestScope 'chosen'. */
  suggestAccounts: string[];
  /** Also suggest people from the company directory where allowed (DreyMail 10.3). */
  suggestDirectory?: boolean;
  /** People to invite to events often (26.12.32): "Name <a@b>" or "a@b"; checkboxes in the event editor. */
  frequentInvitees?: string[];
  /** Whether the composer shows the Cc and Bcc lines by itself: for all, per group, per mailbox (DreyMail). */
  addressLines: AddressLines;
  /** Folders whose subfolders are folded away in the sidebar, per mailbox (DreyMail; follows the user to every device). */
  collapsedFolders: Record<string, string[]>;
}

/**
 * An email signature (DreyMail). One signature can serve several accounts (shared) or just one
 * (per inbox); each account has at most one.
 */
export interface Signature {
  id: string;
  name: string;
  /** Sanitized HTML. */
  html: string;
  accountIds: string[];
  /** Also added when replying and forwarding, not only to new messages. */
  onReplies: boolean;
}

export type SignatureInput = Omit<Signature, 'id'>;

/** A browser's Web Push subscription, as produced by PushSubscription.toJSON(). */
export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface Me {
  id: string;
  /** What to call the user: their chosen name, else the provider's name (DreyMail). */
  name: string;
  /** The name they set in Settings → General ('' if none). */
  displayName: string;
  email: string;
  preferences: Preferences;
  /** Signs in with a username and password, so can change it in Settings. */
  hasPassword: boolean;
  /** Starting values for a new mail account. */
  accountDefaults: AccountDefaults;
  /** The user's role and what it allows (DreyMail, see shared/permissions.ts). */
  role: { id: string; name: string };
  permissions: Permission[];
  /** Profile picture URL (uploaded, or Gravatar when allowed), or null for initials. */
  avatar: string | null;
  /** Show their Gravatar when no picture is uploaded. */
  gravatar: boolean;
  /** Has uploaded a picture of their own. */
  hasPicture: boolean;
  /** Largest total size of files attached in the composer (DREYMAIL_MAX_UPLOAD_MB). */
  maxUploadBytes: number;
}

export type Registration = 'open' | 'first' | 'closed';

/** Settings → Sign-in, as an administrator sees it (DreyMail). The client secret is never sent. */
export interface LoginSettingsView {
  oidcEnabled: boolean;
  issuerUrl: string;
  clientId: string;
  hasClientSecret: boolean;
  scopes: string;
  label: string;
  passwordLogin: boolean;
  registration: Registration;
  /** Opening DreyMail signs in with OIDC straight away; /login still shows the sign-in page (DreyMail). */
  oidcAutoLogin: boolean;
  /** Fields set by environment variables (compose file): field -> variable name. They override the UI. */
  locked: Partial<Record<'oidcEnabled' | 'issuerUrl' | 'clientId' | 'clientSecret' | 'scopes' | 'label' | 'passwordLogin' | 'registration' | 'oidcAutoLogin', string>>;
  /** Redirect URI to register at the provider. */
  callbackUrl: string;
}

export interface LoginSettingsInput {
  oidcEnabled: boolean;
  issuerUrl: string;
  clientId: string;
  /** New client secret; empty keeps the stored one. */
  clientSecret: string;
  clearClientSecret: boolean;
  scopes: string;
  label: string;
  passwordLogin: boolean;
  registration: Registration;
  oidcAutoLogin?: boolean;
}

/** Settings → Outlook (administrators): the Microsoft app registration for Outlook sign-in. */
export interface MicrosoftSettingsView {
  configured: boolean;
  clientId: string;
  hasClientSecret: boolean;
  tenant: string;
  /** Redirect URI to enter in the app registration. */
  redirectUri: string;
  /** When the client secret expires (YYYY-MM-DD), as entered; Superadmins get a calendar reminder (DreyMail). */
  secretExpires: string | null;
  locked: Partial<Record<'clientId' | 'clientSecret' | 'tenant', string>>;
}

/** Settings → Google (administrators): the OAuth client for Sign in with Google (Gmail). */
export interface GoogleSettingsView {
  configured: boolean;
  clientId: string;
  hasClientSecret: boolean;
  redirectUri: string;
  locked: Partial<Record<'clientId' | 'clientSecret', string>>;
}

/** GET /api/version (DreyMail). */
export interface VersionInfo {
  /** This server's version, e.g. "2.0". */
  version: string;
  /** A newer release exists (administrators only; null for others or when unknown). */
  update: { version: string; url: string } | null;
}

/** Settings → Android (administrators): Firebase for the Android app's notifications. */
export interface FirebaseSettingsView {
  /** Everything the app and the server need is set. */
  configured: boolean;
  hasServiceAccount: boolean;
  projectId: string;
  serviceAccountEmail: string;
  apiKey: string;
  appId: string;
  senderId: string;
  locked: Partial<Record<'serviceAccount' | 'apiKey' | 'appId' | 'senderId', string>>;
}

/** A user in Settings → Users (DreyMail). */
/** A user's rows in the main database, in bytes, by what they hold (Settings → Storage). */
export interface StorageDatabaseUsage {
  /** Profile picture and uploaded mailbox and group icons. */
  pictures: number;
  calendar: number;
  /** Mail waiting to be sent later (with its attachments). */
  scheduled: number;
  ai: number;
  /** Mailboxes, settings, signatures, saved searches, recipients and everything else. */
  settings: number;
}

/** One mailbox's copy in the mail cache. */
export interface StorageMailboxUsage {
  accountId: string;
  /** Null for a mailbox that no longer exists (its copy is removed shortly). */
  name: string | null;
  email: string;
  folders: number;
  messages: number;
  /** Encrypted message summaries, conversation keys and the folder list. */
  messageBytes: number;
  /** Messages whose full content is kept. */
  bodies: number;
  bodyBytes: number;
}

export interface StorageUserUsage {
  id: string;
  name: string;
  avatar: string | null;
  database: StorageDatabaseUsage;
  mailboxes: StorageMailboxUsage[];
  /** Everything above, in bytes. */
  total: number;
}

/** Settings → Storage (administration): space used, per user and in total. */
export interface StorageReport {
  /** The SQLite files on disk (with their write-ahead logs). */
  files: { name: string; bytes: number }[];
  /** False when the mail cache is switched off. */
  cacheEnabled: boolean;
  users: StorageUserUsage[];
}

/** Address suggestions when writing come from: every mailbox, the one you write from, its group, or chosen mailboxes. */
export type SuggestScope = 'all' | 'mailbox' | 'group' | 'chosen';

export interface AdminUser {
  id: string;
  name: string;
  username: string;
  email: string;
  login: 'password' | 'oidc' | 'dev';
  /** Single sign-on is connected to this (password) account too (DreyMail). */
  sso?: boolean;
  roleId: string;
  /** Superadmin because of DREYMAIL_ADMIN_USERS (can't be changed in the UI). */
  adminByEnv: boolean;
  avatar: string | null;
  hasPicture: boolean;
  /** AI assistant for this user: '' = as the role says, or switched on/off for them. */
  aiAccess: '' | 'on' | 'off';
  accounts: number;
  createdAt: string;
}

/** Login options shown on the sign-in page (GET /auth/methods). */
/** Settings → Profile → Single sign-on: is it connected to this account (DreyMail)? */
export interface SsoStatus {
  /** OIDC is set up on this server. */
  available: boolean;
  /** The provider's name ("Sign in with …"). */
  label: string;
  /** Signing in with single sign-on opens this account. */
  connected: boolean;
  /** When it was connected (null for accounts made by single sign-on itself). */
  connectedAt: string | null;
  /** It can be disconnected without locking the account out (with a passkey, or a new password). */
  canDisconnect: boolean;
  /** Disconnecting needs a new password, because the account has no other way in (no passkey). */
  needsPassword: boolean;
}

export interface AuthMethods {
  password: boolean;
  /** A new password account can be created right now. */
  registration: boolean;
  /** auto: go to the provider as soon as the sign-in page opens (except at /login) (DreyMail). */
  oidc: { label: string; auto?: boolean } | null;
  dev: boolean;
  /** Running version (DreyMail), for the source code link on the sign-in page. */
  version?: string;
  /** Some user has a passkey: offer "Sign in with a passkey" (DreyMail). */
  passkeys?: boolean;
}

export type ServerEvent =
  | { type: 'mailbox'; accountId: string; folder: string }
  | { type: 'reset'; accountId: string; folder: string }
  /** A snoozed message is back in the inbox (uid is null if the server couldn't tell). */
  | { type: 'snoozeEnded'; accountId: string; uidValidity: string; uid: number | null; from: string; subject: string }
  /**
   * A notification about new (or woken) mail, for the DreyMail desktop app, which shows it as a
   * native notification in the account's colour. Browsers use Web Push instead and ignore this.
   */
  | { type: 'notify'; accountId: string; title: string; body: string; tag: string; url: string }
  /** On (re)connecting; `version`: the server's (DreyMail 13.8), so open pages notice an update. */
  | { type: 'hello'; version?: string }
  /** The user's preferences changed on some device: fetch them again (DreyMail). */
  | { type: 'preferences' }
  /** The user's mailboxes or groups changed on some device (an icon, a color…): fetch them again (DreyMail 26.11). */
  | { type: 'accounts' }
  /** An event reminder is due: the desktop app shows it as a notification, every app opens its reminder window (DreyMail). */
  | { type: 'reminder'; title: string; body: string; tag: string; url: string; joinUrl: string | null }
  /** Reminders were dismissed or snoozed on some device: fetch them again (DreyMail). */
  | { type: 'reminders' };

/**
 * Sent by the browser over the WebSocket: whether the app is in front of the user right now
 * (visible and focused). Since 26.12.38 only that device's own notification is skipped: the phone
 * while the Android app is in use, a browser while that browser is.
 */
export type ClientEvent = {
  type: 'presence';
  active: boolean;
  /** DreyMail desktop app: this session shows its own notifications for new mail. */
  notifications?: boolean;
  /** This browser's Web Push subscription (26.12.38): only it is skipped while this page is in use. */
  endpoint?: string;
};

/** An automatic reply (out of office, sick, on leave, …) sent by the server to new mail (DreyMail). */
export interface AutoReply {
  id: string;
  /** The user's own name for it ("Out of office"). */
  name: string;
  /** Subject of the reply; {subject} is the original message's subject. */
  subject: string;
  /** Plain text; {subject} is the original message's subject. */
  body: string;
  enabled: boolean;
  /** Only between these times (ISO), when set. */
  startsAt: string | null;
  endsAt: string | null;
  /** Which mailboxes it answers for: all of them, or these mailboxes and the mailboxes of these groups. */
  allMailboxes: boolean;
  accountIds: string[];
  groupIds: string[];
  /** Each sender gets it at most once in this many days (per mailbox). */
  intervalDays: number;
  createdAt: string;
  updatedAt: string;
}

export type AutoReplyInput = Omit<AutoReply, 'id' | 'createdAt' | 'updatedAt'>;

/** A reply template: your own, or one shared with everyone on the server (26.12.24). */
export interface MailTemplate {
  id: string;
  name: string;
  subject: string;
  /** Plain text; [brackets] are blanks the AI (or you) fill in. */
  body: string;
  shared: boolean;
  /** Yours to change. */
  mine: boolean;
  owner: string;
}

/** Someone on a team: everyone on the server with a mailbox of the same address (26.12.24). */
export interface TeamMember {
  id: string;
  name: string;
}

/** A message's assignment and the team's notes on it (26.12.24). */
export interface TeamState {
  team: TeamMember[];
  assignee: string | null;
  status: 'open' | 'done';
  by: string | null;
  at: string | null;
  notes: { id: number; userId: string; name: string; text: string; at: string; mine: boolean }[];
}

/** A message assigned to you (or that you assigned), with where it is. */
export interface AssignedItem {
  accountId: string;
  mailbox: string;
  messageId: string;
  subject: string;
  sender: string;
  folder: string;
  uidValidity: string;
  uid: number;
  status: 'open' | 'done';
  assignee: string | null;
  assigneeName: string;
  by: string;
  byName: string;
  at: string;
}
