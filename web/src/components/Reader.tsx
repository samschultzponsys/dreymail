// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: spacing and layout fixes (account tag, phone Compose button).
// Modified by samschultzponsys, 2026-11-13: tablet/foldable two-pane layout; interface size.
// Modified by samschultzponsys, 2026-11-15: copy codes, unsubscribe and block sender.
// Modified by samschultzponsys, 2026-11-15: calendar invitation card.
// Modified by samschultzponsys, 2026-11-16: larger toolbar with names; buttons pinned to each message.
// Modified by samschultzponsys, 2026-11-17: pinned buttons on every opened message, not only in conversations.
// Modified by samschultzponsys, 2026-11-17: Not spam button in Junk; Spam button elsewhere.
// Modified by samschultzponsys, 2026-11-17: the receiving mailbox's name as a bubble in its color.
// Modified by samschultzponsys, 2026-11-17: attached pictures open in an image viewer; a download arrow on their chip.
// Modified by samschultzponsys, 2026-11-17: Gmail labels of the message.
// Modified by samschultzponsys, 2026-11-18: importance, read-receipt requests, printing; follow-up flags.
// Modified by samschultzponsys, 2026-11-23: each message's buttons as a bar at its top that stays in view, in your order and size.
// Modified by samschultzponsys, 2026-11-24: phones: a clear Back button that stays put, the other buttons scroll sideways.
// Modified by samschultzponsys, 2026-11-24: conversations newest first (or oldest first, a setting); pictures fill in after the message shows.
// Modified by samschultzponsys, 2026-11-30: Show original (toolbar button; right-click on a message header).
// Modified by samschultzponsys, 2026-12-03: right-click with text selected keeps the usual menu (Copy).
// Modified by samschultzponsys, 2026-12-03: a downloaded attachment opens with another tap; the Android app saves it into Downloads.
// Modified by samschultzponsys, 2026-12-04: an opened message never stays blank: a spinner until it loads, Try again on an error.
// Modified by samschultzponsys, 2026-12-04: the copy a reply quotes is fetched ahead, so Reply opens at once.
// Modified by samschultzponsys, 2026-12-14: no error over a message kept on this device while offline.
// Modified by samschultzponsys, 2026-12-15: phones: the toolbar at the bottom, no second row of big buttons; the action wheel.
// Modified by samschultzponsys, 2026-12-15: Summarize (AI), Assign and team notes on a message.
// Modified by samschultzponsys, 2026-12-21: a message opened while fetched ahead is asked for as opened.
// Modified by samschultzponsys, 2026-12-22: Save as: the message as a PDF, a Word document or a picture (PNG, JPG, JPEG XL).
// Modified by samschultzponsys, 2026-12-22: Save as buttons beside each message's view switches (web and desktop); Ctrl+P prints the open message.
// Modified by samschultzponsys, 2026-12-22: the Save as button beside each message in the Android app too.

import { openNow } from '../warm';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { InviteCard } from './InviteCard';
import { GmailLabels } from './GmailLabels';
import { ReadReceipt } from './ReadReceipt';
import { printMessage, setPrintable } from '../print';
import { FollowUpMenu } from './FollowUpMenu';
import { fetchJson } from '../api';
import { unreachable } from '../offline';
import { ActionWheel, type WheelItem } from './ActionWheel';
import { onWheelChange, savedWheel, WHEEL_NAMES, type WheelAction } from '../actionWheel';
import {
  AlarmClock,
  Archive,
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  FlagTriangleRight,
  Printer,
  FileCode2,
  Download,
  Flag,
  FolderInput,
  Forward,
  ImageOff,
  LoaderCircle,
  Mail,
  MailOpen,
  Paperclip,
  Image as ImageIcon,
  PenSquare,
  Reply,
  ShieldAlert,
  ShieldCheck,
  ReplyAll,
  Trash2,
  Ban,
  Copy,
  KeyRound,
  MailX,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ConversationRow } from '../../../shared/threads';
import { DEFAULT_MESSAGE_BUTTONS, type AccountFolders, type AccountView, type AttachmentView, type DomainName, type MessageAction, type MessageButton, type MessageDetail, type MessageRef, type MessageSummary, DEFAULT_MESSAGE_BUTTON_STYLE, type MessageButtonStyle } from '../../../shared/types';
import { api, ApiError } from '../api';
import { SummaryButton } from './AssistantExtras';
import { TeamPanel } from './TeamPanel';
import type { ResolvedTheme } from '../hooks';
import { displayName, formatFullDate, formatListDate, formatSize, refKey, toRef } from '../util';
import { Avatar } from './Avatar';
import { MessageFrame } from './MessageFrame';
import { MoveMenu } from './MoveMenu';
import { SaveAsButtons, SaveAsMenu } from './SaveAsMenu';
import { buttonFill, labelOn } from '../accountTheme';
import { SnoozeMenu } from './SnoozeMenu';
import { formatSnoozeTime } from '../snooze';
import { linkify } from '../mailto';
import { downloadFile, downloadLabel, downloadPercent, isViewableImage, type DownloadState } from '../download';
import { ImageViewer } from './ImageViewer';
import { OriginalDialog } from './OriginalDialog';
import { ContextMenu } from './MailboxMenu';
import { copyText } from '../clipboard';

/**
 * Plain-text body: React escapes everything; only http(s) URLs, mailto: links and email addresses
 * become links. Email links open the composer here instead of another mail program.
 */
