// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: spacing and layout fixes (account tag, phone Compose button).
// Modified by samschultzponsys, 2026-11-15: search filter builder, filter chips, save search.
// Modified by samschultzponsys, 2026-11-15: roles and permissions, profile pictures, grouped settings, empty mailbox screen.
// Modified by samschultzponsys, 2026-11-15: copy codes, unsubscribe, block sender, mailbox health.
// Modified by samschultzponsys, 2026-11-15: automatic inbox tabs.
// Modified by samschultzponsys, 2026-11-16: the list's width can be dragged (tablets and PCs).
// Modified by samschultzponsys, 2026-11-17: Not spam for selected messages in Junk; Spam elsewhere.
// Modified by samschultzponsys, 2026-11-18: high and low importance markers; follow-up due dates; Gmail labels.
// Modified by samschultzponsys, 2026-11-22: search the whole mailbox by default, or the folder, or all mail.
// Modified by samschultzponsys, 2026-11-23: rows show their mailbox wherever the list holds several; quick results while searching.
// Modified by samschultzponsys, 2026-11-25: a row's message fetched ahead while the mouse rests on it.
// Modified by samschultzponsys, 2026-11-30: right-click a row for Show original.
// Modified by samschultzponsys, 2026-12-03: right-click with text selected keeps the usual menu (Copy).
// Modified by samschultzponsys, 2026-12-04: a row's contents redraw only when that row changes.
// Modified by samschultzponsys, 2026-12-14: right-click a row to reply, forward, mark, flag, snooze, move, archive, delete or report spam (all picked rows too).

import { MailboxIcon } from './MailboxIcon';
import { PaneResizer } from './PaneResizer';
import { AlarmClock, ArrowDown, CircleAlert, Archive, Bookmark, Check, Copy, FileCode2, Inbox, Plus, Flag, FolderInput, Mail, MailCheck, MailOpen, Menu, Paperclip, PenSquare, RefreshCw, Search, ShieldAlert, ShieldCheck, SlidersHorizontal, Star, Trash2, X, Reply, ReplyAll, Forward } from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { findCode } from '../../../shared/codes';
import { CATEGORY_TABS, type MailCategory } from '../../../shared/categories';
import { filterChips, filterCount, hasFilters, scopeOf, withoutFilter, withoutScope, withScope, type SearchFilters, type SearchScope } from '../../../shared/search';
import { participants, type ConversationRow } from '../../../shared/threads';
import type { AccountFolders, AccountView, MessageAction, MessageRef, MessageSummary, SwipeAction } from '../../../shared/types';
import type { Direction } from '../swipe';
import { SwipeRow } from './SwipeRow';
import { displayName, formatListDate, refKey, toRef } from '../util';
import { ContextMenu, type MenuItem } from './MailboxMenu';
import { rowMenuEntries, type RowMenuId } from '../rowMenu';
import { copyText } from '../clipboard';
import { OriginalDialog } from './OriginalDialog';
import { MoveMenu } from './MoveMenu';
import { SnoozeMenu } from './SnoozeMenu';
import { formatSnoozeTime, snoozePresets } from '../snooze';
import { SearchPanel } from './SearchPanel';

