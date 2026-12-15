// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Teams on a shared mailbox (26.12.24): everyone on the server who has a mailbox of the same
// address. Under an open message: who it is assigned to, done or not, and notes only the team
// sees. And the Assigned page: what is assigned to you, or by you.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Menu, MessageSquare, Trash2, UserCheck } from 'lucide-react';
import { useState } from 'react';
import type { AccountView, AssignedItem, MessageDetail, TeamState } from '../../../shared/types';
import { api } from '../api';
import { goTo, messageUrl } from '../goto';

/** The team part of an open message; nothing when nobody else has this mailbox. */
export function TeamPanel({ detail }: { detail: MessageDetail }) {
  const qc = useQueryClient();
  const messageId = detail.messageId ?? '';
  const key = ['team', detail.accountId, messageId];
  // Only asked about when you share a mailbox with someone (the list is cached for the sidebar too).
  const assigned = useQuery({ queryKey: ['team', 'assigned'], queryFn: api.teamAssigned, staleTime: 5 * 60_000 });
  const q = useQuery({ queryKey: key, queryFn: () => api.teamState(detail.accountId, messageId), enabled: !!messageId && !!assigned.data?.hasTeam, staleTime: 30_000 });
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const s = q.data;
  if (!s || (s.team.length < 2 && !s.assignee && !s.notes.length)) return null;
  const set = (next: TeamState) => {
    qc.setQueryData(key, next);
    void qc.invalidateQueries({ queryKey: ['team', 'assigned'] });
  };
  const assign = (assignee: string | null, status: 'open' | 'done') =>
    void api
      .teamAssign(detail.accountId, { messageId, assignee, status, subject: detail.subject, sender: detail.from[0]?.address ?? '', folder: detail.folder, uidValidity: detail.uidValidity, uid: detail.uid })
      .then(set, (err: Error) => setError(err.message));

  return (
    <div className={`team-panel ${s.status === 'done' ? 'done' : ''}`}>
      <div className="team-row">
        <UserCheck size={15} />
        <select className="input" value={s.assignee ?? ''} onChange={(e) => assign(e.target.value || null, 'open')} aria-label="Assigned to">
          <option value="">Not assigned</option>
          {s.team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        {s.assignee && (
          <button className={`btn ${s.status === 'done' ? 'primary' : ''}`} onClick={() => assign(s.assignee, s.status === 'done' ? 'open' : 'done')}>
            <Check size={14} /> {s.status === 'done' ? 'Done' : 'Mark done'}
          </button>
        )}
        {s.by && s.at && <span className="muted team-by">by {s.team.find((m) => m.id === s.by)?.name ?? 'someone'}, {new Date(s.at).toLocaleDateString()}</span>}
      </div>
      {s.notes.map((n) => (
        <div key={n.id} className="team-note">
          <MessageSquare size={13} />
          <div className="grow">
            <strong>{n.name}</strong> <span className="muted">{new Date(n.at).toLocaleString()}</span>
            <div className="team-note-text">{n.text}</div>
          </div>
          {n.mine && (
            <button className="icon-btn" title="Delete your note" onClick={() => void api.teamDeleteNote(detail.accountId, messageId, n.id).then(set)}>
              <Trash2 size={13} />
            </button>
          )}
        </div>
      ))}
      <form
        className="team-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!note.trim()) return;
          void api.teamNote(detail.accountId, messageId, note.trim()).then((r) => (set(r), setNote('')), (err: Error) => setError(err.message));
        }}
      >
        <input className="input grow" value={note} maxLength={4000} placeholder="Note for the team (they see it, the sender doesn't)" onChange={(e) => setNote(e.target.value)} />
        <button className="btn" disabled={!note.trim()}>
          Add note
        </button>
      </form>
      {error && <div className="error-text">{error}</div>}
    </div>
  );
}

