// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The corner indicator for long jobs (26.12.15; every kind since 26.12.25): what each card says.

import { describe, expect, it } from 'vitest';
import { activityText, invoiceText, mergeText, suggestText } from '../src/components/AiActivity';

const scan = (over: object) => ({ accountId: 'a', running: false, total: 5000, done: 0, acted: 0, errors: 0, lastError: null, startedAt: null, finishedAt: null, ...over });

describe('AI activity card', () => {
  it('running, finished, stopped, paused at the limit', () => {
    expect(activityText(scan({ running: true, done: 340, acted: 120 }))).toEqual({ title: 'Cleaning up', detail: '340 of 5,000 checked · 120 sorted', tone: 'busy' });
    expect(activityText(scan({ done: 5000, acted: 900 })).title).toBe('Cleanup finished');
    expect(activityText(scan({ done: 5000, acted: 900, errors: 3 }))).toMatchObject({ detail: '5,000 of 5,000 checked · 900 sorted · 3 problems', tone: 'warn' });
    expect(activityText(scan({ done: 40 })).title).toBe('Cleanup stopped');
    expect(activityText(scan({ done: 500, stoppedAtLimit: true }))).toMatchObject({ title: 'Cleanup paused at the daily limit', tone: 'warn' });
  });

  it('rule suggestions: reading, asking the AI, done, failed', () => {
    const sg = (over: object) => ({ accountId: 'a', running: true, phase: 'reading' as const, read: 0, total: 1000, patterns: 0, asked: 0, requests: 0, suggested: null, note: null, error: null, finishedAt: null, ...over });
    expect(suggestText(sg({ read: 500 }))).toMatchObject({ title: 'Suggesting rules', detail: 'Reading 500 of 1,000 messages', pct: 25 });
    expect(suggestText(sg({ phase: 'thinking', read: 1000, patterns: 2783, asked: 6, requests: 52 }))).toMatchObject({ detail: 'AI request 7 of 52 · 2,783 kinds of mail', pct: 56 });
    expect(suggestText(sg({ running: false, phase: null, suggested: 12, finishedAt: 'x' })).title).toBe('12 rules suggested');
    expect(suggestText(sg({ running: false, phase: null, error: 'The AI ran out of room', finishedAt: 'x' }))).toMatchObject({ title: 'Suggesting rules failed', tone: 'warn' });
  });

  it('invoices and mail merge', () => {
    expect(invoiceText({ running: true, looked: 50, total: 200, candidates: 9, read: 4, found: 3, error: null, finishedAt: null })).toMatchObject({ title: 'Reading invoices', detail: '50 of 200 looked at · 3 invoices found', pct: 25 });
    const m = { running: true, total: 40, sent: 9, failed: [{ to: 'x@y.example', error: 'no' }], skipped: 0, startedAt: 'x', finishedAt: null };
    expect(mergeText(m)).toMatchObject({ title: 'Mail merge sending', detail: '9 of 40 sent · 1 failed', pct: 25 });
    expect(mergeText({ ...m, running: false, stopped: true })).toMatchObject({ title: 'Mail merge stopped', tone: 'warn' });
  });
});
