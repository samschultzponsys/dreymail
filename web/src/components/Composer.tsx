// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: puts the signature in and swaps it when the From account changes.
// Modified by samschultzponsys, 2026-11-13: takes on the From account's colour.
// Modified by samschultzponsys, 2026-11-15: send later and undo send.
// Modified by samschultzponsys, 2026-11-17: Schedule button with more quick times; longer send delays.
// Modified by samschultzponsys, 2026-11-17: single line spacing (lines as <div>s, not <p>s).
// Modified by samschultzponsys, 2026-11-17: address bubbles; suggestions per mailbox; Cc/Bcc lines pinned per mailbox, group or all.
// Modified by samschultzponsys, 2026-11-18: importance (high / low) and asking for a read receipt; S/MIME sign and encrypt.
// Modified by samschultzponsys, 2026-12-01: phones: the fields fold away while typing the message, and it stays above the keyboard.
// Modified by samschultzponsys, 2026-12-02: phones: the bottom buttons wrap so Attach stays in view; Attach in the title bar while typing.
// Modified by samschultzponsys, 2026-12-02: the attachments' total size, a warning over 20 MB, and no upload over the server's limit.
// Modified by samschultzponsys, 2026-12-02: attachments under the message (also while typing): picture thumbnails, file chips, upload progress.
// Modified by samschultzponsys, 2026-12-04: opens faster: keyboard room set on the composer only when it changes; editor set up once per page.
// Modified by samschultzponsys, 2026-12-14: the message replied to or forwarded stays out of the editor, behind "•••", until asked for.
// Modified by samschultzponsys, 2026-12-14: sending while the server can't be reached keeps the message on this device until it's back.
// Modified by samschultzponsys, 2026-12-15: reply templates (filled in by the AI on request); replies from the address the mail was sent to; remind if no reply; mail merge.
// Modified by samschultzponsys, 2026-12-22: saved as a draft every 30 seconds; files pasted or dropped in are attached; minimizes to a bar.
// Modified by samschultzponsys, 2026-12-24: on a touch screen with little room above the keyboard (a tablet or an open foldable), the phone layout: full height, fields folded while typing.
// Modified by samschultzponsys, 2026-12-30: a held Ctrl+Enter sends the message once.

import {
  ArrowDown,
  FileSignature,
  Lock,
  CircleAlert,
  MailCheck,
  Bold,
  Italic,
  Link,
  List,
  ListOrdered,
  Maximize2,
  Minus,
  Minimize2,
  MoreHorizontal,
  Paperclip,
  Quote,
  RemoveFormatting,
  Send,
  ChevronDown,
  ChevronUp,
  Clock,
  Strikethrough,
  Trash2,
  Underline,
  Users,
  X,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchJson } from '../api';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { resolveAddressLine, setAddressLine, type AddressLine } from '../../../shared/addressLines';
import type { AccountView, AttachmentView, ComposePayload, MessageRef } from '../../../shared/types';
import { accountPalette } from '../accountTheme';
import { attachmentSizeCheck } from '../attachmentSize';
import { ComposerAttachments } from './ComposerAttachments';
import { AddressField } from './AddressField';
import { api } from '../api';
import { useSignatures } from '../hooks';
import { applySignature, signatureFor } from '../signature';
import { toLocalInput } from '../snooze';
import { formatDelay, formatSize } from '../util';
import { unreachable } from '../offline';
import { dequeue, enqueue } from '../outbox';
import { classifyTransfer, desktopClipboardFiles, fileFromUrl, onlyImageUrls, transferFiles, transferInfo } from '../composerFiles';
import { bubbleLabel, splitAddresses } from '../addresses';
import { TemplatePicker } from './AssistantExtras';
import { MailMergePanel } from './MailMerge';

export interface ComposerInit {
  accountId: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  html: string;
  inReplyTo: string | null;
  references: string[];
  forwardFrom: MessageRef | null;
  forwardAttachments: AttachmentView[];
  replaceDraft: MessageRef | null;
  answering: MessageRef | null;
  /** Attachments picked before (reopening after "undo send") (DreyMail). */
  files?: File[];
  /** High or low importance (DreyMail). */
  importance?: 'high' | 'low' | null;
  /** Ask for a read receipt (DreyMail). */
  readReceipt?: boolean;
  /**
   * The message replied to or forwarded (26.12.11), sent after what's written. It stays out of the
   * editor, folded behind "•••" like Gmail: a long HTML mail in the editor made Reply slow to open
   * and typing slow (the spell checker read all of it). "•••" puts it into the editor to change.
   */
  quote?: string;
  /** The addresses the message answered was sent to (26.12.24): the From address defaults to the one of them that is this mailbox's. */
  sentTo?: string[];
  /** Send from another address of the mailbox (26.12.24), e.g. orders@ on the info@ mailbox. */
  fromAddress?: string;
  /** Remind me if no reply in this many days (26.12.24). */
  remindNoReply?: number;
}

/** How often a message being written is saved as a draft on its own (26.12.44), for recovery. */
export const AUTOSAVE_MS = 30_000;

/** defaultParagraphSeparator is set once per page (26.12). */
let paragraphsSet = false;

