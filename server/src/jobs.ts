// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Background jobs (26.12.32). A request that can take a while (the assistant asking the AI about
// many messages, reading 5,000 senders, testing a connection) is handed to the server to run on
// its own: the app gets a job number at once and asks how it's going with short requests. Before,
// each such request held one of the browser's few connections to DreyMail (about six) for as long
// as it took; with a few of them and the live-updates connection, the app's "is DreyMail there?"
// check queued behind them, gave up, and the app showed itself offline until they finished.
//
// A job runs the same API request inside the server (Fastify's inject), as the same signed-in
// user (their session cookie), so it does exactly what the request would have, with the same
// checks. Jobs live in memory: finished ones are kept 30 minutes for their result.

import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

export interface JobView {
  id: string;
  label: string;
  /** Where in the app it was started, to go back to (the assistant's mailbox and tab). */
  where: { accountId?: string; tab?: string } | null;
  running: boolean;
  startedAt: string;
  finishedAt: string | null;
  /** The answer's HTTP status once finished. */
  status: number | null;
  error: string | null;
}

interface Job extends JobView {
  userId: string;
  result: unknown;
}

const KEEP_MS = 30 * 60_000;
const MAX_PER_USER = 50;

export class Jobs {
  private readonly jobs = new Map<string, Job>();

  start(userId: string, label: string, where: JobView['where'], run: () => Promise<{ status: number; body: unknown }>): JobView {
    this.sweep();
    const mine = [...this.jobs.values()].filter((j) => j.userId === userId);
    if (mine.filter((j) => j.running).length >= 20) throw new Error('Too many jobs running at once; wait for some to finish');
    // Oldest finished ones go first when a user has many.
    for (const j of mine.filter((x) => !x.running).slice(0, Math.max(0, mine.length - MAX_PER_USER + 1))) this.jobs.delete(j.id);
    const job: Job = { id: crypto.randomUUID(), userId, label: label.slice(0, 120), where, running: true, startedAt: new Date().toISOString(), finishedAt: null, status: null, error: null, result: null };
    this.jobs.set(job.id, job);
    void run()
      .then(({ status, body }) => {
        job.status = status;
        job.result = body;
        if (status >= 400) job.error = (body as { error?: string } | null)?.error ?? `Failed (${status})`;
      })
      .catch((err: Error) => {
        job.status = 500;
        job.error = err.message || 'Failed';
      })
      .finally(() => {
        job.running = false;
        job.finishedAt = new Date().toISOString();
      });
    return this.view(job);
  }

  get(userId: string, id: string): (JobView & { result: unknown }) | null {
    const j = this.jobs.get(id);
    return j && j.userId === userId ? { ...this.view(j), result: j.running ? null : j.result } : null;
  }

  list(userId: string): JobView[] {
    this.sweep();
    return [...this.jobs.values()].filter((j) => j.userId === userId).map((j) => this.view(j));
  }

  dismiss(userId: string, id: string) {
    const j = this.jobs.get(id);
    if (j && j.userId === userId && !j.running) this.jobs.delete(id);
  }

  private view(j: Job): JobView {
    return { id: j.id, label: j.label, where: j.where, running: j.running, startedAt: j.startedAt, finishedAt: j.finishedAt, status: j.status, error: j.error };
  }

  private sweep() {
    const now = Date.now();
    for (const [id, j] of this.jobs) if (!j.running && j.finishedAt && now - Date.parse(j.finishedAt) > KEEP_MS) this.jobs.delete(id);
  }
}

const startSchema = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'DELETE']),
  url: z.string().min(5).max(4000),
  body: z.unknown().optional(),
  label: z.string().max(200).default('Working'),
  where: z.object({ accountId: z.string().max(100).optional(), tab: z.string().max(40).optional() }).nullable().default(null),
});

/** Any API request of the signed-in user, run as a job (not the jobs API itself). */
export function registerJobRoutes(app: FastifyInstance, jobs: Jobs) {
  app.post('/api/jobs', async (req, reply) => {
    const body = startSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Invalid request' });
    const { method, url, label, where } = body.data;
    const path = url.split('?')[0]!;
    if (!path.startsWith('/api/') || path.startsWith('/api/jobs') || path.includes('..') || /[\r\n]/.test(url)) return reply.code(400).send({ error: 'Not a request that can run as a job' });
    const payload = body.data.body;
    const headers: Record<string, string> = { 'x-dreymail': '1', cookie: req.headers.cookie ?? '' };
    if (payload !== undefined) headers['content-type'] = 'application/json';
    const ua = req.headers['user-agent'];
    if (ua) headers['user-agent'] = ua;
    try {
      return jobs.start(req.user!.id, label, where, async () => {
        const res = await app.inject({ method, url, headers, remoteAddress: req.ip, ...(payload !== undefined ? { payload: JSON.stringify(payload) } : {}) });
        let parsed: unknown = null;
        try {
          parsed = res.body ? JSON.parse(res.body) : null;
        } catch {
          parsed = { error: res.body.slice(0, 300) };
        }
        return { status: res.statusCode, body: parsed };
      });
    } catch (err) {
      return reply.code(429).send({ error: (err as Error).message });
    }
  });
  app.get('/api/jobs', async (req) => jobs.list(req.user!.id));
  app.get<{ Params: { id: string } }>('/api/jobs/:id', async (req, reply) => {
    const j = jobs.get(req.user!.id, req.params.id);
    return j ?? reply.code(404).send({ error: 'That job is gone (finished over half an hour ago, or the server restarted)' });
  });
  app.delete<{ Params: { id: string } }>('/api/jobs/:id', async (req) => {
    jobs.dismiss(req.user!.id, req.params.id);
    return { ok: true };
  });
}