function TextBody({ text, onMailto }: { text: string; onMailto: (mailto: string) => void }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return (
    <div className="msg-text">
      {lines.map((line, i) => {
        const parts: ReactNode[] = linkify(line).map((p, j) =>
          typeof p === 'string' ? (
            p
          ) : p.mailto ? (
            <a
              key={j}
              href={p.href}
              onClick={(e) => {
                e.preventDefault();
                onMailto(p.href);
              }}
            >
              {p.text}
            </a>
          ) : (
            <a key={j} href={p.href} target="_blank" rel="noopener noreferrer nofollow">
              {p.text}
            </a>
          ),
        );
        return (
          <span key={i} className={/^\s*>/.test(line) ? 'quote' : undefined}>
            {parts}
            {'\n'}
          </span>
        );
      })}
    </div>
  );
}

export type ReplyKind = 'reply' | 'replyAll' | 'forward' | 'editDraft';

/**
 * The version of a message to quote in a reply/forward: without remote images, so downloaded
 * remote content (e.g. tracking pixels) isn't embedded in outgoing mail.
 */
export async function quotableDetail(qc: QueryClient, d: MessageDetail): Promise<MessageDetail> {
  if (!d.remoteContentLoaded) return d;
  return qc.fetchQuery({ queryKey: ['message', refKey(d), 'block'], queryFn: () => api.message(d, 'block'), staleTime: 5 * 60_000 });
}

/** The message a reply goes to, like Gmail: the newest one of the conversation. */
export function replyTarget(conversation: ConversationRow | undefined, openRef: MessageRef): MessageRef {
  const last = conversation?.thread.at(-1);
  return last ? toRef(last) : openRef;
}

interface Props {
  openRef: MessageRef | null;
  /** The list row of the open message: its whole conversation. Absent e.g. for a deep link. */
  conversation?: ConversationRow;
  account: AccountView | undefined;
  /** The user has more than one account, so which one received the message is worth showing. */
  multipleAccounts: boolean;
  folders: AccountFolders | undefined;
  isDrafts: boolean;
  theme: ResolvedTheme;
  markReadOnOpen: boolean;
  /** Show senders' pictures instead of only their initials. */
  contactPhotos: boolean;
  onAction: (refs: MessageRef[], action: MessageAction) => void;
  /** Opens the snooze menu whenever it changes (keyboard shortcut). */
  snoozeSignal: number;
  onReply: (kind: ReplyKind, detail: MessageDetail) => void;
  /** A mailto: link in a plain-text body was clicked. */
  onMailto: (mailto: string) => void;
  onBack: () => void;
  /** The message is gone (404) or its folder's UIDVALIDITY changed (stale). */
  onGone: (stale: boolean) => void;
  /** Buttons pinned to each message of a conversation (Settings → General). */
  messageButtons?: MessageButton[];
  /** Where and how big they are (DreyMail 12.9). */
  messageButtonStyle?: MessageButtonStyle;
  /** A conversation newest first (default, DreyMail 13.2) or oldest first. */
  threadOrder?: 'newest' | 'oldest';
  /** Opens the next (1) or previous (-1) message of the list (the action wheel, 26.12.21). */
  onStep?: (dir: 1 | -1) => void;
}

/** The action wheel's settings on this device, kept current when they change in Settings. */
function useWheelSettings() {
  const [w, setW] = useState(savedWheel);
  useEffect(() => onWheelChange(() => setW(savedWheel())), []);
  return w;
}

/** The toolbar's size, per device: compact icons, or larger buttons with their names. */
function useBigToolbar(): [boolean, (big: boolean) => void] {
  const read = () => {
    try {
      return localStorage.getItem('dm-toolbar-big') === '1';
    } catch {
      return false;
    }
  };
  const [big, setBig] = useState(read);
  return [
    big,
    (v: boolean) => {
      setBig(v);
      try {
        localStorage.setItem('dm-toolbar-big', v ? '1' : '0');
      } catch {
        /* this device only, best effort */
      }
    },
  ];
}

const retry = (n: number, err: Error) => !(err instanceof ApiError && err.status < 500) && n < 1;