function Tool({ title, cmd, arg, children, onRun }: { title: string; cmd?: string; arg?: string; children: ReactNode; onRun?: () => void }) {
  return (
    <button
      type="button"
      className="icon-btn"
      title={title}
      onMouseDown={(e) => {
        e.preventDefault(); // keep the editor selection
        if (onRun) onRun();
        // execCommand is deprecated but remains the only dependency-free rich text primitive.
        else if (cmd) document.execCommand(cmd, false, arg);
      }}
    >
      {children}
    </button>
  );
}

interface Props {
  init: ComposerInit;
  accounts: AccountView[];
  onClose: () => void;
  onToast: (msg: string, error?: boolean, action?: { label: string; run: () => void }, ms?: number) => void;
  onSent: () => void;
  /** Seconds a sent message waits so it can be undone (0 = at once). */
  undoSeconds?: number;
  /** Reopen a composer with this content (after undo send). */
  onReopen?: (init: ComposerInit) => void;
  /** A message was scheduled (the Scheduled list needs refreshing). */
  onScheduled?: () => void;
  /** Mirrors the unsaved-changes state, so browser Back can ask before discarding. */
  dirtyRef?: { current: boolean };
}

/**
 * Too little height for the floating composer (26.12.49): on a touch screen with less than 520 px
 * left (the on-screen keyboard is up), or any window under 440 px tall.
 */
export function isShortScreen(height: number, touch: boolean): boolean {
  return height < (touch ? 520 : 440);
}

