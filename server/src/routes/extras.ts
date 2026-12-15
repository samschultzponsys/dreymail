// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The API of 26.12.23's additions: asking your mail, summaries, daily digests, invoices, AI usage
// per feature, and reply templates (filled in by the AI on request).

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AiFeatures } from '../ai/features.js';
import { invoicesCsv } from '../ai/features.js';
import type { AssistantEngine } from '../ai/engine.js';
import { AiError } from '../ai/providers.js';
import type { AssistantStore } from '../ai/store.js';
import type { Store } from '../db.js';
import type { Templates } from '../templates.js';

const refSchema = z.object({ accountId: z.string().min(1).max(100), folder: z.string().min(1).max(1000), uid: z.number().int().positive(), uidValidity: z.string().min(1).max(40) });

export function registerExtraRoutes(app: FastifyInstance, deps: { store: Store; ai: AssistantStore; engine: AssistantEngine; features: AiFeatures; templates: Templates }) {
  const { store, ai, engine, features, templates } = deps;
  const bad = (reply: FastifyReply, error: string, code = 400) => reply.code(code).send({ error });
  const owns = (userId: string, accountId: string) => store.listAccounts(userId).some((a) => a.id === accountId);
  /** The signed-in user, if they may use the AI and accepted its notice (else answers). */
  const aiUser = (req: FastifyRequest, reply: FastifyReply) => {
    const user = req.user!;
    if (!engine.allowed(user)) {
      void bad(reply, "Your role doesn't include the AI assistant", 403);
      return null;
    }
    if (!ai.acceptedTerms(user.id)) {
      void bad(reply, 'Please read and accept the AI assistant notice first (open the AI assistant)', 409);
      return null;
    }
    return user;
  };
  const failed = (reply: FastifyReply, err: unknown) => bad(reply, (err as Error).message, err instanceof AiError ? 400 : 502);

  // ---- ask, summarize ----------------------------------------------------------------------------

  app.post('/api/assistant/ask', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    const body = z.object({ question: z.string().trim().min(3).max(1000), accountId: z.string().max(100).optional() }).safeParse(req.body);
    if (!body.success) return bad(reply, 'Ask a question');
    if (body.data.accountId && !owns(user.id, body.data.accountId)) return bad(reply, 'Mailbox not found', 404);
    try {
      return await features.ask(user.id, body.data.question, body.data.accountId);
    } catch (err) {
      return failed(reply, err);
    }
  });

  app.post('/api/assistant/summarize', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    const body = z.object({ refs: z.array(refSchema).min(1).max(30) }).safeParse(req.body);
    if (!body.success) return bad(reply, 'Invalid request');
    if (body.data.refs.some((r) => !owns(user.id, r.accountId))) return bad(reply, 'Mailbox not found', 404);
    try {
      return await features.summarize(user.id, body.data.refs);
    } catch (err) {
      return failed(reply, err);
    }
  });

  // ---- daily digest ------------------------------------------------------------------------------

  type P = { Params: { accountId: string } };
  app.get<P>('/api/assistant/mailbox/:accountId/digest', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    if (!owns(user.id, req.params.accountId)) return bad(reply, 'Mailbox not found', 404);
    return ai.digest(user.id, req.params.accountId);
  });
  app.put<P>('/api/assistant/mailbox/:accountId/digest', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    if (!owns(user.id, req.params.accountId)) return bad(reply, 'Mailbox not found', 404);
    const body = z.object({ hour: z.number().int().min(-1).max(23), timeZone: z.string().min(1).max(64) }).safeParse(req.body);
    if (!body.success) return bad(reply, 'Invalid request');
    try {
      new Intl.DateTimeFormat('en', { timeZone: body.data.timeZone });
    } catch {
      return bad(reply, 'Unknown time zone');
    }
    ai.setDigest(user.id, req.params.accountId, body.data.hour, body.data.timeZone);
    return ai.digest(user.id, req.params.accountId);
  });
  app.post<P>('/api/assistant/mailbox/:accountId/digest/now', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    if (!owns(user.id, req.params.accountId)) return bad(reply, 'Mailbox not found', 404);
    try {
      return await features.digest(user.id, req.params.accountId);
    } catch (err) {
      return failed(reply, err);
    }
  });

  // ---- invoices ----------------------------------------------------------------------------------

  app.get('/api/assistant/invoices', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    return { invoices: ai.invoices(user.id), status: features.invoiceStatus(user.id) };
  });
  app.get('/api/assistant/invoices.csv', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    const names = new Map(store.listAccounts(user.id).map((a) => [a.id, a.name]));
    reply.header('content-type', 'text/csv; charset=utf-8');
    reply.header('content-disposition', `attachment; filename="invoices-${new Date().toISOString().slice(0, 10)}.csv"`);
    return '﻿' + invoicesCsv(ai.invoices(user.id), (id) => names.get(id) ?? '');
  });
  app.post('/api/assistant/invoices/scan', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    const body = z.object({ accountId: z.string().min(1).max(100), folder: z.string().min(1).max(1000), limit: z.number().int().min(50).max(10_000) }).safeParse(req.body);
    if (!body.success) return bad(reply, 'Invalid request');
    if (!owns(user.id, body.data.accountId)) return bad(reply, 'Mailbox not found', 404);
    try {
      return features.startInvoices(user.id, body.data.accountId, body.data.folder, body.data.limit);
    } catch (err) {
      return failed(reply, err);
    }
  });
  app.post('/api/assistant/invoices/stop', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    features.stopInvoices(user.id);
    return features.invoiceStatus(user.id);
  });
  app.patch<{ Params: { id: string } }>('/api/assistant/invoices/:id', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    const body = z
      .object({
        vendor: z.string().max(200),
        number: z.string().max(100),
        amount: z.number().nullable(),
        currency: z.string().max(10),
        issued: z.string().max(10),
        due: z.string().max(10),
        location: z.string().max(200),
        kind: z.enum(['invoice', 'receipt', 'statement', 'bill', 'credit', 'other']),
      })
      .partial()
      .safeParse(req.body);
    if (!body.success) return bad(reply, 'Invalid request');
    ai.updateInvoice(user.id, Number(req.params.id), body.data);
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>('/api/assistant/invoices/:id', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    ai.deleteInvoice(user.id, Number(req.params.id));
    return { ok: true };
  });

  // ---- usage ---------------------------------------------------------------------------------------

  /** AI requests per connection, day and feature, the last 30 days (the user's own and shared connections). */
  app.get('/api/assistant/usage', async (req, reply) => {
    const user = req.user!;
    if (!engine.allowed(user)) return bad(reply, "Your role doesn't include the AI assistant", 403);
    const conns = ai.listConnections(user.id, true);
    return { connections: conns.map((c) => ({ id: c.id, name: c.name, dailyLimit: c.dailyLimit })), rows: ai.usage(conns.map((c) => c.id), 30) };
  });

  // ---- templates -------------------------------------------------------------------------------

  const templateSchema = z.object({ name: z.string().trim().min(1).max(100), subject: z.string().trim().max(300).default(''), body: z.string().max(20_000), shared: z.boolean().default(false) });
  app.get('/api/templates', async (req) => templates.list(req.user!.id));
  app.post('/api/templates', async (req, reply) => {
    const body = templateSchema.safeParse(req.body);
    if (!body.success) return bad(reply, 'A template needs a name');
    templates.save(req.user!.id, null, body.data);
    return templates.list(req.user!.id);
  });
  app.put<{ Params: { id: string } }>('/api/templates/:id', async (req, reply) => {
    const body = templateSchema.safeParse(req.body);
    if (!body.success) return bad(reply, 'A template needs a name');
    if (!templates.save(req.user!.id, req.params.id, body.data)) return bad(reply, 'Only its owner can change a template', 404);
    return templates.list(req.user!.id);
  });
  app.delete<{ Params: { id: string } }>('/api/templates/:id', async (req, reply) => {
    if (!templates.delete(req.user!.id, req.params.id)) return bad(reply, 'Only its owner can delete a template', 404);
    return templates.list(req.user!.id);
  });
  /** A template's [blanks] filled in by the AI from the message being answered. */
  app.post('/api/templates/fill', async (req, reply) => {
    const user = aiUser(req, reply);
    if (!user) return reply;
    const body = z.object({ accountId: z.string().min(1).max(100), body: z.string().min(1).max(20_000), ref: refSchema.nullable().default(null), note: z.string().max(2000).default('') }).safeParse(req.body);
    if (!body.success) return bad(reply, 'Invalid request');
    if (!owns(user.id, body.data.accountId) || (body.data.ref && !owns(user.id, body.data.ref.accountId))) return bad(reply, 'Mailbox not found', 404);
    try {
      return { text: await features.fillTemplate(user.id, body.data.accountId, body.data.body, body.data.ref, body.data.note) };
    } catch (err) {
      return failed(reply, err);
    }
  });
}
