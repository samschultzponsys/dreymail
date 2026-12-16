// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-12-16: the cleanup's AI sort has a card too; so does every background job.

// What is running in the background (26.12.15; every long job since 26.12.25): a small card in the
// bottom corner for each job, with its progress, while it runs and once it has ended: a mailbox's
// cleanup ("Sort existing mail"), rules being suggested from your mail, invoices being read, and a
// mail merge sending. Click one to open where it was started. The work runs on the server, so it
// goes on with its window closed, in another app, or with DreyMail closed altogether.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Sparkles, Square, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AiSortActivity, InvoiceScanStatus, MailSuggestActivity, ScanStatus } from '../../../shared/assistant';
import type { AccountView, MergeStatus } from '../../../shared/types';
import { api, request } from '../api';
import { JOBS_EVENT } from '../jobs';

type Scan = ScanStatus & { accountId: string };

const SEEN_KEY = 'dreymail.aiActivitySeen';
/** A finished job shows this long unless closed. */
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

/** How rules are being suggested from a mailbox's mail, or how that ended. */
export function suggestText(s: MailSuggestActivity): { title: string; detail: string; tone: 'busy' | 'done' | 'warn'; pct: number } {
  if (s.running) {
    const reading = s.phase === 'reading';
    return {
      title: 'Suggesting rules',
      detail: reading ? `Reading ${s.read.toLocaleString()} of ${s.total.toLocaleString()} messages` : `AI request ${Math.min(s.asked + 1, s.requests)} of ${s.requests} · ${s.patterns.toLocaleString()} kinds of mail`,
      tone: 'busy',
      pct: reading ? (s.total ? Math.round((s.read / s.total) * 50) : 0) : 50 + (s.requests ? Math.round((s.asked / s.requests) * 50) : 0),
    };
  }
  if (s.error && !s.suggested) return { title: 'Suggesting rules failed', detail: s.error, tone: 'warn', pct: 100 };
  const n = s.suggested ?? 0;
  return { title: n ? `${n} rule${n === 1 ? '' : 's'} suggested` : 'No rules suggested', detail: n ? 'Click to look them over and accept the ones you want' : 'No groups stood out; try a hint, or more messages', tone: 'done', pct: 100 };
}

/** How an AI sort (no rules, 26.12.31) is going, or how it ended. */
export function aiSortText(s: AiSortActivity): { title: string; detail: string; tone: 'busy' | 'done' | 'warn'; pct: number } {
  const made = s.created.length ? ` · ${s.created.length} new folder${s.created.length === 1 ? '' : 's'}` : '';
  const problems = s.errors ? ` · ${s.errors.toLocaleString()} problem${s.errors === 1 ? '' : 's'}` : '';
  const counts = `${s.done.toLocaleString()} of ${s.total.toLocaleString()} looked at · ${s.moved.toLocaleString()} moved${made}${problems}`;
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
  if (s.running && s.phase === 'suggesting') return { title: 'AI sort: suggesting rules', detail: `${s.moved.toLocaleString()} moved; working out rules and their order`, tone: 'busy', pct: 100 };
  if (s.running) return { title: 'AI sorting', detail: counts, tone: 'busy', pct };
  if (s.stoppedAtLimit) return { title: 'AI sort paused at the daily limit', detail: `${counts}. ${s.continuesTomorrow ? 'Goes on by itself tomorrow.' : 'Continue tomorrow, or raise the limit.'}`, tone: 'warn', pct };
  const n = s.suggested ?? 0;
  if (s.canContinue) return { title: 'AI sort stopped', detail: counts, tone: s.lastError ? 'warn' : 'done', pct };
  return { title: 'AI sort finished', detail: n ? `${counts} · ${n} rule${n === 1 ? '' : 's'} suggested` : counts, tone: s.errors ? 'warn' : 'done', pct };
}

export function invoiceText(s: InvoiceScanStatus): { title: string; detail: string; tone: 'busy' | 'done' | 'warn'; pct: number } {
  const detail = `${s.looked.toLocaleString()} of ${s.total.toLocaleString()} looked at · ${s.found.toLocaleString()} invoice${s.found === 1 ? '' : 's'} found`;
  if (s.running) return { title: 'Reading invoices', detail, tone: 'busy', pct: s.total ? Math.round((s.looked / s.total) * 100) : 0 };
  if (s.error) return { title: 'Reading invoices stopped', detail: s.error, tone: 'warn', pct: 100 };
  return { title: 'Invoices read', detail, tone: 'done', pct: 100 };
}

