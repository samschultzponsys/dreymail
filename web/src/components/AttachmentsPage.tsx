// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The Files page (26.12.24): mail with attachments from every mailbox, newest first, with the files
// of each a click away (downloaded, or the message opened). It is a search of all mail with "Has
// attachment" (the mail server does it); the files of a message are read when it is expanded.

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Download, Menu, Paperclip } from 'lucide-react';
import { useState } from 'react';
import { encodeFilters, type DatePreset } from '../../../shared/search';
import type { AccountView, MessageSummary } from '../../../shared/types';
import { api } from '../api';
import { downloadFile } from '../download';
import { goTo, messageUrl } from '../goto';
import { displayName, formatListDate, formatSize, toRef } from '../util';

function Files({ m }: { m: MessageSummary }) {
  const ref = toRef(m);
  const q = useQuery({ queryKey: ['message', `${m.accountId}:${m.folder}:${m.uidValidity}:${m.uid}`, 'files'], queryFn: () => api.message(ref, 'block'), staleTime: 5 * 60_000 });
  const files = q.data?.attachments.filter((a) => !a.inline) ?? [];
  if (q.isLoading) return <div className="muted files-of">Reading…</div>;
  if (q.error) return <div className="error-text files-of">{(q.error as Error).message}</div>;
  return (
    <ul className="files-of">
      {files.map((a) => (
        <li key={a.index}>
          <button className="link-btn" onClick={() => void downloadFile(api.attachmentUrl(ref, a.index), a.filename || 'attachment', () => undefined, { mimeType: a.mimeType })}>
            <Download size={13} /> {a.filename || 'attachment'}
          </button>
          <span className="muted"> {formatSize(a.size)}</span>
        </li>
      ))}
      {!files.length && <li className="muted">Only pictures in the text.</li>}
    </ul>
  );
}

export function AttachmentsPage({ accounts, onNav }: { accounts: AccountView[]; onNav: () => void }) {
  const [date, setDate] = useState<DatePreset>('month');
  const [accountId, setAccountId] = useState('');
  const [words, setWords] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const filter = encodeFilters({ where: 'all', attachment: true, date, ...(accountId ? { accounts: [accountId] } : {}) });
  const list = useInfiniteQuery({
    queryKey: ['attachments-page', filter, q],
    queryFn: ({ pageParam, signal }) => api.messages({ accountId: null, folder: 'INBOX' }, pageParam, q, false, filter, false, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.cursor,
  });
  const rows = list.data?.pages.flatMap((p) => p.messages) ?? [];
  const account = (id: string) => accounts.find((a) => a.id === id);
  return (
    <section className="pane cal-pane people-pane" aria-label="Files">
      <div className="cal-page files-page">
        <div className="dialog-head cal-head">
          <button className="icon-btn mobile-only" onClick={onNav} title="Folders">
            <Menu size={18} />
          </button>
          <h2 className="cal-range">Files</h2>
        </div>
        <form
          className="team-row"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(words.trim());
          }}
        >
          <input className="input grow" value={words} placeholder="Words in the message (a file name, a supplier)" onChange={(e) => setWords(e.target.value)} />
          <select className="input" value={date} onChange={(e) => setDate(e.target.value as DatePreset)} aria-label="Date">
            <option value="week">Past week</option>
            <option value="month">Past month</option>
            <option value="year">Past year</option>
          </select>
          {accounts.length > 1 && (
            <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Mailbox">
              <option value="">All mailboxes</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          <button className="btn">Search</button>
        </form>
        {list.error && <div className="error-text">{(list.error as Error).message}</div>}
        <ul className="decisions">
          {rows.map((m) => {
            const k = `${m.accountId}:${m.folder}:${m.uidValidity}:${m.uid}`;
            const acc = account(m.accountId);
            return (
              <li key={k} className="files-row">
                <div className="user-main">
                  <div className="files-head">
                    <button className="icon-btn" title={open === k ? 'Hide the files' : 'Show the files'} aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>
                      <Paperclip size={15} />
                    </button>
                    <button className="link-btn decision-subject" onClick={() => goTo(messageUrl(m))}>
                      {m.subject || '(no subject)'}
                    </button>
                  </div>
                  <div className="muted user-meta">
                    {m.from[0] ? displayName(m.from[0]) : ''} · {formatListDate(m.date)} · {formatSize(m.size)}
                    {acc && accounts.length > 1 ? ` · ${acc.name}` : ''}
                  </div>
                  {open === k && <Files m={m} />}
                </div>
              </li>
            );
          })}
        </ul>
        {list.isLoading && <div className="muted">Searching…</div>}
        {list.data && !rows.length && <div className="muted">No mail with attachments here.</div>}
        {list.hasNextPage && (
          <button className="btn" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {list.isFetchingNextPage ? 'Loading…' : 'More'}
          </button>
        )}
      </div>
    </section>
  );
}
