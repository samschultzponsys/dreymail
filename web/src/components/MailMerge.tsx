// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Mail merge in the composer (26.12.24): a CSV of recipients (from a file or pasted), {{column}}
// placeholders in the subject and text, a preview of the first message, then one message per row,
// sent by the server with progress and Stop.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Square, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fillMerge, MERGE_MAX_ROWS, parseCsv, unknownPlaceholders } from '../../../shared/merge';
import { api } from '../api';

/** The text of the message for the preview (parsed, never put into the page as HTML). */
function plainText(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<(br|\/div|\/p)\b[^>]*>/gi, '$&\n'), 'text/html');
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

export function MailMergePanel({
  subject,
  html,
  onSend,
  onClose,
  onBackground,
}: {
  subject: string;
  html: () => string;
  onSend: (rows: Record<string, string>[], emailColumn: string) => Promise<void>;
  onClose: () => void;
  /** Close the composer: the sending goes on, shown in the bottom corner. */
  onBackground: () => void;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [column, setColumn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const table = useMemo(() => (text.trim() ? parseCsv(text) : null), [text]);
  const emailColumn = column && table?.headers.includes(column) ? column : (table?.emailColumn ?? null);
  const status = useQuery({ queryKey: ['merge-status'], queryFn: api.mergeStatus, enabled: started, refetchInterval: (q) => (q.state.data?.status?.running === false ? false : 1500) });
  const s = status.data?.status;
  const body = html();
  const missing = table ? unknownPlaceholders([subject, body], table.headers) : [];
  const first = table?.rows[0];
  const count = table && emailColumn ? table.rows.filter((r) => /@/.test(r[emailColumn] ?? '')).length : 0;

  if (started && s) {
    return (
      <div className="merge-panel">
        <div className="merge-head">
          <Users size={15} /> <strong>Mail merge</strong>
        </div>
        <div>
          {s.running ? 'Sending' : s.stopped ? 'Stopped' : 'Done'}: {s.sent} of {s.total} sent
          {s.failed.length ? `, ${s.failed.length} failed` : ''}
          {s.skipped ? `, ${s.skipped} rows without an address skipped` : ''}.
        </div>
        <progress max={s.total} value={s.sent + s.failed.length} />
        {s.failed.length > 0 && (
          <ul className="merge-failed">
            {s.failed.slice(0, 20).map((f) => (
              <li key={f.to}>
                {f.to}: {f.error}
              </li>
            ))}
          </ul>
        )}
        <div className="row-buttons">
          {s.running ? (
            <>
              <button className="btn primary" onClick={onBackground} title="Close the message; the sending goes on, with its progress in the bottom corner">
                Keep sending in the background
              </button>
              <button className="btn" onClick={() => void api.mergeStop().then(() => status.refetch())}>
                <Square size={13} /> Stop
              </button>
            </>
          ) : (
            <button className="btn primary" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="merge-panel">
      <div className="merge-head">
        <Users size={15} /> <strong>Mail merge</strong>
        <span className="muted">one message per person, each with their own details</span>
      </div>
      <div className="hint">
        A table of recipients: a header row (such as <code>email,name,location</code>), then one row per person, from a .csv file (Excel and Google Sheets save
        one) or pasted. Put <code>{'{{name}}'}</code> in the subject or text where a column's value goes. Up to {MERGE_MAX_ROWS} people; each gets their own message, not a
        copy of the others'.
      </div>
      <div className="row-buttons">
        <label className="btn">
          Choose a .csv file
          <input
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void f.text().then(setText);
            }}
          />
        </label>
        {table && emailColumn && (
          <label className="muted">
            Addresses in{' '}
            <select className="input" value={emailColumn} onChange={(e) => setColumn(e.target.value)}>
              {table.headers.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <textarea className="input merge-text" rows={4} value={text} placeholder={'email,name,location\nana@example.com,Ana,Main Street'} onChange={(e) => setText(e.target.value)} />
      {table && !emailColumn && <div className="error-text">No column with email addresses found.</div>}
      {table && emailColumn && (
        <div className="muted">
          {count} {count === 1 ? 'person' : 'people'}
          {count > MERGE_MAX_ROWS ? ` (at most ${MERGE_MAX_ROWS})` : ''}. Columns: {table.headers.map((h) => `{{${h}}}`).join(' ')}
        </div>
      )}
      {missing.length > 0 && <div className="error-text">No column for {missing.map((m) => `{{${m}}}`).join(', ')}: it would be sent as written.</div>}
      {first && emailColumn && (
        <div className="merge-preview">
          <div className="muted">
            First message, to {first[emailColumn]}: <strong>{fillMerge(subject, first, false) || '(no subject)'}</strong>
          </div>
          <div className="merge-preview-body">{plainText(fillMerge(body, first, true)).slice(0, 800)}</div>
        </div>
      )}
      {error && <div className="error-text">{error}</div>}
      <div className="row-buttons">
        <button
          className="btn primary"
          disabled={!table || !emailColumn || !count || count > MERGE_MAX_ROWS || busy}
          onClick={() => {
            if (!table || !emailColumn) return;
            if (!confirm(`Send ${count} separate messages now?`)) return;
            setBusy(true);
            setError(null);
            onSend(table.rows, emailColumn).then(
              () => {
                setStarted(true);
                void qc.invalidateQueries({ queryKey: ['merge'] });
              },
              (err: Error) => setError(err.message),
            ).finally(() => setBusy(false));
          }}
        >
          Send {count || ''} {count === 1 ? 'message' : 'messages'}
        </button>
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
