// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// What the AI assistant is doing in the background (26.12.15): a small card in the bottom corner
// for each mailbox's cleanup ("Sort existing mail"), with its progress, while it runs and once it
// has ended. Click it to open the assistant at Clean up. The work runs on the server, so it goes on
// with the assistant closed, in another app, or with DreyMail closed altogether.

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import type { ScanStatus } from '../../../shared/assistant';
import type { AccountView } from '../../../shared/types';
import { api } from '../api';

type Scan = ScanStatus & { accountId: string };

const SEEN_KEY = 'dreymail.aiActivitySeen';
/** A finished cleanup shows this long unless closed. */
const SHOW_FINISHED_MS = 6 * 3_600_000;

/** One line on how a cleanup is going or how it ended. */
export function activityText(s: Scan): { title: string; detail: string; tone: 'busy' | 'done' | 'warn' } {
  const counts = `${s.done.toLocaleString()} of ${s.total.toLocaleString()} checked · ${s.acted.toLocaleString()} sorted`;
  const problems = s.errors ? ` · ${s.errors.toLocaleString()} problem${s.errors === 1 ? '' : 's'}` : '';
  if (s.running) return { title: 'Cleaning up', detail: counts + problems, tone: 'busy' };
  if (s.stoppedAtLimit) return { title: 'Cleanup paused at the daily limit', detail: `${counts}. ${s.continuesTomorrow ? 'Goes on by itself tomorrow.' : 'Continue tomorrow, or raise the limit.'}`, tone: 'warn' };
  if (s.done < s.total) return { title: 'Cleanup stopped', detail: counts + problems, tone: s.lastError ? 'warn' : 'done' };
  return { title: 'Cleanup finished', detail: counts + problems, tone: s.errors ? 'warn' : 'done' };
}

export function AiActivity({ enabled, accounts, onOpen }: { enabled: boolean; accounts: AccountView[]; onOpen: (accountId: string) => void }) {
  const q = useQuery({
    queryKey: ['ai', 'scans'],
    queryFn: api.assistantScans,
    enabled,
    // Every 2 seconds while one runs; otherwise now and then, in case one was started elsewhere.
    refetchInterval: (query) => (query.state.data?.some((s) => s.running) ? 2_000 : 60_000),
  });
  const [seen, setSeen] = useState<Record<string, string>>(() => {
    try {
      return (JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, string>) ?? {};
    } catch {
      return {};
    }
  });
  const close = (s: Scan) => {
    const next = { ...seen, [s.accountId]: s.finishedAt ?? '' };
    setSeen(next);
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    } catch {
      /* storage off: closed for now */
    }
  };

  const shown = (q.data ?? []).filter(
    (s) => s.running || (!!s.finishedAt && seen[s.accountId] !== s.finishedAt && s.total > 0 && Date.now() - Date.parse(s.finishedAt) < SHOW_FINISHED_MS),
  );
  if (!enabled || shown.length === 0) return null;

  return (
    <div className="ai-activity" role="status" aria-live="polite">
      {shown.map((s) => {
        const account = accounts.find((a) => a.id === s.accountId);
        const t = activityText(s);
        const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
        return (
          <div key={s.accountId} className={`ai-activity-item ${t.tone}`}>
            <button className="ai-activity-main" onClick={() => onOpen(s.accountId)} title="Open the assistant's Clean up">
              <span className="ai-activity-icon">{t.tone === 'busy' ? <Sparkles size={15} /> : t.tone === 'warn' ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}</span>
              <span className="ai-activity-text">
                <span className="ai-activity-title">
                  {t.title}
                  {account ? ` · ${account.name || account.email}` : ''}
                </span>
                <span className="ai-activity-detail">{t.detail}</span>
                {s.running && (
                  <span className="ai-activity-bar">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                )}
              </span>
            </button>
            {!s.running && (
              <button className="icon-btn" onClick={() => close(s)} title="Close" aria-label="Close">
                <X size={14} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