export function Reader({ openRef, conversation, account, multipleAccounts, folders, isDrafts, theme, markReadOnOpen, contactPhotos, onAction, snoozeSignal, onReply, onMailto, onBack, onGone, messageButtons = DEFAULT_MESSAGE_BUTTONS, messageButtonStyle = DEFAULT_MESSAGE_BUTTON_STYLE, threadOrder = 'newest', onStep }: Props) {
  const [bigToolbar, setBigToolbar] = useBigToolbar();
  const wheel = useWheelSettings();
  // The wheel's Snooze opens the toolbar's snooze menu, like the b key.
  const [wheelSnooze, setWheelSnooze] = useState(0);
  const key = openRef ? refKey(openRef) : '';
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [original, setOriginal] = useState<MessageRef | null>(null);
  /** Messages the user expanded or collapsed by hand. */
  const [toggled, setToggled] = useState<Map<string, boolean>>(new Map());
  useEffect(() => {
    setLocalError(null);
    setToggled(new Map());
  }, [key]);

  // Summaries for those who may use the AI assistant and accepted its notice (26.12.24).
  const aiStatus = useQuery({ queryKey: ['ai', 'status'], queryFn: api.assistantStatus, staleTime: 300_000 });
  const aiOn = !!aiStatus.data?.allowed && !!aiStatus.data?.acceptedTerms;
  // The conversation, oldest first. The open message is in it; without a list row it's alone.
  const items: { ref: MessageRef; summary?: MessageSummary }[] = useMemo(() => {
    if (!openRef) return [];
    if (conversation?.thread.some((m) => refKey(m) === key)) return conversation.thread.map((m) => ({ ref: toRef(m), summary: m }));
    return [{ ref: openRef }];
  }, [openRef, conversation, key]);
  const primary = openRef ? replyTarget(items.length > 1 ? conversation : undefined, openRef) : null;
  const primaryKey = primary ? refKey(primary) : '';

  // Expanded by default: the newest message and the ones that were unread when the conversation
  // was opened (they stay expanded once read).
  const unreadAtOpen = useRef({ key: '', keys: new Set<string>() });
  if (unreadAtOpen.current.key !== key) unreadAtOpen.current = { key, keys: new Set() };
  for (const it of items) if (it.summary && !it.summary.seen) unreadAtOpen.current.keys.add(refKey(it.ref));
  const isExpanded = (k: string) => toggled.get(k) ?? (items.length === 1 || k === primaryKey || unreadAtOpen.current.keys.has(k));
  const toggle = (k: string) => setToggled((t) => new Map(t).set(k, !isExpanded(k)));

  const qc = useQueryClient();
  // The newest message: what the toolbar replies to (shared with its card's query).
  const q = useQuery({
    queryKey: ['message', primaryKey, 'auto'],
    queryFn: () => api.message(primary!, 'auto'),
    enabled: !!primary,
    staleTime: 5 * 60_000,
    retry,
  });
  const d = q.data;
  // Ctrl+P prints this message (26.12.46).
  useEffect(() => {
    setPrintable(d ?? null);
    return () => setPrintable(null);
  }, [d]);

  // With its pictures loaded, a reply quotes a copy without them (quotableDetail): fetched ahead once
  // the message is shown, so Reply doesn't wait for the server (26.12).
  useEffect(() => {
    if (!d?.remoteContentLoaded) return;
    const id = window.setTimeout(() => void qc.prefetchQuery({ queryKey: ['message', refKey(d), 'block'], queryFn: () => api.message(d, 'block'), staleTime: 5 * 60_000 }), 300);
    return () => window.clearTimeout(id);
  }, [d, qc]);

  // Mark the conversation read when opened (once per opening).
  const marked = useRef('');
  useEffect(() => {
    if (!openRef) marked.current = '';
    if (!markReadOnOpen || !openRef || marked.current === key) return;
    const unread = conversation && items.length > 1 ? !conversation.seen : d && refKey(d) === key ? !d.seen : undefined;
    if (unread === undefined) return;
    marked.current = key;
    if (unread) onAction([openRef], { type: 'seen', value: true });
  });

  if (!openRef) {
    return (
      <section className="pane reader">
        <div className="empty-reader">
          <div>
            <Mail size={44} />
            <div style={{ marginTop: 8 }}>Select a message to read</div>
            <div className="kbd" style={{ marginTop: 4 }}>
              j / k to move · r reply · e archive · b snooze · # delete
            </div>
          </div>
        </div>
      </section>
    );
  }

  const ref = openRef;
  const replyWith = (kind: ReplyKind, detail: MessageDetail) =>
    void quotableDetail(qc, detail).then(
      (quoted) => onReply(kind, quoted),
      (err: Error) => setLocalError(err.message),
    );
  // Add or remove a sender domain on the image allowlist, then refetch so the server re-decides.
  const changeAllowlist = async (change: () => Promise<DomainName[]>) => {
    setBusy(true);
    setLocalError(null);
    try {
      qc.setQueryData(['imageDomains'], await change());
      await qc.invalidateQueries({ queryKey: ['message'] });
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const threaded = items.length > 1;
  const seen = threaded ? conversation!.seen : (d?.seen ?? true);
  const flagged = threaded ? conversation!.flagged : (d?.flagged ?? false);
  const subject = threaded ? items[0]!.summary!.subject : d?.subject;
  const inJunk = folders?.folders.find((f) => f.path === ref.folder)?.specialUse === 'junk';

  // The action wheel's actions, as chosen in Settings → This device (26.12.21).
  const wheelAct: Record<WheelAction, Omit<WheelItem, 'action'> | null> = {
    reply: d ? { label: 'Reply', icon: <Reply size={20} />, run: () => replyWith('reply', d) } : null,
    replyAll: d ? { label: 'Reply all', icon: <ReplyAll size={20} />, run: () => replyWith('replyAll', d) } : null,
    forward: d ? { label: 'Forward', icon: <Forward size={20} />, run: () => replyWith('forward', d) } : null,
    archive: { label: 'Archive', icon: <Archive size={20} />, run: () => onAction([ref], { type: 'archive' }) },
    delete: { label: 'Delete', icon: <Trash2 size={20} />, run: () => onAction([ref], { type: 'delete' }) },
    flag: { label: flagged ? 'Unflag' : 'Flag', icon: <Flag size={20} fill={flagged ? 'currentColor' : 'none'} />, active: flagged, run: () => onAction([ref], { type: 'flagged', value: !flagged }) },
    seen: { label: seen ? 'Mark unread' : 'Mark read', icon: seen ? <Mail size={20} /> : <MailOpen size={20} />, run: () => onAction([ref], { type: 'seen', value: !seen }) },
    snooze: { label: 'Snooze', icon: <AlarmClock size={20} />, run: () => setWheelSnooze((n) => n + 1) },
    spam: inJunk
      ? { label: 'Not spam', icon: <ShieldCheck size={20} />, run: () => onAction([ref], { type: 'notJunk' }) }
      : { label: 'Spam', icon: <ShieldAlert size={20} />, run: () => onAction([ref], { type: 'junk' }) },
    next: onStep ? { label: WHEEL_NAMES.next, icon: <ArrowDown size={20} />, run: () => onStep(1) } : null,
    previous: onStep ? { label: WHEEL_NAMES.previous, icon: <ArrowUp size={20} />, run: () => onStep(-1) } : null,
    back: { label: WHEEL_NAMES.back, icon: <ArrowLeft size={20} />, run: onBack },
  };
  const wheelItems: WheelItem[] = wheel.on && !isDrafts ? wheel.actions.flatMap((a) => (wheelAct[a] ? [{ action: a, ...wheelAct[a]! }] : [])) : [];

  return (
    <section className="pane reader">
      <div className={`reader-toolbar ${bigToolbar ? 'big' : ''}`}>
        <button className="icon-btn phone-only toolbar-back" onClick={onBack} title="Back" aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        {isDrafts ? (
          <button className="btn" disabled={!d} onClick={() => d && replyWith('editDraft', d)}>
            <PenSquare size={15} /> Edit draft
          </button>
        ) : (
          <>
            <button className="icon-btn" title="Reply (r)" disabled={!d} onClick={() => d && replyWith('reply', d)}>
              <Reply size={17} />
              <span className="tb-label">Reply</span>
            </button>
            <button className="icon-btn" title="Reply all (a)" disabled={!d} onClick={() => d && replyWith('replyAll', d)}>
              <ReplyAll size={17} />
              <span className="tb-label">Reply all</span>
            </button>
            <button className="icon-btn" title="Forward (f)" disabled={!d} onClick={() => d && replyWith('forward', d)}>
              <Forward size={17} />
              <span className="tb-label">Forward</span>
            </button>
          </>
        )}
        <span className="spacer" />
        {inJunk ? (
          <button className="icon-btn" title="Not spam: move to the inbox" onClick={() => onAction([ref], { type: 'notJunk' })}>
            <ShieldCheck size={17} />
            <span className="tb-label">Not spam</span>
          </button>
        ) : (
          <button className="icon-btn" title="Spam: move to Junk" onClick={() => onAction([ref], { type: 'junk' })}>
            <ShieldAlert size={17} />
            <span className="tb-label">Spam</span>
          </button>
        )}
        <button className="icon-btn" title={seen ? 'Mark unread (u)' : 'Mark read'} onClick={() => onAction([ref], { type: 'seen', value: !seen })}>
          {seen ? <Mail size={17} /> : <MailOpen size={17} />}
          <span className="tb-label">{seen ? 'Unread' : 'Read'}</span>
        </button>
        <button className={`icon-btn ${flagged ? 'active' : ''}`} title="Flag (s)" onClick={() => onAction([ref], { type: 'flagged', value: !flagged })}>
          <Flag size={17} fill={flagged ? 'currentColor' : 'none'} />
          <span className="tb-label">{flagged ? 'Unflag' : 'Flag'}</span>
        </button>
        <FollowUpMenu
          iconSize={17}
          label="Follow up"
          current={d?.followUp ? d.followUp.due : undefined}
          onSet={(due) => void setFollowUp(qc, primary ?? ref, { due: due ? due.toISOString() : null })}
          onDone={() => void setFollowUp(qc, primary ?? ref, { done: true })}
        />
        <button className="icon-btn" title="Archive (e)" onClick={() => onAction([ref], { type: 'archive' })}>
          <Archive size={17} />
          <span className="tb-label">Archive</span>
        </button>
        <SnoozeMenu iconSize={17} label="Snooze" openSignal={snoozeSignal + wheelSnooze} onSnooze={(until) => onAction([ref], { type: 'snooze', until: until.toISOString() })} />
        <MoveMenu account={folders} label="Move" exclude={ref.folder} icon={<FolderInput size={17} />} onMove={(destination) => onAction([ref], { type: 'move', destination })} />
        <button className="icon-btn" title="Delete (#)" onClick={() => onAction([ref], { type: 'delete' })}>
          <Trash2 size={17} />
          <span className="tb-label">Delete</span>
        </button>
        <button className="icon-btn" title="Print" disabled={!d} onClick={() => d && printMessage(d)}>
          <Printer size={17} />
          <span className="tb-label">Print</span>
        </button>
        <SaveAsMenu detail={d} />
        <button className="icon-btn" title="Show original: the message source, its headers and SPF, DKIM and DMARC results" disabled={!primary} onClick={() => setOriginal(primary)}>
          <FileCode2 size={17} />
          <span className="tb-label">Original</span>
        </button>
        <button
          className="icon-btn tb-size"
          title={bigToolbar ? 'Smaller buttons' : 'Bigger buttons with names'}
          aria-pressed={bigToolbar}
          onClick={() => setBigToolbar(!bigToolbar)}
        >
          {bigToolbar ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
      {original && <OriginalDialog messageRef={original} onClose={() => setOriginal(null)} />}
      {wheelItems.length > 0 && <ActionWheel items={wheelItems} side={wheel.side} />}

      <div className="reader-body">
        {localError && <div className="banner error">{localError}</div>}
        {subject !== undefined && (
          <h2 className="msg-subject">
            {subject || '(no subject)'}
            {threaded && <span className="msg-count">{items.length}</span>}
          </h2>
        )}
        {aiOn && items.length > 0 && <SummaryButton key={key} refs={items.map((it) => it.ref)} />}
        {d?.messageId && <TeamPanel key={`team:${d.accountId}:${d.messageId}`} detail={d} />}
        {(threadOrder === 'newest' ? [...items].reverse() : items).map((it) => {
          const k = refKey(it.ref);
          return (
            <MessageCard
              key={k}
              msgRef={it.ref}
              summary={it.summary}
              expanded={isExpanded(k)}
              onToggle={threaded ? () => toggle(k) : undefined}
              account={account}
              multipleAccounts={multipleAccounts}
              theme={theme}
              contactPhotos={contactPhotos}
              busy={busy}
              onAllowDomain={(domain) => void changeAllowlist(() => api.addImageDomain(domain))}
              onAction={onAction}
              onMailto={onMailto}
              onGone={k === key ? onGone : undefined}
              buttons={isDrafts ? [] : messageButtons}
              buttonStyle={messageButtonStyle}
              onReply={replyWith}
            />
          );
        })}
      </div>
    </section>
  );
}

/**
 * An attachment to download. The server first fetches the whole message from the mail server, so
 * the chip shows that it's working, then the progress, then that the file was saved (or why not).
 */
export function AttachmentChip({
  url,
  attachment: a,
  initialState = { status: 'idle' },
  onOpen,
}: {
  url: string;
  attachment: AttachmentView;
  initialState?: DownloadState;
  /** A picture (DreyMail): a click opens it in the image viewer; the arrow downloads it. */
  onOpen?: () => void;
}) {
  const [state, setState] = useState<DownloadState>(initialState);
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(resetTimer.current), []);
  const active = state.status === 'preparing' || state.status === 'receiving';
  const label = downloadLabel(state);
  const pct = downloadPercent(state);
  const start = () => {
    if (active) return;
    clearTimeout(resetTimer.current);
    // Downloaded already (26.12.9): a tap opens it (the Android app's saved file, or a tab).
    if (state.status === 'done' && state.open) {
      if (!state.open()) {
        setState({ status: 'error', message: 'Nothing on this device opens this kind of file' });
        resetTimer.current = setTimeout(() => setState({ status: 'idle' }), 8000);
      }
      return;
    }
    void downloadFile(
      url,
      a.filename,
      (s) => {
        setState(s);
        // "Saved" and errors fade back to the normal chip after a while; a file that opens stays "Open".
        if ((s.status === 'done' && !s.open) || s.status === 'error') resetTimer.current = setTimeout(() => setState({ status: 'idle' }), s.status === 'done' ? 4000 : 8000);
      },
      { mimeType: a.mimeType },
    );
  };
  const title =
    state.status === 'error'
      ? `Couldn't download ${a.filename}: ${state.message}`
      : active
        ? `Downloading ${a.filename}…`
        : state.status === 'done' && state.open
          ? `Open ${a.filename}`
          : `${a.filename} (${a.mimeType})`;
  const stateIcon = active ? (
    <LoaderCircle size={14} className="spin" />
  ) : state.status === 'done' ? (
    <Check size={14} className="ok" />
  ) : state.status === 'error' ? (
    <CircleAlert size={14} className="err" />
  ) : (
    <Download size={14} className="muted" />
  );
  if (onOpen) {
    return (
      <span className={`attachment image-att ${active ? 'downloading' : ''} ${state.status === 'done' ? 'saved' : ''} ${state.status === 'error' ? 'failed' : ''}`} aria-busy={active}>
        {pct !== null && <span className="attachment-progress" style={{ width: `${pct}%` }} />}
        <button type="button" className="att-open" title={`Open ${a.filename}`} onClick={onOpen}>
          <ImageIcon size={14} />
          <span className="fname">{a.filename}</span>
          <span className="fsize" aria-live="polite">
            {label ?? formatSize(a.size)}
          </span>
        </button>
        <a
          className="att-dl"
          href={url}
          download={a.filename}
          title={state.status === 'error' ? title : `Download ${a.filename}`}
          onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            start();
          }}
        >
          {stateIcon}
        </a>
      </span>
    );
  }
  return (
    <a
      className={`attachment ${active ? 'downloading' : ''} ${state.status === 'done' ? 'saved' : ''} ${state.status === 'error' ? 'failed' : ''}`}
      href={url}
      download={a.filename}
      title={title}
      aria-busy={active}
      onClick={(e) => {
        // Modified clicks (new tab, save as…) keep the browser's own behaviour.
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        start();
      }}
    >
      {pct !== null && <span className="attachment-progress" style={{ width: `${pct}%` }} />}
      <Paperclip size={14} />
      <span className="fname">{a.filename}</span>
      <span className="fsize" aria-live="polite">
        {label ?? formatSize(a.size)}
      </span>
      {active ? (
        <LoaderCircle size={14} className="spin" />
      ) : state.status === 'done' ? (
        <Check size={14} className="ok" />
      ) : state.status === 'error' ? (
        <CircleAlert size={14} className="err" />
      ) : (
        <Download size={14} className="muted" />
      )}
    </a>
  );
}