interface Props {
  /** Tablets and PCs: dragging the right edge sets the list's width (null: back to the default). */
  onResize?: (width: number | null, done: boolean) => void;
  title: string;
  unified: boolean;
  /** Results from several mailboxes (All inboxes, searching every mailbox): each row shows its mailbox (DreyMail 12.2). */
  manyMailboxes?: boolean;
  isSentLike: boolean;
  accounts: Map<string, AccountView>;
  folders: AccountFolders[] | undefined;
  /** One row per conversation. */
  messages: ConversationRow[];
  loading: boolean;
  /** Showing DreyMail's quick results while the full search runs (DreyMail 12.8). */
  searchingMore?: boolean;
  fetchingMore: boolean;
  hasMore: boolean;
  errors: { accountId: string; folder?: string; error: string }[];
  listError: string | null;
  openKey: string | null;
  checked: Set<string>;
  query: string;
  onQuery: (q: string) => void;
  /** Filter builder choices (see shared/search.ts). */
  filters: SearchFilters;
  /** New filters, and the search box text when it changed with them. */
  onFilters: (f: SearchFilters, q?: string) => void;
  /** Save the current search under a name (sidebar smart folder). */
  onSaveSearch: (name: string) => Promise<boolean>;
  /** The open view is one account's folder. */
  inFolder: boolean;
  /** Folders pinned above the list (DreyMail 12.1). */
  topBar?: React.ReactNode;
  /** The open mailbox (null: the unified view), for searching the whole mailbox (DreyMail 12.1). */
  mailboxId?: string | null;
  /** Show the automatic Personal / Updates / Newsletters tabs (inbox views, setting on). */
  inboxTabs?: boolean;
  /** Set when the user has no mailboxes yet: the list shows how to add one instead. */
  noMailboxes?: { canAdd: boolean; onAdd: () => void };
  onOpen: (m: MessageSummary) => void;
  /** The mouse rests on a row: its messages are fetched ahead (DreyMail 14.0). */
  onWarm?: (m: ConversationRow) => void;
  onCheck: (m: MessageSummary, on: boolean) => void;
  onCheckAll: (on: boolean) => void;
  onLoadMore: () => void;
  onRefresh: () => void;
  onBulk: (action: MessageAction) => void;
  onNav: () => void;
  onCompose: () => void;
  lastOpenKey: string | null;
  /** Server-side "unread only" filter for this view. */
  unreadOnly: boolean;
  onUnreadOnly: (on: boolean) => void;
  swipeLeft: SwipeAction;
  swipeRight: SwipeAction;
  swipeRemoves: (m: MessageSummary, dir: Direction) => boolean;
  confirmSwipe: (m: MessageSummary, dir: Direction) => boolean;
  onSwipe: (m: MessageSummary, dir: Direction) => void;
  /** An action from a row's right-click menu, on that row or on all the picked ones (26.12.11). */
  onRowAction: (ms: MessageSummary[], action: MessageAction) => void;
  onRowReply: (m: ConversationRow, kind: 'reply' | 'replyAll' | 'forward') => void;
}

/** A one-time code in a row (subject or preview), copyable without opening the message. */
function CodeChip({ subject, snippet }: { subject: string; snippet: string }) {
  const code = findCode(subject, snippet);
  const [copied, setCopied] = useState(false);
  if (!code) return null;
  return (
    <button
      className="chip code-chip"
      title="Copy code"
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard.writeText(code).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />} {code}
    </button>
  );
}

/**
 * What a row shows (26.12): drawn again only when its message or its state changes, not every time
 * the app redraws (opening the composer, a dialog or a toast redrew every row of the list).
 */
const RowBody = memo(function RowBody({
  m,
  who,
  acc,
  marked,
  checked,
  onCheck,
}: {
  m: ConversationRow;
  who: string;
  acc: AccountView | undefined;
  marked: boolean;
  checked: boolean;
  onCheck: (m: MessageSummary, on: boolean) => void;
}) {
  return (
    <>
    {marked && acc && <span className="acct-bar" style={{ background: acc.color }} title={acc.name} />}
    <div className="row-check" onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={checked} onChange={(e) => onCheck(m, e.target.checked)} aria-label="Select" />
    </div>
    <div className="row-main">
      <div className="row-top">
        <span className="row-from">
          {m.draft && <span style={{ color: 'var(--danger)', fontWeight: 600 }}>Draft </span>}
          {who}
          {m.thread.length > 1 && <span className="row-count">{m.thread.length}</span>}
        </span>
        {m.importance === 'high' && (
          <span className="ind importance-high" title="High importance">
            <CircleAlert size={13} />
          </span>
        )}
        {m.importance === 'low' && (
          <span className="ind" title="Low importance">
            <ArrowDown size={13} />
          </span>
        )}
        {m.answered && <Reply size={13} className="ind" />}
        {m.hasAttachments && <Paperclip size={13} className="ind" />}
        {m.flagged && <Star size={13} className="flag" fill="currentColor" />}
        {m.labels?.map((l) => (
          <span key={l} className="row-label" title={`Label: ${l === 'INBOX' ? 'Inbox' : l}`}>
            {l === 'INBOX' ? 'Inbox' : l.split('/').pop()}
          </span>
        ))}
        {m.followUp?.due && (
          <span className={`row-due ${Date.parse(m.followUp.due) < Date.now() ? 'overdue' : ''}`} title={`Follow up by ${new Date(m.followUp.due).toLocaleString()}`}>
            Due {formatSnoozeTime(m.followUp.due)}
          </span>
        )}
        {m.snoozedUntil ? (
          <span className="row-date snoozed" title={`Snoozed until ${new Date(m.snoozedUntil).toLocaleString()}`}>
            <AlarmClock size={12} /> {formatSnoozeTime(m.snoozedUntil)}
          </span>
        ) : (
          <span className="row-date">{formatListDate(m.date)}</span>
        )}
      </div>
      <div className="row-subject">
        {marked && acc && (
          <span className="row-mailbox" title={`In ${acc.name}`}>
            <MailboxIcon icon={acc.icon} image={acc.iconImage} color={acc.color} size={12} />
            {acc.name}
          </span>
        )}
        <span>{m.subject || '(no subject)'}</span>
      </div>
      {m.snippet && <div className="row-snippet">{m.snippet}</div>}
      <CodeChip subject={m.subject} snippet={m.snippet} />
    </div>
    </>
  );
});

