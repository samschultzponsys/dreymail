// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// "Check limits" for AI connections (26.12.13): reading the limits services report, what DreyMail
// suggests from them, and telling a used-up daily quota from a per-minute one.

import { describe, expect, it } from 'vitest';
import { parseDuration, probeLimits, readLimitHeaders, suggestLimits } from '../src/ai/limits.js';
import { geminiRateLimit, rateLimitError, type FetchLike } from '../src/ai/providers.js';
import { passing } from '../src/ai/engine.js';

type Res = Awaited<ReturnType<FetchLike>>;
const res = (status: number, headers: Record<string, string> = {}, body: unknown = {}): Res => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
  headers: new Headers(headers),
});
/** A fake fetch answering each URL in turn; records what was asked. */
const fake = (answers: ((url: string, body: Record<string, unknown>) => Res)[]) => {
  const calls: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
  const f: FetchLike = async (url, init) => {
    const body = init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    calls.push({ url, body, headers: init.headers });
    const next = answers[Math.min(calls.length - 1, answers.length - 1)]!;
    return next(url, body);
  };
  return { f, calls };
};

describe('rate-limit headers', () => {
  it('parses durations the way services write them', () => {
    expect(parseDuration('6m0s')).toBe(360);
    expect(parseDuration('20ms')).toBeCloseTo(0.02);
    expect(parseDuration('2m59.56s')).toBeCloseTo(179.56);
    expect(parseDuration('30')).toBe(30);
    expect(parseDuration('2026-12-14T06:00:00Z')).toBeNull();
    expect(parseDuration(undefined)).toBeNull();
  });

  it('Anthropic: requests and input tokens a minute; output tokens ignored', () => {
    const l = readLimitHeaders(
      {
        'anthropic-ratelimit-requests-limit': '50',
        'anthropic-ratelimit-requests-remaining': '49',
        'anthropic-ratelimit-requests-reset': '2026-12-14T06:00:01Z',
        'anthropic-ratelimit-input-tokens-limit': '50000',
        'anthropic-ratelimit-output-tokens-limit': '10000',
      },
      { api: 'anthropic', preset: 'anthropic' },
    );
    expect(l).toEqual({ requestsPerMinute: 50, requestsPerDay: null, tokensPerMinute: 50000 });
  });

  it('OpenAI style: the window follows from the reset time', () => {
    // 500 a minute frees one every 0.12 s.
    expect(readLimitHeaders({ 'x-ratelimit-limit-requests': '500', 'x-ratelimit-remaining-requests': '499', 'x-ratelimit-reset-requests': '120ms' }, { api: 'openai', preset: 'openai' }).requestsPerMinute).toBe(500);
    // Groq: 14,400 a day frees one every 6 s.
    const groq = readLimitHeaders(
      { 'x-ratelimit-limit-requests': '14400', 'x-ratelimit-remaining-requests': '14399', 'x-ratelimit-reset-requests': '6s', 'x-ratelimit-limit-tokens': '6000', 'x-ratelimit-reset-tokens': '10ms' },
      { api: 'openai', preset: 'custom' },
    );
    expect(groq.requestsPerDay).toBe(14400);
    expect(groq.requestsPerMinute).toBeNull();
    expect(groq.tokensPerMinute).toBe(6000);
    // Groq without a reset header: its plain requests header counts a day.
    expect(readLimitHeaders({ 'x-ratelimit-limit-requests': '1000' }, { api: 'openai', preset: 'groq' }).requestsPerDay).toBe(1000);
  });

  it('windows named in the header', () => {
    const l = readLimitHeaders({ 'x-ratelimit-limit-req-minute': '60', 'x-ratelimit-limit-requests-day': '2000', 'x-ratelimitbysize-limit-minute': '500000' }, { api: 'openai', preset: 'mistral' });
    expect(l).toEqual({ requestsPerMinute: 60, requestsPerDay: 2000, tokensPerMinute: 500000 });
  });

  it('suggests a little under what the service allows', () => {
    expect(suggestLimits({ requestsPerMinute: 50, requestsPerDay: null, tokensPerMinute: 50000 }, { local: false, knowsDaily: true })).toEqual({ dailyLimit: 5000, perMinute: 26 });
    expect(suggestLimits({ requestsPerMinute: 30, requestsPerDay: 14400, tokensPerMinute: null }, { local: false, knowsDaily: true })).toEqual({ dailyLimit: 13680, perMinute: 24 });
    expect(suggestLimits({ requestsPerMinute: null, requestsPerDay: null, tokensPerMinute: null }, { local: true, knowsDaily: false })).toEqual({ dailyLimit: 0, perMinute: 0 });
    expect(suggestLimits({ requestsPerMinute: null, requestsPerDay: null, tokensPerMinute: null }, { local: false, knowsDaily: false })).toEqual({ dailyLimit: null, perMinute: null });
  });
});