/** One message of the open conversation: just a summary line when collapsed. */
/** The order pinned buttons appear in, whatever order they were picked in. */

function MessageCard({
  msgRef,
  summary,
  expanded,
  onToggle,
  account,
  multipleAccounts,
  theme,
  contactPhotos,
  busy,
  onAllowDomain,
  onAction,
  onMailto,
  onGone,
  buttons = [],
  buttonStyle = DEFAULT_MESSAGE_BUTTON_STYLE,
  onReply,
}: {
  msgRef: MessageRef;
  summary?: MessageSummary;
  expanded: boolean;
  /** Present in a conversation of several messages: collapse/expand this one. */
  onToggle?: () => void;
  account: AccountView | undefined;
  multipleAccounts: boolean;
  theme: ResolvedTheme;
  contactPhotos: boolean;
  busy: boolean;
  onAllowDomain: (domain: string) => void;
  onAction: (refs: MessageRef[], action: MessageAction) => void;
  onMailto: (mailto: string) => void;
  /** Only for the open message: it is gone or its folder changed. */
  onGone?: (stale: boolean) => void;
  /** Small buttons in this message's header, acting on this message. */
  buttons?: MessageButton[];
  buttonStyle?: MessageButtonStyle;
  onReply?: (kind: ReplyKind, detail: MessageDetail) => void;
}) {
  const [remote, setRemote] = useState(false);
  const [modeOverride, setModeOverride] = useState<'dark' | 'paper' | null>(null);
  // Right-click on the message's header: Show original.
  const [headMenu, setHeadMenu] = useState<{ x: number; y: number } | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [showText, setShowText] = useState(false);
  const [headOpen, setHeadOpen] = useState(false);
  /** The attached picture open in the image viewer (DreyMail). */
  const [viewing, setViewing] = useState<number | null>(null);
  const [tool, setTool] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const qcCard = useQueryClient();
  const q = useQuery({
    queryKey: ['message', refKey(msgRef), remote ? 'load' : 'auto'],
    queryFn: () => api.message(msgRef, remote ? 'load' : 'auto'),
    enabled: expanded,
    staleTime: 5 * 60_000,
    // Pictures still downloading on the server (DreyMail 13.3): ask again shortly, a few times.
    refetchInterval: (query) => (query.state.data?.imagesPending && query.state.dataUpdateCount < 6 ? 1200 : false),
    retry,
  });
  const d = q.data;
  // Still being fetched ahead (on the server's background connection): asked for as opened instead (26.12.40).
  useEffect(() => {
    if (expanded && !remote) openNow(qcCard, msgRef);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per message opened
  }, [expanded, remote, refKey(msgRef)]);

  useEffect(() => {
    if (onGone && q.error instanceof ApiError && (q.error.stale || q.error.status === 404)) onGone(q.error.stale);
  }, [q.error, onGone]);

  const mode = useMemo(() => {
    if (theme === 'light') return 'light' as const;
    if (modeOverride) return modeOverride;
    return d?.htmlStyle === 'designed' ? ('paper' as const) : ('dark' as const);
  }, [theme, modeOverride, d?.htmlStyle]);

  if (!expanded && summary) {
    const from = summary.from[0];
    return (
      <button className="msg-card msg-collapsed" onClick={onToggle} title="Show this message">
        <Avatar address={from} small photos={contactPhotos} />
        <span className="msg-collapsed-from">{displayName(from) || '(unknown sender)'}</span>
        <span className="msg-collapsed-snippet">{summary.snippet}</span>
        <span className="msg-date">{formatListDate(summary.date)}</span>
      </button>
    );
  }

  // How to show an HTML message: dark/paper (dark theme only) and HTML/plain text, kept on one line;
  // and buttons to save it as a file (26.12.46; in the Android app too, as one Save as button that
  // opens the list, since 26.12.47).
  const showSaveAs = !!d;
  const viewToggles = d && ((d.html && ((theme === 'dark' && !showText) || d.text)) || showSaveAs) && (
    <div className="view-toggles">
      {showSaveAs && <SaveAsButtons detail={d} />}
      {d.html && theme === 'dark' && !showText && (
        <div className="segmented" title="How to display this message in dark mode">
          <button className={mode === 'dark' ? 'on' : ''} onClick={() => setModeOverride('dark')}>
            Dark
          </button>
          <button className={mode === 'paper' ? 'on' : ''} onClick={() => setModeOverride('paper')}>
            Paper
          </button>
        </div>
      )}
      {d.html && d.text && (
        <div className="segmented" title="Show the HTML or plain-text version">
          <button className={showText ? '' : 'on'} onClick={() => setShowText(false)}>
            HTML
          </button>
          <button className={showText ? 'on' : ''} onClick={() => setShowText(true)}>
            Text
          </button>
        </div>
      )}
    </div>
  );

  // This message's own buttons (Settings → General), in the chosen order; each acts on this message only.
  const iconSize = buttonStyle.size === 'large' ? 20 : buttonStyle.size === 'medium' ? 17 : 15;
  const messageButton = (b: MessageButton, className: string, withLabel: boolean) => {
    if (!d) return null;
    const act: Record<MessageButton, { title: string; icon: ReactNode; run: () => void }> = {
      reply: { title: 'Reply', icon: <Reply size={iconSize} />, run: () => onReply?.('reply', d) },
      replyAll: { title: 'Reply all', icon: <ReplyAll size={iconSize} />, run: () => onReply?.('replyAll', d) },
      forward: { title: 'Forward', icon: <Forward size={iconSize} />, run: () => onReply?.('forward', d) },
      archive: { title: 'Archive', icon: <Archive size={iconSize} />, run: () => onAction([msgRef], { type: 'archive' }) },
      delete: { title: 'Delete', icon: <Trash2 size={iconSize} />, run: () => onAction([msgRef], { type: 'delete' }) },
      flag: { title: d.flagged ? 'Unflag' : 'Flag', icon: <Flag size={iconSize} fill={d.flagged ? 'currentColor' : 'none'} />, run: () => onAction([msgRef], { type: 'flagged', value: !d.flagged }) },
      seen: { title: d.seen ? 'Mark unread' : 'Mark read', icon: d.seen ? <Mail size={iconSize} /> : <MailOpen size={iconSize} />, run: () => onAction([msgRef], { type: 'seen', value: !d.seen }) },
    };
    const a = act[b];
    return (
      <button key={b} className={className} title={`${a.title} (this message)`} aria-label={a.title} onClick={a.run}>
        {a.icon}
        {withLabel && <span>{a.title}</span>}
      </button>
    );
  };

  return (
    <article className="msg-card">
      {headMenu && (
        <ContextMenu
          x={headMenu.x}
          y={headMenu.y}
          // The usual things first, then DreyMail's own (26.12.8).
          items={[
            ...(d?.from[0]?.address ? [{ label: "Copy sender's address", icon: <Copy size={15} />, onClick: () => void copyText(d.from[0]!.address) }] : []),
            ...(d?.subject ? [{ label: 'Copy subject', icon: <Copy size={15} />, onClick: () => void copyText(d.subject) }] : []),
            { label: 'Show original', icon: <FileCode2 size={15} />, onClick: () => setShowOriginal(true) },
          ]}
          onClose={() => setHeadMenu(null)}
        />
      )}
      {showOriginal && <OriginalDialog messageRef={msgRef} onClose={() => setShowOriginal(false)} />}
      {/* Until it arrives, whatever holds the request up: never a blank card (26.12). */}
      {!d && !q.error && (
        <div className="center">
          <div className="spinner" />
        </div>
      )}
      {/* Offline with the message kept on this device: the offline banner says so, not an error here (26.12.18). */}
      {q.error && !(d && unreachable(q.error)) && (
        <div className="banner error msg-error">
          <span>{(q.error as Error).message}</span>
          <button className="btn" disabled={q.isFetching} onClick={() => void q.refetch()}>
            {q.isFetching ? 'Trying…' : 'Try again'}
          </button>
        </div>
      )}
      {d && (
        <>
          {buttons.length > 0 && buttonStyle.place === 'bar' && (
            // A bar at the top of the message that stays in view while it scrolls (DreyMail 12.9).
            <div className={`msg-actionbar size-${buttonStyle.size}`} role="toolbar" aria-label="This message">
              {buttons.map((b) => messageButton(b, 'btn msg-action', buttonStyle.labels))}
            </div>
          )}
          {/* In a conversation, clicking the header folds the message away again. */}
          <div
            className={`msg-head ${headOpen ? 'open' : ''} ${onToggle ? 'foldable' : ''}`}
            onClick={onToggle}
            onContextMenu={(e) => {
              // Text selected (an address to copy): the usual menu, with Copy (26.12.8).
              if (window.getSelection()?.toString().trim()) return;
              e.preventDefault();
              setHeadMenu({ x: e.clientX, y: e.clientY });
            }}
          >
            <Avatar address={d.from[0]} photos={contactPhotos} />
            <div className="msg-meta">
              {/* On phones the addresses and recipients fold away; tapping the sender shows them. */}
              <div className="msg-from">
                <button
                  className="msg-from-toggle"
                  aria-expanded={headOpen}
                  title="Show details"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHeadOpen((o) => !o);
                  }}
                >
                  {displayName(d.from[0]) || '(unknown sender)'}
                </button>{' '}
                {d.from[0]?.name && <span className="addr">&lt;{d.from[0].address}&gt;</span>}
              </div>
              <div className={`msg-to ${multipleAccounts && account ? 'has-account' : ''}`} title={[...d.to, ...d.cc].map((a) => a.address).join(', ')}>
                to {d.to.map(displayName).join(', ') || '(undisclosed)'}
                {d.cc.length > 0 && <span className="cc"> · cc {d.cc.map(displayName).join(', ')}</span>}
                {multipleAccounts && account && (
                  <span
                    className="acct-tag filled"
                    title={account.name}
                    style={{ ['--acct-fill' as string]: buttonFill(account.color), ['--acct-label' as string]: labelOn(buttonFill(account.color)) } as React.CSSProperties}
                  >
                    <span className="acct-dot" style={{ background: account.color }} />
                    <span className="acct-name">{account.name}</span>
                  </span>
                )}
              </div>
            </div>
            <div className="msg-date">{formatFullDate(d.date)}</div>
            {buttons.length > 0 && buttonStyle.place === 'header' && (
              // Pinned in Settings → General; they act on this message only.
              <div className="msg-buttons" onClick={(e) => e.stopPropagation()}>
                {buttons.map((b) => messageButton(b, 'icon-btn small', false))}
              </div>
            )}
          </div>

          {(d.unsubscribe || d.from[0]?.address) && (
            <div className="msg-tools">
              {d.unsubscribe &&
                (d.unsubscribe.oneClick ? (
                  <button
                    className="btn ghost"
                    disabled={busy}
                    onClick={() =>
                      void api.unsubscribe(d.unsubscribe!.oneClick!).then(
                        () => setTool({ ok: true, text: `Unsubscribed from ${displayName(d.from[0])}.` }),
                        (e: Error) => setTool({ ok: false, text: e.message }),
                      )
                    }
                  >
                    <MailX size={14} /> Unsubscribe
                  </button>
                ) : d.unsubscribe.url ? (
                  <a className="btn ghost" href={d.unsubscribe.url} target="_blank" rel="noreferrer noopener">
                    <MailX size={14} /> Unsubscribe…
                  </a>
                ) : (
                  <button className="btn ghost" onClick={() => onMailto(d.unsubscribe!.mailto!)}>
                    <MailX size={14} /> Unsubscribe…
                  </button>
                ))}
              {d.from[0]?.address && (
                <button
                  className="btn ghost"
                  disabled={busy}
                  title="Move mail from this sender to Junk, now and in future"
                  onClick={() => {
                    const address = d.from[0]!.address;
                    if (!window.confirm(`Block ${address}? Their mail in this mailbox goes to Junk, now and in future. Unblock any time in Settings → General.`)) return;
                    void api.block(msgRef.accountId, address).then(
                      (r) => {
                        setTool({ ok: true, text: `Blocked ${address}. ${r.moved} message${r.moved === 1 ? '' : 's'} moved to Junk.` });
                        void qcCard.invalidateQueries({ queryKey: ['messages'] });
                        void qcCard.invalidateQueries({ queryKey: ['folders'] });
                        onGone?.(false);
                      },
                      (e: Error) => setTool({ ok: false, text: e.message }),
                    );
                  }}
                >
                  <Ban size={14} /> Block sender
                </button>
              )}
              {tool && <span className={tool.ok ? 'ok-text' : 'error-text'}>{tool.text}</span>}
            </div>
          )}

          {d.code && (
            <div className="notice code-notice">
              <KeyRound size={16} />
              <span className="grow">
                Code <strong className="code">{d.code}</strong>
              </span>
              <button
                className="btn"
                onClick={() =>
                  void navigator.clipboard.writeText(d.code!).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  })
                }
              >
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}

          {d.invite && <InviteCard invite={d.invite} detail={d} account={account} />}
          <GmailLabels detail={d} account={account} />
          {d.importance === 'high' && (
            <div className="notice importance-notice">
              <CircleAlert size={16} />
              <span className="grow">The sender marked this message as high importance.</span>
            </div>
          )}
          <ReadReceipt detail={d} />
          {d.smime && <SmimeBanner info={d.smime} from={d.from[0]?.address ?? ''} />}

          {d.followUp && (
            <div className="notice followup-notice">
              <FlagTriangleRight size={16} />
              <span className="grow">
                {d.followUp.due ? `Follow up by ${formatSnoozeTime(d.followUp.due)}.` : 'Flagged for follow-up.'}
                {d.followUp.due && Date.parse(d.followUp.due) < Date.now() && <strong className="overdue"> Overdue.</strong>}
              </span>
              <button className="btn" onClick={() => void setFollowUp(qcCard, msgRef, { done: true })}>
                <Check size={14} /> Mark complete
              </button>
            </div>
          )}
          {d.snoozedUntil && (
            <div className="notice">
              <AlarmClock size={16} />
              <span className="grow">
                Snoozed until {formatSnoozeTime(d.snoozedUntil)}. It will come back to the inbox then.
              </span>
              <button className="btn" onClick={() => onAction([msgRef], { type: 'unsnooze' })}>
                Unsnooze
              </button>
            </div>
          )}

          {d.html && d.remoteContentBlocked > 0 && !d.remoteContentLoaded ? (
            <div className="notice">
              <ImageOff size={16} />
              <span className="grow">
                {d.allowlistSkipped === 'dmarc-fail' && d.senderDomain
                  ? `Images not loaded automatically: this message failed the sender check (DMARC) for ${d.senderDomain.display}.`
                  : `Remote content blocked (${d.remoteContentBlocked}) to protect your privacy.`}
              </span>
              <button className="btn" onClick={() => setRemote(true)}>
                Load images
              </button>
              {d.senderDomain && !d.allowlistSkipped && (
                <button
                  className="btn ghost"
                  disabled={busy}
                  title="Always load remote images in mail from this domain and its subdomains"
                  onClick={() => onAllowDomain(d.senderDomain!.domain)}
                >
                  Always load from {d.senderDomain.display}
                </button>
              )}
              {viewToggles}
            </div>
          ) : (
            viewToggles
          )}

          {d.attachments.length > 0 && (
            <div className="attachments">
              {d.attachments.map((a) => {
                const pictures = d.attachments.filter((x) => isViewableImage(x.mimeType));
                const at = pictures.indexOf(a);
                return <AttachmentChip key={a.index} url={api.attachmentUrl(msgRef, a.index)} attachment={a} onOpen={at >= 0 ? () => setViewing(at) : undefined} />;
              })}
            </div>
          )}
          {viewing !== null && (
            <ImageViewer
              images={d.attachments.filter((x) => isViewableImage(x.mimeType)).map((x) => ({ url: api.attachmentUrl(msgRef, x.index), attachment: x }))}
              start={viewing}
              onClose={() => setViewing(null)}
            />
          )}

          {d.html && !showText ? (
            <div className={`msg-frame-wrap ${mode === 'paper' ? 'paper' : ''}`}>
              <MessageFrame html={d.html} css={d.css} mode={mode} themeKey={theme} />
            </div>
          ) : (
            <TextBody text={d.text ?? ''} onMailto={onMailto} />
          )}
        </>
      )}
    </article>
  );
}