export function MessageList(p: Props) {
  const [q, setQ] = useState(p.query);
  // The same function every time, so rows' contents aren't redrawn for a new one (RowBody).
  const onCheckLatest = useRef(p.onCheck);
  onCheckLatest.current = p.onCheck;
  const onCheck = useCallback((m: MessageSummary, on: boolean) => onCheckLatest.current(m, on), []);
  // Right-click on a row (26.12.11): its actions; Snooze… and Move to… open their choices in its place.
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; ref: MessageRef; m: ConversationRow; picked: ConversationRow[]; stage: 'main' | 'snooze' | 'move' } | null>(null);
  const [original, setOriginal] = useState<MessageRef | null>(null);
  const [panel, setPanel] = useState(false);
  const [saveName, setSaveName] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasMore, fetchingMore, onLoadMore } = p;

  useEffect(() => setQ(p.query), [p.query]);
  // Where the search box looks (DreyMail 12.1): the whole mailbox unless chosen otherwise.
  const mailboxId = p.mailboxId ?? null;
  const defaultScope: SearchScope = mailboxId ? 'mailbox' : 'all';
  const [scope, setScope] = useState<SearchScope>(() => (p.query || p.filters.where ? scopeOf(p.filters, mailboxId) : defaultScope));
  useEffect(() => {
    setScope(p.query || p.filters.where ? scopeOf(p.filters, mailboxId) : defaultScope);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mailboxId, p.query, p.filters.where, p.filters.accounts?.join(',')]);
  const runSearch = (text: string, sc: SearchScope) => {
    if (!text) {
      if (p.filters.where) p.onFilters(withoutScope(p.filters), '');
      else p.onQuery('');
      return;
    }
    p.onFilters(withScope(p.filters, sc, mailboxId), text);
  };
  const scopes: [SearchScope, string][] = mailboxId
    ? [
        ['mailbox', 'This mailbox'],
        ['folder', 'This folder'],
        ['all', 'All mailboxes'],
      ]
    : [
        ['all', 'All mail'],
        ['inboxes', 'Inboxes only'],
      ];
  // The choice shows while typing or searching, so the list stays plain otherwise.
  const [typing, setTyping] = useState(false);
  const showScopes = typing || !!q || !!p.query;
  const accountList = [...p.accounts.values()];
  const chips = filterChips(p.filters, (id) => p.accounts.get(id)?.name ?? 'Account');
  const searching = !!p.query || hasFilters(p.filters);
  const nFilters = filterCount(p.filters) + (p.filters.where ? 1 : 0);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && hasMore && !fetchingMore) onLoadMore();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, fetchingMore, onLoadMore]);

  // Automatic inbox tabs: a filter over the loaded conversations; back to All when the view changes.
  const [tab, setTab] = useState<MailCategory | 'all'>('all');
  useEffect(() => setTab('all'), [p.title]);
  const tabsOn = !!p.inboxTabs && !p.noMailboxes;
  const shown = tabsOn && tab !== 'all' ? p.messages.filter((m) => (m.category ?? 'personal') === tab) : p.messages;

  type RowMenuState = NonNullable<typeof rowMenu>;
  const folderUse = (m: MessageSummary) => p.folders?.find((a) => a.accountId === m.accountId)?.folders.find((f) => f.path === m.folder)?.specialUse ?? null;
  /** The right-click menu's items (26.12.11; see rowMenu.ts), or the snooze times or folders after Snooze… or Move to…. */
  const rowMenuItems = (r: RowMenuState): MenuItem[] => {
    const ms = r.picked;
    const run = (action: MessageAction) => p.onRowAction(ms, action);
    if (r.stage === 'snooze') {
      return snoozePresets(new Date()).map((s) => ({ label: `${s.label} · ${formatSnoozeTime(s.until)}`, onClick: () => run({ type: 'snooze', until: s.until.toISOString() }) }));
    }
    if (r.stage === 'move') {
      const account = p.folders?.find((a) => a.accountId === r.m.accountId);
      const here = new Set(ms.map((m) => m.folder));
      return (account?.folders ?? [])
        .filter((f) => f.selectable && !(here.size === 1 && here.has(f.path)))
        .map((f) => ({ label: f.specialUse === 'inbox' ? 'Inbox' : f.path, onClick: () => run({ type: 'move', destination: f.path }) }));
    }
    const uses = new Set(ms.map(folderUse));
    const m = r.m;
    const sentLike = folderUse(m) === 'sent' || folderUse(m) === 'drafts';
    const address = sentLike ? m.to[0]?.address : m.from[0]?.address;
    const entries = rowMenuEntries({
      count: ms.length,
      someUnread: ms.some((x) => !x.seen),
      someRead: ms.some((x) => x.seen),
      someFlagged: ms.some((x) => x.flagged),
      someUnflagged: ms.some((x) => !x.flagged),
      folderUse: uses.size === 1 ? [...uses][0]! : null,
      oneAccount: new Set(ms.map((x) => x.accountId)).size === 1,
      hasSender: !!address,
      hasSubject: !!m.subject,
    });
    const icon: Record<RowMenuId, React.ReactNode> = {
      open: <MailOpen size={15} />,
      reply: <Reply size={15} />,
      replyAll: <ReplyAll size={15} />,
      forward: <Forward size={15} />,
      read: <MailCheck size={15} />,
      unread: <Mail size={15} />,
      flag: <Flag size={15} />,
      unflag: <Flag size={15} />,
      snooze: <AlarmClock size={15} />,
      unsnooze: <Inbox size={15} />,
      move: <FolderInput size={15} />,
      archive: <Archive size={15} />,
      delete: <Trash2 size={15} />,
      deleteForever: <Trash2 size={15} />,
      junk: <ShieldAlert size={15} />,
      notJunk: <ShieldCheck size={15} />,
      findFrom: <Search size={15} />,
      copyAddress: <Copy size={15} />,
      copySubject: <Copy size={15} />,
      original: <FileCode2 size={15} />,
    };
    const act: Record<RowMenuId, () => void> = {
      open: () => p.onOpen(m),
      reply: () => p.onRowReply(m, 'reply'),
      replyAll: () => p.onRowReply(m, 'replyAll'),
      forward: () => p.onRowReply(m, 'forward'),
      read: () => run({ type: 'seen', value: true }),
      unread: () => run({ type: 'seen', value: false }),
      flag: () => run({ type: 'flagged', value: true }),
      unflag: () => run({ type: 'flagged', value: false }),
      // The menu closes first (ContextMenu), then reopens on its choices.
      snooze: () => setRowMenu({ ...r, stage: 'snooze' }),
      unsnooze: () => run({ type: 'unsnooze' }),
      move: () => setRowMenu({ ...r, stage: 'move' }),
      archive: () => run({ type: 'archive' }),
      delete: () => run({ type: 'delete' }),
      deleteForever: () => {
        if (window.confirm(ms.length > 1 ? `Delete these ${ms.length} messages permanently?` : 'Delete this message permanently?')) run({ type: 'delete' });
      },
      junk: () => run({ type: 'junk' }),
      notJunk: () => run({ type: 'notJunk' }),
      findFrom: () => {
        setQ('');
        p.onFilters({ where: 'all', from: m.from[0]!.address }, '');
      },
      copyAddress: () => void copyText(address!),
      copySubject: () => void copyText(m.subject),
      original: () => setOriginal(r.ref),
    };
    return entries.map((e) => ({ label: e.label, icon: icon[e.id], separator: e.separator, onClick: act[e.id] }));
  };
  const unreadIn = (k: MailCategory) => p.messages.filter((m) => (m.category ?? 'personal') === k && !m.seen).length;
  const checkedMsgs = shown.filter((m) => p.checked.has(refKey(m)));
  const inJunk = (m: MessageSummary) => p.folders?.find((a) => a.accountId === m.accountId)?.folders.find((f) => f.path === m.folder)?.specialUse === 'junk';
  const sameAccount = checkedMsgs.length > 0 && checkedMsgs.every((m) => m.accountId === checkedMsgs[0]!.accountId);
  const anyUnread = checkedMsgs.some((m) => !m.seen);
  const anyUnflagged = checkedMsgs.some((m) => !m.flagged);
  // Which mailbox each row is from, wherever the list holds several (DreyMail 12.2).
  const marked = !!p.manyMailboxes || p.unified || new Set(p.messages.map((m) => m.accountId)).size > 1;

  return (
    <section className="pane list">
      {p.onResize && <PaneResizer label="Resize the message list" min={260} max={(room) => room - 320} onResize={p.onResize} />}
      <div className="list-header">
        <div className="list-title">
          <button className="icon-btn mobile-only" onClick={p.onNav} title="Folders">
            <Menu size={18} />
          </button>
          <h1>{p.title}</h1>
          <button className="icon-btn" onClick={p.onRefresh} title="Refresh">
            <RefreshCw size={16} />
          </button>
        </div>
        {!p.noMailboxes && (
          <>
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(q.trim(), scope);
          }}
        >
          <Search size={15} />
          <input
            className="input"
            placeholder={scope === 'mailbox' ? 'Search this mailbox' : scope === 'folder' ? 'Search this folder' : scope === 'inboxes' ? 'Search all inboxes' : 'Search all mail'}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              if (!e.target.value) runSearch('', scope);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQ('');
                runSearch('', scope);
              }
            }}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
          />
          <button
            type="button"
            className={`icon-btn filter-btn ${panel || nFilters ? 'on' : ''}`}
            title="Filters"
            aria-label="Filters"
            aria-expanded={panel}
            onClick={() => setPanel((v) => !v)}
          >
            <SlidersHorizontal size={15} />
            {nFilters > 0 && <span className="filter-count">{nFilters}</span>}
          </button>
        </form>
        {showScopes && !panel && (
          <div className="search-scopes" role="radiogroup" aria-label="Search in">
            <span className="muted">Search in</span>
            {scopes.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={scope === k}
                className={`chip scope-chip ${scope === k ? 'on' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setScope(k);
                  if (q.trim()) runSearch(q.trim(), k);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {panel && (
          <SearchPanel
            filters={p.filters}
            inFolder={p.inFolder}
            accounts={accountList}
            onApply={(f) => {
              p.onFilters(f, q.trim());
              setPanel(false);
            }}
            onClose={() => setPanel(false)}
          />
        )}
        {(chips.length > 0 || searching) && !panel && (
          <div className="filter-chips">
            {chips.map((c) => (
              <button key={c.key} className="chip filter-chip" title="Remove this filter" onClick={() => p.onFilters(withoutFilter(p.filters, c.key))}>
                {c.label} <X size={12} />
              </button>
            ))}
            {saveName === null ? (
              <button className="chip save-search" onClick={() => setSaveName(p.query || chips[0]?.label || 'Search')} title="Keep this search in the sidebar">
                <Bookmark size={12} /> Save search
              </button>
            ) : (
              <form
                className="save-search-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (saveName.trim()) void p.onSaveSearch(saveName.trim()).then((ok) => ok && setSaveName(null));
                }}
              >
                <input className="input" autoFocus value={saveName} maxLength={80} onChange={(e) => setSaveName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setSaveName(null)} aria-label="Name for this search" />
                <button className="btn primary" type="submit">
                  Save
                </button>
                <button className="btn" type="button" onClick={() => setSaveName(null)}>
                  Cancel
                </button>
              </form>
            )}
          </div>
        )}
        <label className="check unread-toggle">
          <input type="checkbox" checked={p.unreadOnly} onChange={(e) => p.onUnreadOnly(e.target.checked)} />
          Unread only
        </label>
          </>
        )}
      </div>

      {!p.noMailboxes && p.topBar}
      {tabsOn && (
        <div className="inbox-tabs" role="tablist" aria-label="Inbox tabs">
          {([{ key: 'all' as const, label: 'All' }, ...CATEGORY_TABS]).map((t) => {
            const n = t.key === 'all' ? 0 : unreadIn(t.key);
            return (
              <button key={t.key} role="tab" aria-selected={tab === t.key} className={`inbox-tab ${tab === t.key ? 'on' : ''}`} onClick={() => setTab(t.key)}>
                {t.label}
                {n > 0 && <span className="count">{n}</span>}
              </button>
            );
          })}
        </div>
      )}
      {checkedMsgs.length > 0 && (
        <div className="bulk-bar">
          <input
            type="checkbox"
            checked={checkedMsgs.length === shown.length}
            onChange={(e) => p.onCheckAll(e.target.checked)}
            title="Select all"
            style={{ accentColor: 'var(--accent)' }}
          />
          <span className="count">{checkedMsgs.length} selected</span>
          <button className="icon-btn" title={anyUnread ? 'Mark read' : 'Mark unread'} onClick={() => p.onBulk({ type: 'seen', value: anyUnread })}>
            {anyUnread ? <MailOpen size={16} /> : <Mail size={16} />}
          </button>
          <button className="icon-btn" title={anyUnflagged ? 'Flag' : 'Unflag'} onClick={() => p.onBulk({ type: 'flagged', value: anyUnflagged })}>
            <Flag size={16} />
          </button>
          {checkedMsgs.length > 0 && checkedMsgs.every((m) => inJunk(m)) && (
            <button className="icon-btn" title="Not spam: move to the inbox" onClick={() => p.onBulk({ type: 'notJunk' })}>
              <ShieldCheck size={16} />
            </button>
          )}
          {checkedMsgs.length > 0 && !checkedMsgs.some((m) => inJunk(m)) && (
            <button className="icon-btn" title="Spam: move to Junk" onClick={() => p.onBulk({ type: 'junk' })}>
              <ShieldAlert size={16} />
            </button>
          )}
          <button className="icon-btn" title="Archive" onClick={() => p.onBulk({ type: 'archive' })}>
            <Archive size={16} />
          </button>
          <SnoozeMenu iconSize={16} onSnooze={(until) => p.onBulk({ type: 'snooze', until: until.toISOString() })} />
          <MoveMenu
            disabled={!sameAccount}
            account={sameAccount ? p.folders?.find((f) => f.accountId === checkedMsgs[0]!.accountId) : undefined}
            exclude={checkedMsgs[0]?.folder}
            onMove={(destination) => p.onBulk({ type: 'move', destination })}
            icon={<FolderInput size={16} />}
          />
          <button className="icon-btn" title="Delete" onClick={() => p.onBulk({ type: 'delete' })}>
            <Trash2 size={16} />
          </button>
          <button className="icon-btn" title="Clear selection" onClick={() => p.onCheckAll(false)}>
            <X size={16} />
          </button>
        </div>
      )}

      <div className="rows">
        {p.listError && <div className="banner error">{p.listError}</div>}
        {p.searchingMore && (
          <div className="banner searching-more">
            <div className="spinner small" /> Found on this server so far; still searching all your mail…
          </div>
        )}
        {groupErrors(p.errors).map((e) => (
          <div className="banner error" key={e.accountId}>
            {p.accounts.get(e.accountId)?.name ?? 'Account'}: {e.text}{' '}
            <button className="link-btn" onClick={p.onRefresh}>
              Try again
            </button>
          </div>
        ))}
        {p.loading && (
          <div className="center" style={{ height: 120 }}>
            <div className="spinner" />
          </div>
        )}
        {p.noMailboxes && (
          <div className="empty-mailboxes">
            <Inbox size={36} />
            <h2>Add a mailbox to get started</h2>
            {p.noMailboxes.canAdd ? (
              <>
                <p className="muted">Connect Gmail, Outlook, Purelymail or any other email account. Your mail stays on its server.</p>
                <button className="btn primary" onClick={p.noMailboxes.onAdd}>
                  <Plus size={15} /> Add mailbox
                </button>
              </>
            ) : (
              <p className="muted">Your role doesn't allow adding mailboxes. Ask an administrator to add one for you.</p>
            )}
          </div>
        )}
        {!p.noMailboxes && !p.loading && shown.length === 0 && !p.listError && (
          <div className="center muted" style={{ height: 160 }}>
            {p.unreadOnly ? (
              <div>
                <MailCheck size={28} style={{ opacity: 0.5 }} />
                <div style={{ marginTop: 6 }}>
                  {searching ? 'No unread messages match your search.' : "You're all caught up. No unread messages here."}
                </div>
              </div>
            ) : searching ? (
              'No messages match your search.'
            ) : (
              'No messages here.'
            )}
          </div>
        )}
        {shown.map((m) => {
          const key = refKey(m);
          const acc = p.accounts.get(m.accountId);
          const me = acc?.email.toLowerCase();
          const who = p.isSentLike
            ? `To: ${m.to.map(displayName).join(', ') || '(no recipients)'}`
            : participants(m.thread, (a) => a.toLowerCase() === me) || displayName(m.from[0]) || '(unknown sender)';
          // The open message may be any message of the conversation, not just the one on the row.
          const has = (k: string | null) => k !== null && (k === key || m.thread.some((x) => refKey(x) === k));
          const isOpen = has(p.openKey);
          return (
            <SwipeRow
              key={key}
              left={p.swipeLeft}
              right={p.swipeRight}
              seen={m.seen}
              flagged={m.flagged}
              removes={(d) => p.swipeRemoves(m, d)}
              confirm={(d) => p.confirmSwipe(m, d)}
              onSwipe={(d) => p.onSwipe(m, d)}
              onHover={p.onWarm ? () => p.onWarm!(m) : undefined}
              onContextMenu={(e) => {
                // Text selected: the usual menu, with Copy (26.12.8).
                if (window.getSelection()?.toString().trim()) return;
                e.preventDefault();
                // On one of several picked rows: the menu acts on all of them.
                const picked = p.checked.has(key) && p.checked.size > 1 ? shown.filter((r) => p.checked.has(refKey(r))) : [m];
                setRowMenu({ x: e.clientX, y: e.clientY, ref: toRef(m), m, picked, stage: 'main' });
              }}
              style={marked && acc ? ({ ['--acct-color' as string]: acc.color } as React.CSSProperties) : undefined}
              className={`row ${marked && acc ? 'mailbox-marked' : ''} ${m.seen ? '' : 'unread'} ${isOpen ? 'selected' : ''} ${has(p.lastOpenKey) && !isOpen ? 'recent' : ''} ${p.checked.has(key) ? 'checked' : ''} ${p.unreadOnly && m.seen ? 'read-in-filter' : ''}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey) p.onCheck(m, !p.checked.has(key));
                else p.onOpen(m);
              }}
            >
              <RowBody m={m} who={who} acc={acc} marked={marked} checked={p.checked.has(key)} onCheck={onCheck} />
            </SwipeRow>
          );
        })}
        <div ref={sentinel} className="list-footer">
          {p.fetchingMore && <div className="spinner" />}
          {!p.fetchingMore && p.hasMore && (
            <button className="btn ghost" onClick={p.onLoadMore}>
              Load more
            </button>
          )}
        </div>
      </div>
      {/* Phones: Compose sits on the list itself, not only in the folder drawer. */}
      {!p.noMailboxes && <button className="fab mobile-only" onClick={p.onCompose} title="Compose" aria-label="Compose">
        <PenSquare size={22} />
      </button>}
      {rowMenu && (
        <ContextMenu
          key={rowMenu.stage}
          x={rowMenu.x}
          y={rowMenu.y}
          title={rowMenu.picked.length > 1 ? `${rowMenu.picked.length} selected` : rowMenu.stage === 'snooze' ? 'Snooze until' : rowMenu.stage === 'move' ? 'Move to' : undefined}
          items={rowMenuItems(rowMenu)}
          onClose={() => setRowMenu(null)}
        />
      )}
      {original && <OriginalDialog messageRef={original} onClose={() => setOriginal(null)} />}
    </section>
  );
}

/**
 * One line per mailbox (DreyMail 12.6): a search of many folders can miss several; they're named
 * (a few) and counted instead of one banner each.
 */
export function groupErrors(errors: { accountId: string; folder?: string; error: string }[]): { accountId: string; text: string }[] {
  const by = new Map<string, { folder?: string; error: string }[]>();
  for (const e of errors) by.set(e.accountId, [...(by.get(e.accountId) ?? []), e]);
  return [...by].map(([accountId, list]) => {
    if (list.length === 1) return { accountId, text: list[0]!.error };
    const names = list.map((e) => (e.folder ?? '').split(/[/.]/).pop()).filter(Boolean);
    const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');
    return { accountId, text: `${list.length} folders couldn't be searched${shown ? ` (${shown})` : ''}. ${list[0]!.error.replace(/^Cannot open folder "[^"]*": /, '')}` };
  });
}

