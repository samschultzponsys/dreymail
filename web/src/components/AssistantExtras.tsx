// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-12-16: an answer being worked out is still there when the window is opened again.

// The AI beyond sorting (26.12.24): ask your mail, invoices, the daily digest setting, AI usage
// per feature, a summary of a message or conversation, and reply templates.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, MessageCircleQuestion, Pencil, Plus, Sparkles, Square, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { AI_FEATURE_LABELS, type AiFeature, type AskAnswer, type InvoiceRow, type MailSummary } from '../../../shared/assistant';
import type { AccountView, MailTemplate, MessageRef } from '../../../shared/types';
import { api } from '../api';
import { useKept, useKeptRun } from '../jobs';
import { goTo, messageUrl } from '../goto';

const errText = (err: unknown) => (err as Error).message;

/** Ask a question of your mail; the answer lists the messages it came from. */
export function AskPanel({ accountId, onOpen }: { accountId?: string; onOpen?: () => void }) {
  // Kept when the window closes (26.12.32): the question runs on the server, and the answer is
  // here when it's opened again.
  const place = `ask:${accountId ?? 'all'}`;
  const [question, setQuestion] = useKept(`${place}:question`, '');
  const [everywhere, setEverywhere] = useState(!accountId);
  const [answer, setAnswer] = useKept<AskAnswer | null>(`${place}:answer`, null);
  const { busy, error, run } = useKeptRun(place);
  const ask = async () => {
    if (question.trim().length < 3) return;
    const asked = question.trim();
    const where = everywhere ? undefined : accountId;
    await run(async () => setAnswer(await api.assistantAsk(asked, where)));
  };
  return (
    <div className="stack">
      <div className="hint">
        Ask about anything in your mail: “What did the health inspector say about Main St?”, “Which Sysco invoices came this month?”, “When is the
        catering for the Johnson party?”. The assistant searches your mail, reads the best matches and answers from them, with links to the messages. About
        two AI requests a question.
      </div>
      <form
        className="row-buttons"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <input className="input grow" autoFocus value={question} maxLength={1000} placeholder="Ask your mail…" onChange={(e) => setQuestion(e.target.value)} />
        <button className="btn primary" disabled={busy || question.trim().length < 3}>
          <MessageCircleQuestion size={15} /> {busy ? 'Looking…' : 'Ask'}
        </button>
      </form>
      {accountId && (
        <label className="check">
          <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} /> Search all my mailboxes
        </label>
      )}
      {error && <div className="error-text">{error}</div>}
      {answer && (
        <div className="ask-answer">
          <div className="ask-text">{answer.answer}</div>
          {answer.sources.length > 0 && (
            <ul className="decisions">
              {answer.sources.map((m) => (
                <li key={`${m.accountId}:${m.folder}:${m.uid}`}>
                  <div className="user-main">
                    <button
                      className="link-btn decision-subject"
                      onClick={() => {
                        goTo(messageUrl(m));
                        onOpen?.();
                      }}
                    >
                      {m.subject || '(no subject)'}
                    </button>
                    <div className="muted user-meta">
                      {m.from} · {new Date(m.date).toLocaleDateString()} · {m.folder}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {answer.searched.length > 0 && <div className="hint">Searched for: {answer.searched.join(' · ')}</div>}
        </div>
      )}
    </div>
  );
}

/** The daily digest of a mailbox: an email in its inbox at the hour you pick. */
export function DigestSetting({ accountId }: { accountId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ai', 'digest', accountId], queryFn: () => api.assistantDigest(accountId) });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const d = q.data;
  if (!d) return null;
  const set = async (hour: number) => {
    setNote(null);
    try {
      qc.setQueryData(['ai', 'digest', accountId], await api.assistantSetDigest(accountId, hour, tz));
    } catch (err) {
      setNote({ ok: false, text: errText(err) });
    }
  };
  return (
    <div>
      <label className="label">Daily digest</label>
      <div className="hint">
        Once a day the assistant writes what came in over the last 24 hours, grouped by where it was sorted (each location or folder), what needs attention
        first, and puts it in this inbox as an email, so every mail app shows it. One AI request a day.
      </div>
      <div className="row-buttons" style={{ marginTop: 8 }}>
        <select className="input" style={{ width: 'auto' }} value={d.hour} onChange={(e) => void set(Number(e.target.value))}>
          <option value={-1}>Off</option>
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              Every day at {new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </option>
          ))}
        </select>
        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setNote(null);
            void api
              .assistantDigestNow(accountId)
              .then((r) => setNote({ ok: true, text: `“${r.subject}” is in your inbox.` }))
              .catch((err) => setNote({ ok: false, text: errText(err) }))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? 'Writing…' : 'Send one now'}
        </button>
      </div>
      {d.hour >= 0 && <div className="hint">Time zone: {d.timeZone}.</div>}
      {note && <div className={note.ok ? 'hint ok-text' : 'error-text'}>{note.text}</div>}
    </div>
  );
}

const money = (r: InvoiceRow) => (r.amount === null ? '' : r.currency ? `${r.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${r.currency}` : r.amount.toFixed(2));

/** Invoices, bills and receipts read from mail, with totals and a CSV for the bookkeeper. */
export function InvoicesPanel({ account, folders, onOpen }: { account: AccountView; folders: string[]; onOpen?: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ai', 'invoices'], queryFn: api.invoices, refetchInterval: (x) => (x.state.data?.status.running ? 2000 : false) });
  const [folder, setFolder] = useState('INBOX');
  const [limit, setLimit] = useState(1000);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<InvoiceRow | null>(null);
  const s = q.data?.status;
  const rows = (q.data?.invoices ?? []).filter((r) => !filter || [r.vendor, r.location, r.number, r.subject, r.kind].join(' ').toLowerCase().includes(filter.toLowerCase()));
  const totals = new Map<string, number>();
  for (const r of rows) if (r.amount !== null) totals.set(r.currency || '?', (totals.get(r.currency || '?') ?? 0) + r.amount);
  // The bottom-corner card follows the job too (26.12.25).
  const refresh = () => (void qc.invalidateQueries({ queryKey: ['ai', 'invoices'] }), void qc.invalidateQueries({ queryKey: ['ai', 'invoice-status'] }));

  return (
    <div className="stack">
      <div className="hint">
        The assistant reads invoices, bills, receipts and statements out of your mail: vendor, amount, dates, number and which location it is for. Only
        messages that look like money mail (by subject or sender) are read by the AI, four to a request; ones read before are skipped.
      </div>
      <div className="row-buttons">
        <select className="input" style={{ width: 'auto' }} value={folder} disabled={s?.running} onChange={(e) => setFolder(e.target.value)}>
          <option value="INBOX">Inbox</option>
          <option value="all">All folders</option>
          {folders.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <select className="input" style={{ width: 'auto' }} value={limit} disabled={s?.running} onChange={(e) => setLimit(Number(e.target.value))}>
          {[250, 1000, 2500, 5000, 10000].map((n) => (
            <option key={n} value={n}>
              Newest {n.toLocaleString()}
            </option>
          ))}
        </select>
        {s?.running ? (
          <button className="btn" onClick={() => void api.invoiceStop().then(refresh)}>
            <Square size={14} /> Stop
          </button>
        ) : (
          <button
            className="btn primary"
            onClick={() => {
              setError(null);
              void api.invoiceScan(account.id, folder, limit).then(refresh, (err) => setError(errText(err)));
            }}
          >
            <Sparkles size={15} /> Find invoices in {account.name}
          </button>
        )}
        <a className="btn" href="/api/assistant/invoices.csv" download>
          <Download size={14} /> CSV
        </a>
      </div>
      {s && (s.running || s.finishedAt) && (
        <div className="hint">
          {s.running ? 'Working… ' : 'Finished. '}
          {s.looked.toLocaleString()} of {s.total.toLocaleString()} looked at · {s.candidates} looked like invoices · {s.read} read · {s.found} found
          {s.error && <span className="error-text"> · {s.error}</span>}
        </div>
      )}
      {error && <div className="error-text">{error}</div>}
      <input className="input" placeholder="Filter by vendor, location, number…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {totals.size > 0 && (
        <div className="hint">
          {rows.length} shown · total {[...totals].map(([c, v]) => `${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c === '?' ? '' : c}`).join(' + ')}
        </div>
      )}
      <div className="table-scroll">
        <table className="invoice-table">
          <thead>
            <tr>
              <th>Received</th>
              <th>Vendor</th>
              <th>Location</th>
              <th>Kind</th>
              <th>Number</th>
              <th className="num">Amount</th>
              <th>Due</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) =>
              editing?.id === r.id ? (
                <tr key={r.id}>
                  <td>{r.received.slice(0, 10)}</td>
                  <td>
                    <input className="input" value={editing.vendor} onChange={(e) => setEditing({ ...editing, vendor: e.target.value })} />
                  </td>
                  <td>
                    <input className="input" value={editing.location} onChange={(e) => setEditing({ ...editing, location: e.target.value })} />
                  </td>
                  <td>{r.kind}</td>
                  <td>
                    <input className="input" value={editing.number} onChange={(e) => setEditing({ ...editing, number: e.target.value })} />
                  </td>
                  <td>
                    <input className="input num" inputMode="decimal" value={editing.amount ?? ''} onChange={(e) => setEditing({ ...editing, amount: e.target.value === '' ? null : Number(e.target.value) })} />
                  </td>
                  <td>
                    <input className="input" type="date" value={editing.due} onChange={(e) => setEditing({ ...editing, due: e.target.value })} />
                  </td>
                  <td>
                    <button className="btn primary" onClick={() => void api.invoiceUpdate(r.id, { vendor: editing.vendor, location: editing.location, number: editing.number, amount: editing.amount, due: editing.due }).then(() => (setEditing(null), refresh()))}>
                      Save
                    </button>
                    <button className="icon-btn" title="Cancel" onClick={() => setEditing(null)}>
                      <X size={14} />
                    </button>
                  </td>
                </tr>
              ) : (
                <tr key={r.id}>
                  <td>{r.received.slice(0, 10)}</td>
                  <td>
                    <button
                      className="link-btn"
                      title={r.subject}
                      onClick={() => {
                        goTo(messageUrl(r));
                        onOpen?.();
                      }}
                    >
                      {r.vendor || r.sender}
                    </button>
                  </td>
                  <td>{r.location}</td>
                  <td>{r.kind}</td>
                  <td>{r.number}</td>
                  <td className="num">{money(r)}</td>
                  <td>{r.due}</td>
                  <td>
                    <button className="icon-btn" title="Correct" onClick={() => setEditing(r)}>
                      <Pencil size={14} />
                    </button>
                    <button className="icon-btn" title="Not an invoice: remove" onClick={() => void api.invoiceDelete(r.id).then(refresh)}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {!rows.length && <div className="muted">No invoices yet.</div>}
    </div>
  );
}

/** AI requests per connection and feature, the last 7 or 30 days. */
export function UsagePanel() {
  const q = useQuery({ queryKey: ['ai', 'usage'], queryFn: api.aiUsage });
  const [days, setDays] = useState(7);
  if (!q.data || !q.data.connections.length) return null;
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const rows = q.data.rows.filter((r) => r.day >= since);
  return (
    <div>
      <label className="label">Usage</label>
      <div className="row-buttons">
        <div className="segmented">
          {[7, 30].map((d) => (
            <button key={d} type="button" className={days === d ? 'on' : ''} onClick={() => setDays(d)} style={{ padding: '4px 10px' }}>
              {d} days
            </button>
          ))}
        </div>
      </div>
      {q.data.connections.map((c) => {
        const mine = rows.filter((r) => r.connectionId === c.id);
        const by = new Map<AiFeature, { requests: number; tokens: number }>();
        for (const r of mine) {
          const v = by.get(r.feature) ?? { requests: 0, tokens: 0 };
          v.requests += r.requests;
          v.tokens += r.inputTokens + r.outputTokens;
          by.set(r.feature, v);
        }
        const total = [...by.values()].reduce((n, v) => n + v.requests, 0);
        const today = mine.filter((r) => r.day === new Date().toISOString().slice(0, 10)).reduce((n, r) => n + r.requests, 0);
        return (
          <div key={c.id} className="usage-block">
            <div className="user-name">
              {c.name} · {total.toLocaleString()} request{total === 1 ? '' : 's'} · today {today.toLocaleString()}
              {c.dailyLimit > 0 ? ` of ${c.dailyLimit.toLocaleString()}` : ''}
            </div>
            {total > 0 ? (
              <ul className="usage-bars">
                {[...by.entries()]
                  .sort((a, b) => b[1].requests - a[1].requests)
                  .map(([f, v]) => (
                    <li key={f}>
                      <span className="usage-label">{AI_FEATURE_LABELS[f] ?? f}</span>
                      <span className="usage-bar">
                        <span style={{ width: `${Math.max(2, Math.round((v.requests / total) * 100))}%` }} />
                      </span>
                      <span className="usage-num">
                        {v.requests.toLocaleString()} · {Math.round(v.tokens / 1000).toLocaleString()}k tokens
                      </span>
                    </li>
                  ))}
              </ul>
            ) : (
              <div className="muted">Not used in this time.</div>
            )}
          </div>
        );
      })}
      <div className="hint">Counted per feature since 26.12.24. Tokens are what the AI service reported; your provider's bill is the final word.</div>
    </div>
  );
}

/** A summary of the open message (or its conversation), on request. */
export function SummaryButton({ refs }: { refs: MessageRef[] }) {
  const [summary, setSummary] = useState<MailSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (summary || error)
    return (
      <div className="summary-box">
        <button className="icon-btn summary-close" title="Close" onClick={() => (setSummary(null), setError(null))}>
          <X size={14} />
        </button>
        {error ? (
          <div className="error-text">{error}</div>
        ) : (
          <>
            <div>{summary!.summary}</div>
            {summary!.actions.length > 0 && (
              <ul>
                {summary!.actions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    );
  return (
    <button
      className="btn summary-btn"
      disabled={busy}
      title={refs.length > 1 ? `Summarize the ${refs.length} messages of this conversation (AI)` : 'Summarize this message (AI)'}
      onClick={() => {
        setBusy(true);
        void api
          .assistantSummarize(refs)
          .then(setSummary, (err) => setError(errText(err)))
          .finally(() => setBusy(false));
      }}
    >
      <Sparkles size={14} /> {busy ? 'Summarizing…' : 'Summarize'}
    </button>
  );
}

/** Your reply templates and everyone's shared ones (Settings). */
export function TemplatesSettings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['templates'], queryFn: api.templates });
  const [editing, setEditing] = useState<{ id: string | null; name: string; subject: string; body: string; shared: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!editing) return;
    try {
      qc.setQueryData(['templates'], await api.saveTemplate(editing.id, editing));
      setEditing(null);
    } catch (err) {
      setError(errText(err));
    }
  };
  return (
    <div className="stack">
      <div className="hint">
        Text you send often: a catering quote, a reply to job applicants, a supplier order. Put [blanks] in square brackets; when you insert a template while
        replying, <strong>Fill in with AI</strong> fills them from the message you are answering (it leaves a blank it can&apos;t fill). Shared templates can
        be used by everyone on this server.
      </div>
      <ul className="role-list">
        {(q.data ?? []).map((t) => (
          <li key={t.id}>
            <div className="user-main">
              <div className="user-name">
                {t.name}
                {t.shared && <span className="muted"> · shared{t.mine ? '' : ` by ${t.owner}`}</span>}
              </div>
              <div className="muted user-meta">{t.body.slice(0, 140)}</div>
            </div>
            {t.mine && (
              <div className="user-actions">
                <button className="icon-btn" title="Edit" onClick={() => setEditing({ id: t.id, name: t.name, subject: t.subject, body: t.body, shared: t.shared })}>
                  <Pencil size={15} />
                </button>
                <button className="icon-btn danger-text" title="Delete" onClick={() => window.confirm(`Delete the template "${t.name}"?`) && void api.deleteTemplate(t.id).then((l) => qc.setQueryData(['templates'], l))}>
                  <Trash2 size={15} />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing ? (
        <form
          className="sig-editor"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <input className="input" placeholder="Name, e.g. Catering quote" value={editing.name} maxLength={100} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          <input className="input" placeholder="Subject (optional, for new messages)" value={editing.subject} maxLength={300} onChange={(e) => setEditing({ ...editing, subject: e.target.value })} />
          <textarea
            className="input"
            rows={8}
            placeholder={'Hi [name],\n\nThanks for thinking of us for [event]. For [number of guests] guests on [date] …'}
            value={editing.body}
            onChange={(e) => setEditing({ ...editing, body: e.target.value })}
          />
          <label className="check">
            <input type="checkbox" checked={editing.shared} onChange={(e) => setEditing({ ...editing, shared: e.target.checked })} /> Share with everyone on this server
          </label>
          <div className="row-buttons">
            <span className="grow" />
            <button type="button" className="btn" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button className="btn primary" disabled={!editing.name.trim() || !editing.body.trim()}>
              Save template
            </button>
          </div>
        </form>
      ) : (
        <div>
          <button className="btn" onClick={() => setEditing({ id: null, name: '', subject: '', body: '', shared: false })}>
            <Plus size={15} /> New template
          </button>
        </div>
      )}
      {error && <div className="error-text">{error}</div>}
    </div>
  );
}

/** Insert a template in the composer, as it is or filled in by the AI from the message being answered. */
export function TemplatePicker({ accountId, replyTo, onInsert }: { accountId: string; replyTo: MessageRef | null; onInsert: (text: string, subject: string) => void }) {
  const q = useQuery({ queryKey: ['templates'], queryFn: api.templates });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list: MailTemplate[] = q.data ?? [];
  return (
    <span className="template-picker">
      <button type="button" className="btn" title="Insert a template" onClick={() => setOpen(!open)}>
        <FileText size={14} /> Templates
      </button>
      {open && (
        <div className="template-menu" role="menu">
          {!list.length && <div className="hint">No templates yet: add them in Settings → Templates.</div>}
          {list.map((t) => (
            <div key={t.id} className="template-item">
              <button type="button" className="link-btn" onClick={() => (onInsert(t.body, t.subject), setOpen(false))}>
                {t.name}
              </button>
              <button
                type="button"
                className="btn"
                disabled={!!busy}
                title={replyTo ? 'Fill in its [blanks] from the message you are answering (AI)' : 'Fill in its [blanks] (AI)'}
                onClick={() => {
                  setBusy(t.id);
                  setError(null);
                  void api
                    .fillTemplate(accountId, t.body, replyTo)
                    .then((r) => (onInsert(r.text, t.subject), setOpen(false)), (err) => setError(errText(err)))
                    .finally(() => setBusy(null));
                }}
              >
                <Sparkles size={13} /> {busy === t.id ? 'Filling…' : 'Fill in with AI'}
              </button>
            </div>
          ))}
          {error && <div className="error-text">{error}</div>}
        </div>
      )}
    </span>
  );
}