/** Sets, changes or completes a message's follow-up flag, then refreshes the message and lists (DreyMail 10.1). */
async function setFollowUp(qc: ReturnType<typeof useQueryClient>, ref: MessageRef, change: { due?: string | null; done?: boolean }) {
  await fetchJson('PUT', '/api/followup', { ref, ...change });
  void qc.invalidateQueries({ queryKey: ['message'] });
  void qc.invalidateQueries({ queryKey: ['messages'] });
  void qc.invalidateQueries({ queryKey: ['followups'] });
}

/** What S/MIME says about the open message (DreyMail 10.6). */
function SmimeBanner({ info, from }: { info: NonNullable<MessageDetail['smime']>; from: string }) {
  const ok = info.signed && info.valid && info.trusted && info.matchesSender;
  const bad = info.undecryptable || (info.signed && info.valid === false);
  const parts: string[] = [];
  if (info.encrypted) parts.push(info.undecryptable ? 'Encrypted, and none of your certificates can open it.' : 'Encrypted.');
  if (info.signed) {
    if (info.valid === false) parts.push(`Signature not valid: ${info.problem ?? 'it doesn’t match the message'}.`);
    else if (ok) parts.push(`Signed by ${info.signer?.name || info.signer?.email || from}${info.signer?.issuer ? ` (certificate from ${info.signer.issuer})` : ''}.`);
    else parts.push(`Signed by ${info.signer?.email || 'someone'}, but ${(info.problem ?? 'it can’t be fully checked').replace(/^The /, 'the ')}.`);
  }
  return (
    <div className={`notice smime-notice ${bad ? 'bad' : ok || (info.encrypted && !info.signed) ? 'good' : 'warn'}`}>
      {bad ? <ShieldAlert size={16} /> : <ShieldCheck size={16} />}
      <span className="grow">{parts.join(' ')}</span>
    </div>
  );
}