export function Composer({ init, accounts, onClose, onToast, onSent, dirtyRef, undoSeconds = 0, onReopen, onScheduled }: Props) {
  const [accountId, setAccountId] = useState(init.accountId);
  // The mailbox's other addresses (Settings → Writing): the reply goes from the one the mail was sent to.
  const aliasesQ = useQuery({ queryKey: ['aliases'], queryFn: api.aliases, staleTime: 5 * 60_000 });
  const aliases = aliasesQ.data?.[accountId] ?? [];
  const [fromAddress, setFromAddress] = useState(init.fromAddress ?? '');
  const [fromTouched, setFromTouched] = useState(!!init.fromAddress);
  useEffect(() => {
    if (fromTouched) return;
    setFromAddress(aliases.find((x) => init.sentTo?.includes(x)) ?? '');
  }, [aliasesQ.data, accountId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [to, setTo] = useState(init.to);
  const [cc, setCc] = useState(init.cc);
  const [bcc, setBcc] = useState(init.bcc);
  const [importance, setImportance] = useState<'high' | 'low' | null>(init.importance ?? null);
  const [readReceipt, setReadReceipt] = useState(!!init.readReceipt);
  // Mail merge (26.12.24): the panel under the fields; To is taken from the table instead.
  const [merging, setMerging] = useState(false);
  // Remind me if no reply in this many days (26.12.24); 0 = off.
  const [remindDays, setRemindDays] = useState(init.remindNoReply ?? 0);
  /** The quoted message is in the editor (put there with "•••"), or there is none. */
  const [quoteIn, setQuoteIn] = useState(!init.quote);
  /** What's written, with the quoted message after it while it's still folded away. */
  const bodyHtml = () => (editor.current?.innerHTML ?? '') + (quoteIn ? '' : (init.quote ?? ''));
  const showQuote = () => {
    if (!editor.current || quoteIn) return;
    editor.current.insertAdjacentHTML('beforeend', init.quote ?? '');
    setQuoteIn(true);
  };
  // S/MIME (DreyMail 10.6): only offered for a mailbox with a certificate.
  const smimeQ = useQuery({ queryKey: ['smime'], queryFn: () => fetchJson<{ accountId: string }[]>('GET', '/api/smime'), staleTime: 300_000 });
  const hasCert = !!smimeQ.data?.some((c) => c.accountId === accountId);
  const [sign, setSign] = useState(false);
  const [encrypt, setEncrypt] = useState(false);
  // Cc and Bcc: shown when the settings say so for this mailbox (pinned), or opened for this message.
  const [openLines, setOpenLines] = useState<Record<AddressLine, boolean>>({ cc: !!init.cc, bcc: !!init.bcc });
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: Infinity });
  const groups = useQuery({ queryKey: ['groups'], queryFn: api.groups, staleTime: 60_000 });
  const [subject, setSubject] = useState(init.subject);
  const [files, setFiles] = useState<File[]>(init.files ?? []);
  const [fwd, setFwd] = useState<AttachmentView[]>(init.forwardAttachments);
  const [fwdSource, setFwdSource] = useState<MessageRef | null>(init.forwardFrom);
  const [draft, setDraft] = useState<MessageRef | null>(init.replaceDraft);
  // The draft and attachments as of now, also right after a save that hasn't re-rendered yet: a
  // save or send waiting for the one before it reads them from here (26.12.44).
  const latest = useRef({ draft, fwd, fwdSource, files });
  latest.current = { draft, fwd, fwdSource, files };
  const [busy, setBusy] = useState<'send' | 'draft' | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const attachList = useRef<HTMLDivElement>(null);
  /** A template's text at the top of the message (above the signature), its subject if there is none yet (26.12.24). */
  const insertTemplate = (text: string, templateSubject: string) => {
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const html = text
      .split(/\n{2,}/)
      .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
      .join('');
    editor.current?.insertAdjacentHTML('afterbegin', html);
    if (!subject.trim() && templateSubject) setSubject(templateSubject);
    markDirty();
  };
  const [error, setError] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  // Minimized (26.12.44): folded into a bar at the bottom, so other mail can be read meanwhile.
  const [minimized, setMinimized] = useState(false);
  const [dirty, setDirty] = useState(false);
  /** Counts edits to the message, so a save that finishes after more typing leaves it unsaved. */
  const edits = useRef(0);
  const markDirty = () => {
    edits.current++;
    setDirty(true);
  };
  const editor = useRef<HTMLDivElement>(null);
  // Phones (CSS only applies there): while the message itself is being typed, the fields above it
  // fold into one line so what you type stays in view above the keyboard; the formatting buttons
  // come back while text is selected.
  const [typing, setTyping] = useState(false);
  const [selecting, setSelecting] = useState(false);
  useEffect(() => {
    const onSelection = () => {
      const sel = document.getSelection();
      setSelecting(!!sel && !sel.isCollapsed && !!editor.current && editor.current.contains(sel.anchorNode));
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, []);
  // Where the page doesn't shrink for the on-screen keyboard (phone browsers), the composer ends
  // above it instead of behind it.
  // Set on the composer itself and only when they change (26.12): set on the page's root, every
  // opening restyled the whole app.
  const box = useRef<HTMLDivElement>(null);
  // Little room above the on-screen keyboard on a wide touch screen (a tablet, an open foldable,
  // 26.12.49): the floating card had room only for its fields, the message went behind the
  // keyboard. Then it takes the phone layout: all the room above the keyboard, the fields folded
  // into one line while the message is typed.
  const [short, setShort] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    const el = box.current;
    if (!vv || !el) return;
    let last = '';
    const coarse = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;
    const update = () => {
      setShort(isShortScreen(vv.height, !!coarse?.matches));
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      const top = Math.max(0, Math.round(vv.offsetTop));
      const now = `${inset} ${top}`;
      if (now === last || (!last && !inset && !top)) return; // unchanged, or the CSS default (0)
      last = now;
      el.style.setProperty('--keyboard-inset', `${inset}px`);
      el.style.setProperty('--viewport-top', `${top}px`);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  const fileInput = useRef<HTMLInputElement>(null);
  // The composer takes on the From account's colour, so it's clear which account sends.
  const fromColor = accounts.find((a) => a.id === accountId)?.color;
  const fromPalette = fromColor
    ? { ...accountPalette(fromColor, document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'), borderTop: `3px solid ${fromColor}` }
    : undefined;
  /** The signature now in the editor (undefined: none put in yet). */
  const sigShown = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    // Enter starts a new <div> line, not a <p> (which every mail client shows with a blank line around it).
    // A setting of the page: once is enough (each call restyled the page, 26.12).
    if (!paragraphsSet) {
      document.execCommand('defaultParagraphSeparator', false, 'div');
      paragraphsSet = true;
    }
    if (editor.current) editor.current.innerHTML = init.html;
    sigShown.current = undefined;
    if (init.to) {
      editor.current?.focus();
      // Place the caret at the start (above any quoted text).
      const sel = window.getSelection();
      if (sel && editor.current) {
        sel.collapse(editor.current, 0);
      }
    }
  }, [init.html, init.to]);

  // Signature: put in once the signatures have loaded (not into a draft being edited, which already
  // has whatever the user left in it), and swapped when the From account changes.
  const signatures = useSignatures();
  const isReply = !!(init.answering || init.inReplyTo || init.forwardFrom);
  const sigHtml = init.replaceDraft ? null : (signatureFor(signatures.data, accountId, isReply)?.html ?? null);
  const sigReady = signatures.isSuccess || signatures.isError;
  useEffect(() => {
    if (!editor.current || !sigReady || init.replaceDraft || sigShown.current === sigHtml) return;
    applySignature(editor.current, sigHtml);
    sigShown.current = sigHtml;
  }, [sigHtml, sigReady, init.replaceDraft, init.html]);

  // Unsaved changes: editor input since the last save, or header fields that differ from the last
  // saved (or initial) values.
  const fields = JSON.stringify([to, cc, bcc, subject, accountId, files.length]);
  const [baseline, setBaseline] = useState(fields);
  const unsaved = dirty || fields !== baseline;
  useEffect(() => {
    if (dirtyRef) dirtyRef.current = unsaved;
  }, [unsaved, dirtyRef]);

  const payload = (): ComposePayload => ({
    accountId,
    to,
    cc,
    bcc,
    subject,
    html: bodyHtml(),
    inReplyTo: init.inReplyTo,
    references: init.references,
    forwardFrom:
      latest.current.fwdSource && latest.current.fwd.length
        ? {
            ...latest.current.fwdSource,
            indices: latest.current.fwd.map((a) => a.index),
          }
        : null,
    replaceDraft: latest.current.draft,
    answering: init.answering,
    importance,
    readReceipt,
    ...(fromAddress && aliases.includes(fromAddress) ? { fromAddress } : {}),
    ...(remindDays ? { remindNoReply: remindDays } : {}),
    ...(hasCert && sign ? { sign: true } : {}),
    ...(hasCert && encrypt ? { encrypt: true } : {}),
  });

  /** The composer as it is now, to reopen it after "undo send". */
  const snapshot = (): ComposerInit => ({
    ...init,
    accountId,
    to,
    cc,
    bcc,
    subject,
    html: editor.current?.innerHTML ?? '',
    quote: quoteIn ? undefined : init.quote,
    forwardFrom: fwdSource,
    forwardAttachments: fwd,
    replaceDraft: draft,
    files,
    importance,
    readReceipt,
    fromAddress: fromAddress || undefined,
    remindNoReply: remindDays || undefined,
  });

  const uploadBytes = files.reduce((n, f) => n + f.size, 0);
  const sizeCheck = attachmentSizeCheck(uploadBytes, uploadBytes + fwd.reduce((n, a) => n + a.size, 0), me.data?.maxUploadBytes ?? 0);
  /** Too large to upload: say so straight away instead of after a long upload. */
  const refuseTooLarge = () => {
    if (sizeCheck.level !== 'over') return false;
    editor.current?.blur();
    setTyping(false);
    setError(sizeCheck.text);
    return true;
  };

  /** Send now (after the undo wait, if any), or at `at` (send later). */
  const send = async (at?: Date) => {
    // Already on its way: Ctrl+Enter held a moment too long sent it twice (26.12.51).
    if (sending.current) return;
    if (refuseTooLarge()) return;
    setBusy('send');
    sending.current = true;
    setError(null);
    try {
      // A draft being saved right now is replaced by what's sent, not left behind.
      await saving.current?.catch(() => undefined);
      const wait = at ? null : undoSeconds > 0 ? new Date(Date.now() + undoSeconds * 1000) : null;
      const sendFiles = latest.current.files;
      const res = await api.send(payload(), sendFiles, at ?? wait ?? undefined, sendFiles.length ? setUploadPct : undefined);
      if (res.scheduled) {
        const id = res.scheduled.id;
        const back = snapshot();
        const undo = { label: 'Undo', run: () => void api.cancelScheduled(id).then(() => (onScheduled?.(), onReopen?.(back)), (e: Error) => onToast(e.message, true)) };
        if (at) onToast(`Scheduled for ${at.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`, false, undo);
        else onToast(undoSeconds >= 60 ? `Sending in ${formatDelay(undoSeconds)}…` : 'Sending…', false, undo, undoSeconds * 1000);
        onScheduled?.();
        if (!at) window.setTimeout(onSent, undoSeconds * 1000 + 3000);
      } else {
        onToast(res.warning ? `Sent. ${res.warning}` : 'Message sent', !!res.warning);
        onSent();
      }
      onClose();
    } catch (err) {
      // The server can't be reached (26.12.19): kept on this device, sent once it answers.
      if (unreachable(err)) {
        try {
          const p = payload();
          const back = snapshot();
          const id = await enqueue({ kind: 'send', payload: p, files: latest.current.files, sendAt: at ? at.toISOString() : null, subject: p.subject });
          const undo = { label: 'Undo', run: () => void dequeue(id).then((had) => (had ? onReopen?.(back) : onToast('It was already sent.', true))) };
          onToast(at ? 'Offline: it will be scheduled once DreyMail is back.' : 'Offline: it will be sent once DreyMail is back.', false, undo);
          onClose();
          return;
        } catch {
          /* not kept: the error below */
        }
      }
      setError((err as Error).message);
      sending.current = false;
    } finally {
      setBusy(null);
      setUploadPct(null);
    }
  };
  const [laterOpen, setLaterOpen] = useState(false);
  const [laterCustom, setLaterCustom] = useState('');
  const at = (days: number, hour: number, weekday?: number) => {
    const d = new Date();
    if (weekday !== undefined) d.setDate(d.getDate() + ((weekday + 7 - d.getDay()) % 7 || 7));
    else d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };

  /** Now plus some minutes, rounded up to the next 5 minutes. */
  const inMinutes = (minutes: number) => {
    const d = new Date(Date.now() + minutes * 60_000);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    return d;
  };

  /** A draft save under way (manual or automatic); the next one, and Send, wait for it. */
  const saving = useRef<Promise<void> | null>(null);
  const sending = useRef(false);
  /** The draft exists only because it was saved on its own (26.12.44): discarding removes it. */
  const autoOnly = useRef(false);
  const [autoState, setAutoState] = useState<{ at: Date } | 'saving' | 'failed' | null>(null);

  /** Saves a draft. Quiet (the automatic save): no toast, no busy buttons, failures only noted. */
  const storeDraft = async (quiet: boolean) => {
    await saving.current?.catch(() => undefined);
    if (sending.current) return;
    if (refuseTooLarge()) return;
    const job = (async () => {
      const startEdits = edits.current;
      const sentFiles = latest.current.files;
      const hadDraft = !!latest.current.draft;
      const startFields = [to, cc, bcc, subject, accountId];
      if (quiet) setAutoState('saving');
      else {
        setBusy('draft');
        setError(null);
      }
      try {
        const res = await api.saveDraft(payload(), sentFiles, sentFiles.length ? setUploadPct : undefined);
        let remainingFiles = sentFiles.length;
        if (res.draft) {
          latest.current = { ...latest.current, draft: res.draft };
          setDraft(res.draft);
          autoOnly.current = quiet && (autoOnly.current || !hadDraft);
          // Attachments now live in the saved draft (the previous one was replaced), so future
          // saves and the final send carry them over from there. The server says which they are
          // (26.12.44); an older answer without them means fetching the draft.
          if (sentFiles.length || latest.current.fwd.length) {
            const list = (res.attachments ?? (await api.message(res.draft, 'block')).attachments).filter((a) => !a.inline);
            // Files added while saving stay to be uploaded next time.
            const left = latest.current.files.filter((f) => !sentFiles.includes(f));
            latest.current = {
              ...latest.current,
              fwdSource: res.draft,
              fwd: list,
              files: left,
            };
            setFwdSource(res.draft);
            setFwd(list);
            setFiles(left);
            remainingFiles = 0;
          }
        }
        if (edits.current === startEdits) setDirty(false);
        setBaseline(JSON.stringify([...startFields, remainingFiles]));
        if (quiet) setAutoState({ at: new Date() });
        else {
          setAutoState(null);
          autoOnly.current = false;
          onToast('Draft saved');
          // The lists refresh; the automatic save leaves that to the live updates.
          onSent();
        }
      } catch (err) {
        if (quiet) setAutoState('failed');
        else setError((err as Error).message);
      } finally {
        if (!quiet) setBusy(null);
        setUploadPct(null);
      }
    })();
    saving.current = job;
    try {
      await job;
    } finally {
      if (saving.current === job) saving.current = null;
    }
  };
  const saveDraft = () => storeDraft(false);

  // Saved as a draft every 30 seconds while there are changes (26.12.44), so nothing is lost if the
  // page closes or the device restarts. The latest state is read through a ref.
  const autosave = useRef<() => void>(() => undefined);
  autosave.current = () => {
    if (!unsaved || busy !== null || sending.current || saving.current || merging) return;
    if (sizeCheck.level === 'over') return;
    const hasContent = !!(to.trim() || cc.trim() || bcc.trim() || subject.trim() || files.length || (editor.current?.textContent ?? '').trim() || editor.current?.querySelector('img'));
    if (!hasContent) return;
    void storeDraft(true);
  };
  useEffect(() => {
    const t = window.setInterval(() => autosave.current(), AUTOSAVE_MS);
    return () => window.clearInterval(t);
  }, []);

  /** Removes a draft that was only saved on its own (the message is being thrown away). */
  const dropAutoDraft = () => {
    void (async () => {
      await saving.current?.catch(() => undefined);
      const ref = latest.current.draft;
      if (!autoOnly.current || !ref) return;
      await api.discardDraft(ref).catch(() => undefined);
      onSent();
    })();
  };
  /** Close: unsaved changes are discarded once confirmed; what was saved on its own stays in Drafts. */
  const close = () => {
    if (unsaved) {
      if (!window.confirm('Discard this message?')) return;
      dropAutoDraft();
    } else if (draft && autoOnly.current) onToast('Saved in Drafts');
    onClose();
  };
  /** Discard (the bin): the message is thrown away, with the draft it saved on its own. */
  const discard = () => {
    if ((unsaved || (autoOnly.current && draft)) && !window.confirm('Discard this message?')) return;
    dropAutoDraft();
    onClose();
  };

  /** Files picked, pasted or dropped in: attached under the message. */
  const addFiles = (picked: File[]) => {
    if (!picked.length) return;
    setFiles((f) => [...f, ...picked]);
    markDirty();
    onToast(picked.length === 1 ? `Attached ${picked[0]!.name}` : `Attached ${picked.length} files`);
    // Bring them into view under the message.
    window.setTimeout(
      () =>
        attachList.current?.scrollIntoView({
          block: 'nearest',
          behavior: 'smooth',
        }),
      50,
    );
  };
  /** Pictures from a web page that gave only their addresses: fetched by the server, then attached. */
  const addRemoteImages = async (urls: string[]) => {
    const got: File[] = [];
    for (const url of urls.slice(0, 20)) {
      try {
        got.push(fileFromUrl(url, await api.remoteImage(url)));
      } catch {
        /* reported below */
      }
    }
    if (got.length) addFiles(got);
    if (got.length < Math.min(urls.length, 20)) onToast(got.length ? "Some pictures couldn't be fetched" : "Couldn't get that picture", true);
  };
  /** Only file locations were pasted: the desktop app reads the copied files; a browser can't. */
  const addCopiedFiles = async () => {
    try {
      const got = await desktopClipboardFiles();
      if (got?.length) return addFiles(got);
    } catch {
      /* the message below */
    }
    onToast("The browser only gave the file's location. Drag the file into the message or use Attach.", true);
  };
  /** A paste or a drop: files are attached; text goes into the message as usual. */
  const takeTransfer = (dt: DataTransfer | null, e: { preventDefault(): void }) => {
    if (!dt) return false;
    const kind = classifyTransfer(transferInfo(dt));
    if (kind === 'files') {
      e.preventDefault();
      addFiles(transferFiles(dt));
      return true;
    }
    if (kind === 'remote-images') {
      e.preventDefault();
      void addRemoteImages(onlyImageUrls(dt.getData('text/html')));
      return true;
    }
    if (kind === 'local-paths') {
      e.preventDefault();
      void addCopiedFiles();
      return true;
    }
    return false;
  };
  /** Files dragged over the composer: shows where to drop them. */
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);
  const carriesFiles = (dt: DataTransfer | null) => !!dt && Array.from(dt.types).some((t) => t === 'Files' || t === 'text/uri-list');

  const addLink = () => {
    const url = window.prompt('Link address (https://…)');
    if (!url) return;
    if (!/^(https?:\/\/|mailto:)/i.test(url.trim())) {
      setError('Links must start with https://, http:// or mailto:');
      return;
    }
    document.execCommand('createLink', false, url.trim());
  };

  // Cc/Bcc lines: the most specific setting (this mailbox, its group, all) decides; the pin changes it.
  const fromAccount = accounts.find((a) => a.id === accountId);
  const lineSetting = (l: AddressLine) => resolveAddressLine(me.data?.preferences.addressLines, fromAccount, l);
  const lineShown = (l: AddressLine) => lineSetting(l).show || openLines[l] || !!(l === 'cc' ? cc : bcc).trim();
  const linePin = (l: AddressLine) => {
    const { show, level } = lineSetting(l);
    const groupName = groups.data?.find((g) => g.id === fromAccount?.groupId)?.name;
    return {
      pinned: show,
      scope: level === 'mailbox' ? `${fromAccount?.name ?? 'this mailbox'}` : level === 'group' ? `group ${groupName ?? ''}`.trim() : 'all mailboxes',
      onToggle: () => {
        const prefs = me.data?.preferences;
        if (!prefs) return;
        const next = { ...prefs, addressLines: setAddressLine(prefs.addressLines, fromAccount, level, l, !show) };
        // Unpinned: the line stays for this message, and is a click away next time.
        if (show) setOpenLines((o) => ({ ...o, [l]: true }));
        qc.setQueryData(['me'], { ...me.data, preferences: next });
        void api.savePreferences(next).catch((err: Error) => {
          onToast(err.message, true);
          void qc.invalidateQueries({ queryKey: ['me'] });
        });
      },
    };
  };

  return (
    <div
      ref={box}
      className={`composer ${maximized && !minimized ? 'maximized' : ''} ${minimized ? 'minimized' : ''} ${typing ? 'typing' : ''} ${short && !minimized ? 'compact' : ''} ${selecting ? 'selecting' : ''} ${dropping ? 'dropping' : ''}`}
      style={fromPalette as CSSProperties}
      onDragEnter={(e) => {
        if (!carriesFiles(e.dataTransfer)) return;
        dragDepth.current++;
        setDropping(true);
        if (minimized) setMinimized(false);
      }}
      onDragOver={(e) => {
        if (!carriesFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={() => {
        if (dragDepth.current > 0 && --dragDepth.current === 0) setDropping(false);
      }}
      onDrop={(e) => {
        dragDepth.current = 0;
        setDropping(false);
        // Files (or a picture from a web page) are attached; dropped text goes into the editor.
        if (!takeTransfer(e.dataTransfer, e) && carriesFiles(e.dataTransfer) && !e.dataTransfer.getData('text/plain')) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          void send();
        }
        if (e.key === 'Escape') {
          if (minimized) return;
          close();
        }
      }}
    >
      {dropping && (
        <div className="composer-drop" aria-hidden="true">
          <Paperclip size={22} /> Drop files to attach
        </div>
      )}
      <div
        className="composer-head"
        onClick={(e) => {
          if (minimized && !(e.target as HTMLElement).closest('button')) setMinimized(false);
        }}
      >
        <span className="title">{subject || 'New message'}</span>
        {autoState && (
          <span className={`autosave-state ${autoState === 'failed' ? 'failed' : ''}`} role="status" title="Saved as a draft every 30 seconds while you write">
            {autoState === 'saving' ? 'Saving…' : autoState === 'failed' ? 'Not saved' : `Saved ${autoState.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
          </span>
        )}
        <button className="icon-btn phone-attach" title="Attach files" aria-label="Attach files" onMouseDown={(e) => e.preventDefault()} onClick={() => fileInput.current?.click()}>
          <Paperclip size={18} />
        </button>
        <button className="icon-btn phone-send" title="Send" aria-label="Send" onMouseDown={(e) => e.preventDefault()} onClick={() => void send()} disabled={busy !== null}>
          <Send size={18} />
        </button>
        <button
          className="icon-btn composer-min"
          title={minimized ? 'Open the message again' : 'Minimize (read other mail while writing)'}
          aria-label={minimized ? 'Restore' : 'Minimize'}
          aria-pressed={minimized}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            editor.current?.blur();
            setTyping(false);
            setMinimized((m) => !m);
          }}
        >
          {minimized ? <ChevronUp size={17} /> : <Minus size={16} />}
        </button>
        <button className="icon-btn composer-max" title={maximized ? 'Restore' : 'Maximize'} onClick={() => (setMinimized(false), setMaximized((m) => !m))}>
          {maximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button className="icon-btn" title="Close" onClick={close}>
          <X size={17} />
        </button>
      </div>
      {uploadPct !== null && (
        <div className="composer-progress" role="progressbar" aria-label="Uploading attachments" aria-valuenow={uploadPct} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${uploadPct}%` }} />
        </div>
      )}
      {/* Phones, while typing the message: the folded fields; a tap brings them back. */}
      <button
        type="button"
        className="composer-summary"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          editor.current?.blur();
          setTyping(false);
        }}
      >
        <span className="composer-summary-to">
          <span className="muted">To </span>
          {splitAddresses(to).done.map(bubbleLabel).join(', ') || to.trim() || '(nobody yet)'}
        </span>
        <ChevronDown size={15} />
      </button>
      <div className="field">
        <label>From</label>
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.displayName ? `${a.displayName} <${a.email}>` : a.email} · {a.name}
            </option>
          ))}
        </select>
        {aliases.length > 0 && (
          <select
            className="from-alias"
            value={fromAddress}
            aria-label="From address"
            title="Which of this mailbox's addresses the message is from"
            onChange={(e) => {
              setFromTouched(true);
              setFromAddress(e.target.value);
            }}
          >
            <option value="">{accounts.find((a) => a.id === accountId)?.email ?? 'Mailbox address'}</option>
            {aliases.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        )}
      </div>
      <AddressField
        label="To"
        value={to}
        onChange={setTo}
        from={accountId}
        extra={(['cc', 'bcc'] as const)
          .filter((l) => !lineShown(l))
          .map((l) => (
            <button key={l} type="button" className="toggle" onClick={() => setOpenLines((o) => ({ ...o, [l]: true }))}>
              {l === 'cc' ? 'Cc' : 'Bcc'}
            </button>
          ))}
      />
      {lineShown('cc') && <AddressField label="Cc" value={cc} onChange={setCc} from={accountId} pin={linePin('cc')} />}
      {lineShown('bcc') && <AddressField label="Bcc" value={bcc} onChange={setBcc} from={accountId} pin={linePin('bcc')} />}
      <div className="field">
        <label>Subject</label>
        <input value={subject} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <div className="toolbar">
        <Tool title="Bold" cmd="bold">
          <Bold size={15} />
        </Tool>
        <Tool title="Italic" cmd="italic">
          <Italic size={15} />
        </Tool>
        <Tool title="Underline" cmd="underline">
          <Underline size={15} />
        </Tool>
        <Tool title="Strikethrough" cmd="strikeThrough">
          <Strikethrough size={15} />
        </Tool>
        <span className="sep" />
        <Tool title="Bulleted list" cmd="insertUnorderedList">
          <List size={15} />
        </Tool>
        <Tool title="Numbered list" cmd="insertOrderedList">
          <ListOrdered size={15} />
        </Tool>
        <Tool title="Quote" cmd="formatBlock" arg="blockquote">
          <Quote size={15} />
        </Tool>
        <Tool title="Link" onRun={addLink}>
          <Link size={15} />
        </Tool>
        <span className="sep" />
        <Tool title="Clear formatting" cmd="removeFormat">
          <RemoveFormatting size={15} />
        </Tool>
        <span className="sep" />
        <TemplatePicker accountId={accountId} replyTo={init.answering} onInsert={insertTemplate} />
        {!init.answering && (
          <button className={`btn merge-btn ${merging ? 'on' : ''}`} title="Mail merge: one message per person from a table" aria-pressed={merging} onClick={() => setMerging((v) => !v)}>
            <Users size={14} /> Mail merge
          </button>
        )}
      </div>
      {merging && (
        <MailMergePanel
          subject={subject}
          html={bodyHtml}
          onClose={() => setMerging(false)}
          onBackground={onClose}
          onSend={async (rows, emailColumn) => {
            if (refuseTooLarge()) throw new Error('The attachments are too large');
            await api.mergeSend({ ...payload(), to: '', cc: '', bcc: '' }, files, { rows, emailColumn });
            onScheduled?.();
          }}
        />
      )}
      <div
        className={`editor ${quoteIn ? '' : 'has-fold'}`}
        onClick={(e) => {
          // Below the text, with the quoted message folded away: writing goes on at the end.
          if (e.target !== e.currentTarget || !editor.current) return;
          editor.current.focus();
          window.getSelection()?.selectAllChildren(editor.current);
          window.getSelection()?.collapseToEnd();
        }}
      >
        {/* Quoted mail is server-sanitized; the container's CSS containment keeps any
            positioned content from escaping the editor area. */}
        <div
          ref={editor}
          className="editor-content"
          contentEditable
          suppressContentEditableWarning
          onInput={markDirty}
          onPaste={(e) => {
            takeTransfer(e.clipboardData, e);
          }}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
        />
        {!quoteIn && (
          <button
            type="button"
            className="quote-fold"
            title={init.forwardFrom && !init.answering ? 'Show the forwarded message' : 'Show the quoted message'}
            aria-label={init.forwardFrom && !init.answering ? 'Show the forwarded message' : 'Show the quoted message'}
            onClick={showQuote}
          >
            <MoreHorizontal size={16} />
          </button>
        )}
        <ComposerAttachments
          ref={attachList}
          files={files}
          fwd={fwd}
          fwdSource={fwdSource}
          sizeCheck={sizeCheck}
          uploadPct={uploadPct}
          onRemoveFile={(f) => setFiles((list) => list.filter((x) => x !== f))}
          onRemoveFwd={(a) => setFwd((list) => list.filter((x) => x !== a))}
        />
      </div>
      <div className="composer-foot">
        <button className="btn primary" onClick={() => void send()} disabled={busy !== null}>
          <Send size={15} /> {busy === 'send' ? (uploadPct !== null ? `Sending… ${uploadPct}%` : 'Sending…') : 'Send'}
        </button>
        <span className="send-later">
          <button className="btn" title="Send at a later time" aria-expanded={laterOpen} onClick={() => setLaterOpen((o) => !o)} disabled={busy !== null}>
            <Clock size={15} /> Schedule
          </button>
          {laterOpen && (
            <div className="send-later-menu" role="menu">
              {(
                [
                  ['In 1 hour', inMinutes(60)],
                  ['In 3 hours', inMinutes(180)],
                  ...(new Date().getHours() < 17 ? [['This evening', at(0, 18)] as const] : []),
                  ['Tomorrow morning', at(1, 8)],
                  ['Tomorrow afternoon', at(1, 13)],
                  ['Monday morning', at(0, 8, 1)],
                ] as const
              ).map(([label, when]) => (
                <button key={label} role="menuitem" onClick={() => (setLaterOpen(false), void send(when))}>
                  <span>{label}</span>
                  <span className="muted">{when.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                </button>
              ))}
              <form
                className="send-later-custom"
                onSubmit={(e) => {
                  e.preventDefault();
                  const when = new Date(laterCustom);
                  if (!Number.isNaN(when.getTime()) && when.getTime() > Date.now()) {
                    setLaterOpen(false);
                    void send(when);
                  }
                }}
              >
                <input className="input" type="datetime-local" value={laterCustom} onChange={(e) => setLaterCustom(e.target.value)} aria-label="Send at" min={toLocalInput(new Date())} />
                <button className="btn" disabled={!laterCustom}>
                  Schedule
                </button>
              </form>
            </div>
          )}
        </span>
        <button className="btn" onClick={() => void saveDraft()} disabled={busy !== null}>
          {busy === 'draft' ? 'Saving…' : 'Save draft'}
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            e.target.value = '';
            addFiles(picked);
          }}
        />
        <button className="icon-btn" title="Attach files" onClick={() => fileInput.current?.click()}>
          <Paperclip size={17} />
        </button>
        <button className={`icon-btn ${importance === 'high' ? 'on' : ''}`} title="High importance" aria-pressed={importance === 'high'} onClick={() => setImportance((v) => (v === 'high' ? null : 'high'))}>
          <CircleAlert size={17} />
        </button>
        <button className={`icon-btn ${importance === 'low' ? 'on' : ''}`} title="Low importance" aria-pressed={importance === 'low'} onClick={() => setImportance((v) => (v === 'low' ? null : 'low'))}>
          <ArrowDown size={17} />
        </button>
        <button className={`icon-btn ${readReceipt ? 'on' : ''}`} title="Ask for a read receipt" aria-pressed={readReceipt} onClick={() => setReadReceipt((v) => !v)}>
          <MailCheck size={17} />
        </button>
        <select
          className={`remind-select ${remindDays ? 'on' : ''}`}
          value={remindDays}
          onChange={(e) => setRemindDays(Number(e.target.value))}
          title="Remind me if nobody replies"
          aria-label="Remind me if no reply"
        >
          <option value={0}>No reply reminder</option>
          {[1, 2, 3, 5, 7, 14].map((d) => (
            <option key={d} value={d}>
              Remind if no reply in {d} {d === 1 ? 'day' : 'days'}
            </option>
          ))}
        </select>
        {hasCert && (
          <>
            <button className={`icon-btn ${sign ? 'on' : ''}`} title="Sign with your certificate (S/MIME)" aria-pressed={sign} onClick={() => setSign((v) => !v)}>
              <FileSignature size={17} />
            </button>
            <button className={`icon-btn ${encrypt ? 'on' : ''}`} title="Encrypt (S/MIME): only the recipients can read it" aria-pressed={encrypt} onClick={() => setEncrypt((v) => !v)}>
              <Lock size={17} />
            </button>
          </>
        )}
        <span className="grow error-text">{error}</span>
        <button className="icon-btn" title="Discard" onClick={discard}>
          <Trash2 size={16} />
        </button>
      </div>
    </div>
  );
}
