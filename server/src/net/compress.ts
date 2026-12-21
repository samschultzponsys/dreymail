// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// API answers compressed (26.12.41): message lists, messages, folder lists and search results are
// JSON, which brotli or gzip shrinks to a fifth or less. They went out as they were, which on a
// phone or over a slow link was most of the wait. Done off the main thread by zlib, quickly
// (brotli quality 4), and only for answers big enough to gain from it.

import { promisify } from 'node:util';
import zlib from 'node:zlib';
import type { FastifyReply } from 'fastify';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
/** Smaller answers aren't worth it. */
const MIN_BYTES = 1024;
/**
 * Larger ones are mostly pictures (a message's images inlined as base64), which hardly shrink:
 * compressing them cost more time than it saved (measured: a 2 x 4 MB photo message opened 0.1 s
 * slower), so they go as they are.
 */
const MAX_BYTES = 2 * 1024 * 1024;

/** Which encoding to use for an Accept-Encoding header: brotli, else gzip, else none. */
export function pickEncoding(accept: string | string[] | undefined): 'br' | 'gzip' | null {
  const list = (Array.isArray(accept) ? accept.join(',') : (accept ?? '')).toLowerCase().split(',').map((p) => p.trim());
  const ok = (name: string) => list.some((p) => p.split(';')[0]!.trim() === name && !/;\s*q=0(\.0+)?\s*$/.test(p));
  return ok('br') ? 'br' : ok('gzip') ? 'gzip' : null;
}

/** The answer compressed for the browser, if it is JSON or text it accepts compressed; else as it was. */
export async function compressAnswer(accept: string | string[] | undefined, reply: FastifyReply, payload: unknown): Promise<unknown> {
  if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload; // streams, files: as they are
  if (reply.hasHeader('content-encoding')) return payload;
  const type = String(reply.getHeader('content-type') ?? '');
  if (!/^(application\/json|text\/(plain|html|calendar|csv))/i.test(type)) return payload;
  const body = typeof payload === 'string' ? Buffer.from(payload) : payload;
  if (body.length < MIN_BYTES || body.length > MAX_BYTES) return payload;
  const encoding = pickEncoding(accept);
  if (!encoding) return payload;
  const out =
    encoding === 'br'
      ? await brotli(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } })
      : await gzip(body, { level: 5 });
  reply.header('content-encoding', encoding);
  const vary = String(reply.getHeader('vary') ?? '');
  if (!/accept-encoding/i.test(vary)) reply.header('vary', vary ? `${vary}, Accept-Encoding` : 'Accept-Encoding');
  reply.removeHeader('content-length');
  return out;
}