export function mergeText(s: MergeStatus): { title: string; detail: string; tone: 'busy' | 'done' | 'warn'; pct: number } {
  const failed = s.failed.length ? ` · ${s.failed.length} failed` : '';
  const detail = `${s.sent.toLocaleString()} of ${s.total.toLocaleString()} sent${failed}`;
  const pct = s.total ? Math.round(((s.sent + s.failed.length) / s.total) * 100) : 0;
  if (s.running) return { title: 'Mail merge sending', detail, tone: 'busy', pct };
  return { title: s.stopped ? 'Mail merge stopped' : 'Mail merge sent', detail, tone: s.failed.length ? 'warn' : 'done', pct };
}

/** A request run as a background job (26.12.32), as the server lists it. */
interface JobView {
  id: string;
  label: string;
  where: { accountId?: string; tab?: string } | null;
  running: boolean;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
}

/** Jobs worth a card: running for over a second, or finished after taking 4 seconds or more. */
export function jobCardShown(j: JobView, now = Date.now()): boolean {
  if (j.running) return now - Date.parse(j.startedAt) > 1000;
  if (!j.finishedAt) return false;
  return Date.parse(j.finishedAt) - Date.parse(j.startedAt) >= 4000 && now - Date.parse(j.finishedAt) < 10 * 60_000;
}

interface Card {
  key: string;
  /** When it ended ('' while running): closing a card hides that ending only. */
  finishedAt: string | null;
  running: boolean;
  title: string;
  detail: string;
  tone: 'busy' | 'done' | 'warn';
  pct: number;
  open?: () => void;
  openTitle?: string;
  stop?: () => void;
}

/** Ended recently and not closed. */
const recent = (finishedAt: string | null | undefined) => !!finishedAt && Date.now() - Date.parse(finishedAt) < SHOW_FINISHED_MS;