/** Messages assigned to you or by you, open ones first. */
export function AssignedPage({ onNav }: { onNav: () => void }) {
  const q = useQuery({ queryKey: ['team', 'assigned'], queryFn: api.teamAssigned, refetchInterval: 60_000 });
  const [mineOnly, setMineOnly] = useState(true);
  const [showDone, setShowDone] = useState(false);
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 300_000 });
  const myId = me.data?.id;
  const items = (q.data?.items ?? []).filter((i: AssignedItem) => (!mineOnly || i.assignee === myId) && (showDone || i.status === 'open'));
  return (
    <section className="pane cal-pane people-pane" aria-label="Assigned">
      <div className="cal-page assigned-page">
      <div className="dialog-head cal-head">
        <button className="icon-btn mobile-only" onClick={onNav} title="Folders">
          <Menu size={18} />
        </button>
        <h2 className="cal-range">Assigned</h2>
      </div>
      <div className="row-buttons">
        <div className="segmented">
          <button type="button" className={mineOnly ? 'on' : ''} onClick={() => setMineOnly(true)}>
            To me
          </button>
          <button type="button" className={!mineOnly ? 'on' : ''} onClick={() => setMineOnly(false)}>
            To me and by me
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show done
        </label>
      </div>
      {q.data && !q.data.hasTeam && (
        <div className="hint">
          Assigning works on a shared mailbox: when someone else on this server adds a mailbox with the same address as one of yours (orders@ or info@), you can
          assign its messages to each other and leave notes, under each open message.
        </div>
      )}
      <ul className="decisions">
        {items.map((i) => (
          <li key={`${i.mailbox}:${i.messageId}`} className={i.status === 'done' ? 'rule-off' : ''}>
            <div className="user-main">
              <button className="link-btn decision-subject" onClick={() => goTo(messageUrl(i))}>
                {i.subject || '(no subject)'}
              </button>
              <div className="muted user-meta">
                {i.sender} · {i.mailbox} · {i.assignee ? `to ${i.assignee === myId ? 'you' : i.assigneeName}` : 'not assigned'} by {i.by === myId ? 'you' : i.byName}, {new Date(i.at).toLocaleDateString()}
                {i.status === 'done' ? ' · done' : ''}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {q.data && !items.length && <div className="muted">Nothing here.</div>}
      </div>
    </section>
  );
}

/** Settings → Signatures: a mailbox's other addresses (aliases), to send from in the composer. */
export function FromAddresses({ accounts }: { accounts: AccountView[] }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['aliases'], queryFn: api.aliases });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  if (!accounts.length) return null;
  return (
    <div className="usage-block">
      <label className="label">Other addresses to send from</label>
      <div className="hint">
        Addresses that arrive in a mailbox besides its own (aliases, such as orders@ and info@ delivered to one inbox). The composer offers them under From, and a
        reply goes from the one the mail was sent to. Your mail service must let the mailbox send as them.
      </div>
      {accounts.map((a) => {
        const saved = (q.data?.[a.id] ?? []).join(', ');
        const value = drafts[a.id] ?? saved;
        return (
          <form
            key={a.id}
            className="team-row"
            onSubmit={(e) => {
              e.preventDefault();
              const list = value.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
              api.setAliases(a.id, list).then(
                (r) => {
                  qc.setQueryData(['aliases'], r);
                  setDrafts((d) => {
                    const { [a.id]: _gone, ...rest } = d;
                    return rest;
                  });
                  setError(null);
                },
                (err: Error) => setError(err.message),
              );
            }}
          >
            <label className="alias-account" title={a.email}>
              {a.name}
            </label>
            <input className="input grow" value={value} placeholder="orders@example.com, info@example.com" onChange={(e) => setDrafts((d) => ({ ...d, [a.id]: e.target.value }))} />
            <button className="btn" disabled={value === saved}>
              Save
            </button>
          </form>
        );
      })}
      {error && <div className="error-text">{error}</div>}
    </div>
  );
}
