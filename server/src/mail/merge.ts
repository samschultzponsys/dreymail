// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Mail merge (26.12.24): one message per row of a table, sent one after another on the server
// with progress and Stop, so a long list doesn't depend on the page staying open.

import { fillMerge, MERGE_MAX_ROWS } from '../../../shared/merge.js';
import type { ComposePayload, MergeStatus } from '../../../shared/types.js';
import type { OutgoingAttachment } from './compose.js';
import { ComposeError } from './send.js';

interface Job extends MergeStatus {
  stop: boolean;
}

export class MailMerge {
  private readonly jobs = new Map<string, Job>();
  constructor(private readonly send: (userId: string, p: ComposePayload, files: OutgoingAttachment[]) => Promise<unknown>, private readonly pause = (ms: number) => new Promise((r) => setTimeout(r, ms))) {}

  status(userId: string): MergeStatus | null {
    const j = this.jobs.get(userId);
    if (!j) return null;
    const { stop: _stop, ...s } = j;
    return { ...s, failed: [...s.failed] };
  }

  stopJob(userId: string) {
    const j = this.jobs.get(userId);
    if (j?.running) j.stop = true;
  }

  start(userId: string, payload: ComposePayload, files: OutgoingAttachment[], rows: Record<string, string>[], emailColumn: string): MergeStatus {
    if (this.jobs.get(userId)?.running) throw new ComposeError('A mail merge is already sending; wait for it or stop it');
    const valid = rows.filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((r[emailColumn] ?? '').trim()));
    if (!valid.length) throw new ComposeError(`No addresses in the column "${emailColumn}"`);
    if (valid.length > MERGE_MAX_ROWS) throw new ComposeError(`At most ${MERGE_MAX_ROWS} recipients at once`);
    const job: Job = { running: true, total: valid.length, sent: 0, failed: [], skipped: rows.length - valid.length, stop: false, startedAt: new Date().toISOString(), finishedAt: null };
    this.jobs.set(userId, job);
    void (async () => {
      try {
        for (const row of valid) {
          if (job.stop) break;
          const to = row[emailColumn]!.trim();
          const p: ComposePayload = {
            ...payload,
            to,
            cc: '',
            bcc: '',
            subject: fillMerge(payload.subject, row, false),
            html: fillMerge(payload.html, row, true),
            inReplyTo: null,
            references: [],
            replaceDraft: null,
            answering: null,
          };
          try {
            await this.send(userId, p, files);
            job.sent++;
          } catch (err) {
            job.failed.push({ to, error: (err as Error).message });
          }
          // A little apart, so the mail server doesn't take it for a flood.
          await this.pause(400);
        }
      } finally {
        job.running = false;
        job.stopped = job.stop;
        job.finishedAt = new Date().toISOString();
      }
    })();
    return this.status(userId)!;
  }
}