describe('Check limits', () => {
  const target = (api: 'anthropic' | 'gemini' | 'openai', baseUrl: string) => ({ api, baseUrl, model: 'm', apiKey: 'k' });

  it('Anthropic: one one-token request, then the limits it reported', async () => {
    const { f, calls } = fake([() => res(200, { 'anthropic-ratelimit-requests-limit': '50', 'anthropic-ratelimit-input-tokens-limit': '400000' })]);
    const r = await probeLimits(target('anthropic', 'https://api.anthropic.com'), 'anthropic', f);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0]!.body.max_tokens).toBe(1);
    expect(calls[0]!.headers['x-api-key']).toBe('k');
    expect(r.perMinute).toBe(50);
    expect(r.suggest).toEqual({ dailyLimit: 5000, perMinute: 40 });
    expect(r.notes.join(' ')).toMatch(/no daily cap/);
  });

  it('OpenAI style: retries with max_completion_tokens when max_tokens is refused', async () => {
    const { f, calls } = fake([() => res(400, {}, { error: { message: "Unsupported parameter: 'max_tokens'" } }), () => res(200, { 'x-ratelimit-limit-requests': '500', 'x-ratelimit-reset-requests': '120ms' })]);
    const r = await probeLimits(target('openai', 'https://api.openai.com/v1'), 'openai', f);
    expect(calls.map((c) => Object.keys(c.body).filter((k) => /max/.test(k)))).toEqual([['max_tokens'], ['max_completion_tokens']]);
    expect(r.perMinute).toBe(500);
    expect(r.suggest.perMinute).toBe(400);
  });

  it('a refused key is an error, not a report', async () => {
    const { f } = fake([() => res(401)]);
    await expect(probeLimits(target('openai', 'https://api.openai.com/v1'), 'openai', f)).rejects.toThrow(/not accepted/);
  });

  it('Gemini reports nothing ahead: no change suggested, and why', async () => {
    const { f } = fake([() => res(200)]);
    const r = await probeLimits(target('gemini', 'https://generativelanguage.googleapis.com'), 'gemini', f);
    expect(r.suggest).toEqual({ dailyLimit: null, perMinute: null });
    expect(r.notes.join(' ')).toMatch(/doesn't tell apps/);
  });

  it('a local server: no limits', async () => {
    const { f } = fake([() => res(200)]);
    const r = await probeLimits({ ...target('openai', 'http://10.0.0.2:11434/v1'), apiKey: '' }, 'ollama', f);
    expect(r.suggest).toEqual({ dailyLimit: 0, perMinute: 0 });
  });

  it('OpenRouter free models have a daily cap', async () => {
    const { f } = fake([() => res(200), () => res(200, {}, { data: { is_free_tier: true, limit_remaining: null } })]);
    const r = await probeLimits({ ...target('openai', 'https://openrouter.ai/api/v1'), model: 'some/model:free' }, 'openrouter', f);
    expect(r.perDay).toBe(50);
    expect(r.suggest).toEqual({ dailyLimit: 47, perMinute: 16 });
  });
});

describe('a used-up daily quota stops a cleanup instead of being retried', () => {
  it('Groq / OpenRouter wording', () => {
    const e = rateLimitError('Rate limit reached for model m on requests per day (RPD): Limit 14400 (429)');
    expect(e.message).toMatch(/daily limit/);
    expect(passing(e)).toBe(false);
    expect(passing(rateLimitError('Rate limit reached for requests per minute (429)'))).toBe(true);
  });

  it("Google's QuotaFailure details", () => {
    const body = JSON.stringify({
      error: {
        code: 429,
        message: 'You exceeded your current quota.',
        details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '250' }] }],
      },
    });
    const e = geminiRateLimit(429, body);
    expect(e.message).toMatch(/daily limit/);
    expect(e.message).toMatch(/250 requests a day/);
    const minute = geminiRateLimit(429, JSON.stringify({ error: { message: 'Slow down.', details: [{ violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] }] } }));
    expect(passing(minute)).toBe(true);
  });
});
