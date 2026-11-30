// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// "Show original": a message's source as the mail server has it, with a summary of who sent it
// and how SPF, DKIM and DMARC came out. For finding out why mail went astray.

import { useQuery } from '@tanstack/react-query';
import { Check, Copy, Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AuthCheck, MessageRef } from '../../../shared/types';
import { api } from '../api';
import { downloadFile, downloadLabel, type DownloadState } from '../download';
import { formatSize, refKey } from '../util';

const tone = (result: string) =>
  result === 'pass' ? 'pass' : ['fail', 'softfail', 'permerror', 'hardfail'].includes(result) ? 'fail' : 'other';

function CheckRow({ check }: { check: AuthCheck }) {
  const more = [...check.details, check.comment].filter(Boolean).join(' · ');
  return (
    <>
      <dt>{check.method.toUpperCase()}</dt>
      <dd>
        <span className={`auth-result ${tone(check.result)}`}>{check.result.toUpperCase()}</span>
        {more && <span className="auth-more">{more}</span>}
      </dd>
    </>
  );
}

export function OriginalDialog({ messageRef, onClose }: { messageRef: MessageRef; onClose: () => void }) {
  const q = useQuery({ queryKey: ['original', refKey(messageRef)], queryFn: () => api.original(messageRef), staleTime: 60_000, retry: false });
  const [copied, setCopied] = useState(false);
  const [dl, setDl] = useState<DownloadState>({ status: 'idle' });
  const d = q.data;
  const s = d?.summary;

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);

  const fileName = `${(s?.subject ?? '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 80) || 'message'}.eml`;
  const field = (label: string, value: string | null) =>
    value && (
      <>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </>
    );

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog original-dialog" role="dialog" aria-modal="true" aria-label="Original message">
        <div className="dialog-head">
          <h2>Original message</h2>
          <button className="icon-btn" onClick={onClose} title="Close">
            <X size={17} />
          </button>
        </div>
        <div className="dialog-body">
          {q.isLoading && (
            <div className="center">
              <div className="spinner" />
            </div>
          )}
          {q.error && <div className="banner error">{(q.error as Error).message}</div>}
          {s && d && (
            <>
              <dl className="original-summary">
                {field('Message ID', s.messageId)}
                {field('Created at', s.date)}
                {field('From', s.from)}
                {field('To', s.to)}
                {field('Subject', s.subject)}
                {s.checks.map((c, i) => (
                  <CheckRow key={i} check={c} />
                ))}
                <dt>Checked by</dt>
                <dd>
                  {s.authServer
                    ? `${s.authServer}${s.authFromArc ? ' (ARC results: the message was forwarded and has no Authentication-Results of its own)' : ''}`
                    : 'No Authentication-Results header: the receiving server recorded no SPF, DKIM or DMARC results.'}
                </dd>
                <dt>Size</dt>
                <dd>
                  {formatSize(d.size)} · passed through {s.hops} server{s.hops === 1 ? '' : 's'}
                </dd>
              </dl>
              {d.truncated && <div className="hint">This message is large: the first {formatSize(d.source.length)} are shown here. Download it for the whole message.</div>}
              <pre className="original-source">{d.source}</pre>
            </>
          )}
        </div>
        <div className="dialog-foot">
          {dl.status === 'error' && <span className="grow error-text">{downloadLabel(dl)}</span>}
          <button
            className="btn"
            disabled={!d}
            onClick={() =>
              void navigator.clipboard.writeText(d!.source).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy to clipboard'}
          </button>
          <button className="btn primary" disabled={!d || dl.status === 'preparing' || dl.status === 'receiving'} onClick={() => void downloadFile(api.originalDownloadUrl(messageRef), fileName, setDl)}>
            <Download size={14} /> Download original
          </button>
        </div>
      </div>
    </div>
  );
}
