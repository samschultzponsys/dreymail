// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AiClient, OUT_OF_ROOM } from '../src/ai/providers.js';

const target = { api: 'anthropic' as const, baseUrl: 'https://api.anthropic.com', model: 'claude-x', apiKey: 'k' };
const schema = z.object({ suggestions: z.array(z.object({ name: z.string() })) });

function answer(text: string, stop_reason: string) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body) as Record<string, unknown>);
    const body = { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-x', content: [{ type: 'text', text }], stop_reason, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 7 } };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return sent;
}

describe('Anthropic answers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says an answer cut off at max_tokens ran out of room, not that it could not reach Anthropic', async () => {
    answer('{"suggestions":[{"name":"Downtown store', 'max_tokens');
    await expect(new AiClient().askJson(target, { system: 's', user: 'u', schema })).rejects.toThrow(OUT_OF_ROOM);
  });

  it('reads a complete answer and sends the JSON schema', async () => {
    const sent = answer('{"suggestions":[{"name":"Downtown"}]}', 'end_turn');
    const res = await new AiClient().askJson(target, { system: 's', user: 'u', schema, maxTokens: 100 });
    expect(res.data.suggestions[0]!.name).toBe('Downtown');
    expect(res.usage).toEqual({ inputTokens: 5, outputTokens: 7 });
    expect((sent[0]!.output_config as { format: { type: string; schema: unknown } }).format.type).toBe('json_schema');
  });

  it('calls invalid JSON invalid, with a refusal reported as such', async () => {
    answer('{"suggestions":[{"name":"Down', 'end_turn');
    await expect(new AiClient().askJson(target, { system: 's', user: 'u', schema })).rejects.toThrow(/not valid JSON|did not answer with JSON/);
    answer('', 'refusal');
    await expect(new AiClient().askJson(target, { system: 's', user: 'u', schema })).rejects.toThrow(/declined/);
  });
});