export function AiActivity({
  ai,
  accounts,
  onOpen,
}: {
  /** May use the AI assistant (its jobs are asked about only then). */
  ai: boolean;
  accounts: AccountView[];
  onOpen: (accountId: string, tab: 'setup' | 'test' | 'history' | 'learning' | 'cleanup' | 'ask' | 'rules' | 'invoices') => void;
}) {
  const qc = useQueryClient();
  const busy = (data: unknown) => (Array.isArray(data) ? data.some((s: { running?: boolean }) => s.running) : !!(data as { running?: boolean } | null)?.running);
  // Every 2 seconds while one runs; otherwise now and then, in case one was started elsewhere.
  const every = (q: { state: { data: unknown } }) => (busy(q.state.data) ? 2_000 : 60_000);
  const scans = useQuery({ queryKey: ['ai', 'scans'], queryFn: api.assistantScans, enabled: ai, refetchInterval: every });
  const aiSorts = useQuery({ queryKey: ['ai', 'aisorts'], queryFn: api.aiSorts, enabled: ai, refetchInterval: every });
  const suggests = useQuery({ queryKey: ['ai', 'suggests'], queryFn: api.assistantSuggests, enabled: ai, refetchInterval: every });
  const invoices = useQuery({ queryKey: ['ai', 'invoice-status'], queryFn: api.invoiceStatus, enabled: ai, refetchInterval: every });
  const jobs = useQuery({ queryKey: ['jobs'], queryFn: () => request<JobView[]>('GET', '/api/jobs'), refetchInterval: every });
  useEffect(() => {
    const again = () => void qc.invalidateQueries({ queryKey: ['jobs'] });
    window.addEventListener(JOBS_EVENT, again);
    return () => window.removeEventListener(JOBS_EVENT, again);
  }, [qc]);
  const merge = useQuery({ queryKey: ['merge', 'activity'], queryFn: async () => (await api.mergeStatus()).status, refetchInterval: every });
  const [seen, setSeen] = useState<Record<string, string>>(() => {
    try {
      return (JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, string>) ?? {};
    } catch {
      return {};
    }
  });
  const close = (c: Card) => {
    const next = { ...seen, [c.key]: c.finishedAt ?? '' };
    setSeen(next);
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    } catch {
      /* storage off: closed for now */
    }
  };
  const name = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    return a ? ` · ${a.name || a.email}` : '';
  };

  const cards: Card[] = [];
  for (const s of scans.data ?? []) {
    if (!(s.running || (recent(s.finishedAt) && s.total > 0))) continue;
    const t = activityText(s);
    // Older versions kept the closed cleanups by mailbox id alone.
    if (!s.running && seen[s.accountId] === s.finishedAt) continue;
    cards.push({ key: `scan:${s.accountId}`, finishedAt: s.finishedAt, running: s.running, ...t, pct: s.total ? Math.round((s.done / s.total) * 100) : 0, title: t.title + name(s.accountId), open: () => onOpen(s.accountId, 'cleanup'), openTitle: "Open the assistant's Clean up" });
  }
  for (const s of suggests.data ?? []) {
    if (!(s.running || recent(s.finishedAt))) continue;
    const t = suggestText(s);
    cards.push({
      key: `suggest:${s.accountId}`,
      finishedAt: s.finishedAt,
      running: s.running,
      ...t,
      title: t.title + name(s.accountId),
      open: () => onOpen(s.accountId, 'cleanup'),
      openTitle: 'Open the suggestions (Clean up)',
      stop: () => void api.assistantStopMailSuggest(s.accountId).then(() => qc.invalidateQueries({ queryKey: ['ai', 'suggests'] })),
    });
  }
  for (const s of aiSorts.data ?? []) {
    if (!(s.running || (recent(s.finishedAt) && s.total > 0))) continue;
    const t = aiSortText(s);
    cards.push({
      key: `aisort:${s.accountId}`,
      finishedAt: s.finishedAt,
      running: s.running,
      ...t,
      title: t.title + name(s.accountId),
      open: () => onOpen(s.accountId, 'cleanup'),
      openTitle: "Open the assistant's Clean up",
      stop: () => void api.aiSortStop(s.accountId).then(() => qc.invalidateQueries({ queryKey: ['ai', 'aisorts'] })),
    });
  }
  for (const j of jobs.data ?? []) {
    if (!jobCardShown(j)) continue;
    const where = j.where;
    cards.push({
      key: `job:${j.id}`,
      finishedAt: j.finishedAt,
      running: j.running,
      title: j.running ? `${j.label}…` : j.error ? `${j.label}: failed` : `${j.label}: done`,
      detail: j.running ? 'Working on the server; you can go on using DreyMail' : j.error ?? (where?.accountId ? 'Click to see the result' : 'Finished'),
      tone: j.running ? 'busy' : j.error ? 'warn' : 'done',
      pct: j.running ? 50 : 100,
      ...(where?.accountId ? { open: () => onOpen(where.accountId!, (where.tab ?? 'setup') as Parameters<typeof onOpen>[1]), openTitle: 'Open where it was started' } : {}),
    });
  }
  const inv = invoices.data;
  if (inv && (inv.running || (recent(inv.finishedAt) && inv.total > 0)) && accounts[0]) {
    cards.push({ key: 'invoices', finishedAt: inv.finishedAt, running: inv.running, ...invoiceText(inv), open: () => onOpen(accounts[0]!.id, 'invoices'), openTitle: 'Open Invoices', stop: () => void api.invoiceStop().then(() => qc.invalidateQueries({ queryKey: ['ai', 'invoice-status'] })) });
  }
  const m = merge.data;
  if (m && (m.running || recent(m.finishedAt))) {
    cards.push({ key: 'merge', finishedAt: m.finishedAt ?? null, running: m.running, ...mergeText(m), stop: () => void api.mergeStop().then(() => qc.invalidateQueries({ queryKey: ['merge'] })) });
  }
  const shown = cards.filter((c) => c.running || seen[c.key] !== c.finishedAt);
  if (shown.length === 0) return null;

  return (
    <div className="ai-activity" role="status" aria-live="polite">
      {shown.map((c) => (
        <div key={c.key} className={`ai-activity-item ${c.tone}`}>
          <button className="ai-activity-main" onClick={c.open} disabled={!c.open} title={c.openTitle}>
            <span className="ai-activity-icon">{c.tone === 'busy' ? <Sparkles size={15} /> : c.tone === 'warn' ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}</span>
            <span className="ai-activity-text">
              <span className="ai-activity-title">{c.title}</span>
              <span className="ai-activity-detail">{c.detail}</span>
              {c.running && (
                <span className="ai-activity-bar">
                  <span style={{ width: `${c.pct}%` }} />
                </span>
              )}
            </span>
          </button>
          {c.running && c.stop && (
            <button className="icon-btn" onClick={c.stop} title="Stop" aria-label="Stop">
              <Square size={13} />
            </button>
          )}
          {!c.running && (
            <button className="icon-btn" onClick={() => close(c)} title="Close" aria-label="Close">
              <X size={14} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
