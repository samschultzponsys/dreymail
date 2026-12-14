// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// "Check limits" for an AI connection (26.12.13): one tiny request (a one-token answer) to the AI
// service, then the rate-limit headers it answers with are read, so the connection's daily limit
// and pace can be set to what the key and model really allow instead of a guess.
//
// What services say differs:
// - Anthropic: requests and input tokens a minute (anthropic-ratelimit-*); no daily cap.
// - OpenAI, Groq, xAI, Mistral and most OpenAI-style servers: x-ratelimit-limit-* headers. Some
//   name the window (…-minute, …-day); otherwise the window follows from the reset time (a bucket
//   of N requests that refills in W seconds frees one about every W/N seconds).
// - OpenRouter: also its key endpoint; models ending in ":free" have a daily cap.
// - Google Gemini: nothing ahead of time; a 429 says which quota ran out (see providers.ts).
// - Local servers: no limits other than their speed.

import { presetFor, type AiLimitReport } from '../../../shared/aiProviders.js';
import { AiError, type AiTarget, type FetchLike } from './providers.js';

/** About how many input tokens one message takes with a few rules (for a tokens-a-minute limit). */
const TOKENS_PER_REQUEST = 1_500;
/** For a service without a daily cap: enough for a big cleanup in a day. */
const NO_CAP_DAILY = 5_000;

const trimSlash = (u: string) => u.replace(/\/+$/, '');

/** "6m0s", "1.5s", "20ms", "1h2m", "30" (seconds) → seconds; null if it isn't a duration (a timestamp, say). */
export function parseDuration(v: string | undefined): number | null {
  if (!v) return null;
  const s = v.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (!/^(\d+(\.\d+)?(ms|d|h|m|s))+$/.test(s)) return null;
  const unit: Record<string, number> = { ms: 0.001, d: 86_400, h: 3_600, m: 60, s: 1 };
  let total = 0;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)(ms|d|h|m|s)/g)) total += Number(m[1]) * unit[m[2]!]!;
  return total;
}

export interface HeaderLimits {
  requestsPerMinute: number | null;
  requestsPerDay: number | null;
  tokensPerMinute: number | null;
}

/** The limits in a response's rate-limit headers (names lowercased). */
export function readLimitHeaders(h: Record<string, string>, opts: { api: string; preset: string }): HeaderLimits {
  const out: HeaderLimits = { requestsPerMinute: null, requestsPerDay: null, tokensPerMinute: null };
  const keep = (field: keyof HeaderLimits, n: number) => {
    const v = Math.floor(n);
    if (v > 0) out[field] = out[field] === null ? v : Math.min(out[field]!, v);
  };
  for (const [key, value] of Object.entries(h)) {
    if (!/ratelimit/.test(key) || /remaining|reset|policy/.test(key)) continue;
    if (!/limit/.test(key.replace('ratelimit', ''))) continue;
    if (/output/.test(key)) continue; // a one-word answer is far below any output limit
    const n = Number(/^\s*(\d+(?:\.\d+)?)/.exec(value)?.[1]);
    if (!Number.isFinite(n) || n <= 0) continue;
    const tokens = /token|bysize/.test(key);
    // The window: named in the header, given as w=… in the value, or worked out from the reset time.
    let window: number | null = /day|daily|rpd/.test(key) ? 86_400 : /month/.test(key) ? 2_592_000 : /hour/.test(key) ? 3_600 : /minute|rpm|tpm/.test(key) ? 60 : null;
    const w = /w=(\d+)/.exec(value);
    if (window === null && w) window = Number(w[1]);
    if (window === null && opts.api === 'anthropic') window = 60;
    if (window === null) {
      // The matching headers: the last "limit" in the name ("x-ratelimit-limit-requests" → "x-ratelimit-reset-requests").
      const reset = parseDuration(h[key.replace(/limit(?!.*limit)/, 'reset')]);
      const remaining = Number(h[key.replace(/limit(?!.*limit)/, 'remaining')]);
      const used = Number.isFinite(remaining) && remaining < n ? n - remaining : 1;
      if (reset !== null && reset > 0) {
        const guess = (reset * n) / Math.max(1, used);
        window = guess < 1_800 ? 60 : guess >= 6 * 3_600 ? 86_400 : 3_600;
      }
    }
    // Groq's plain requests header counts a day; everyone else's a minute.
    if (window === null) window = opts.preset === 'groq' && !tokens ? 86_400 : 60;
    if (tokens) {
      if (window <= 3_600) keep('tokensPerMinute', (n * 60) / window);
    } else if (window <= 3_600) keep('requestsPerMinute', (n * 60) / window);
    else keep('requestsPerDay', (n * 86_400) / window);
  }
  return out;
}

/** What to suggest from what was found. */
export function suggestLimits(found: HeaderLimits, opts: { local: boolean; knowsDaily: boolean }): AiLimitReport['suggest'] {
  let perMinute: number | null = null;
  if (found.requestsPerMinute) perMinute = Math.max(1, Math.floor(found.requestsPerMinute * 0.8));
  if (found.tokensPerMinute) {
    const byTokens = Math.max(1, Math.floor((found.tokensPerMinute * 0.8) / TOKENS_PER_REQUEST));
    perMinute = perMinute === null ? byTokens : Math.min(perMinute, byTokens);
  }
  if (opts.local) return { dailyLimit: 0, perMinute: 0 };
  const dailyLimit = found.requestsPerDay ? Math.max(1, Math.floor(found.requestsPerDay * 0.95)) : opts.knowsDaily ? NO_CAP_DAILY : null;
  // A minute pace above the day's share is pointless but harmless; leave it.
  return { dailyLimit, perMinute };
}

const fmt = (n: number) => n.toLocaleString('en-US');

/** One tiny request to the service; the rate limits it reports, and what to set. */
export async function probeLimits(t: AiTarget, presetId: string, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<AiLimitReport> {
  if (!t.model) throw new AiError('Choose a model first');
  const preset = presetFor(presetId);
  const label = !preset || preset.id === 'custom' ? 'The server' : preset.label.replace(/ \(.*\)$/, '');
  const local = !!preset?.local;
  const base = trimSlash(t.baseUrl);
  const call = async (url: string, init: { method: string; headers: Record<string, string>; body?: unknown }) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30_000);
    try {
      return await fetchImpl(url, {
        method: init.method,
        headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: ctl.signal,
      });
    } catch (err) {
      throw new AiError(`Could not reach ${new URL(url).host}: ${(err as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  };
  const headersOf = (res: Awaited<ReturnType<FetchLike>>) => {
    const h: Record<string, string> = {};
    res.headers?.forEach((v, k) => (h[k.toLowerCase()] = v));
    return h;
  };
  const refused = async (res: Awaited<ReturnType<FetchLike>>) => {
    if (res.status === 401 || res.status === 403) throw new AiError(`The API key was not accepted (${res.status})`);
    if (res.status === 404) throw new AiError(`Not found: check the server address and the model "${t.model}" (404)`);
  };

  const notes: string[] = [];
  let h: Record<string, string> = {};
  let limitedNow = false;
  let status = 200;
  if (t.api === 'anthropic') {
    const res = await call(`${base || 'https://api.anthropic.com'}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': t.apiKey, 'anthropic-version': '2023-06-01' },
      body: { model: t.model, max_tokens: 1, messages: [{ role: 'user', content: 'Hi' }] },
    });
    await refused(res);
    limitedNow = res.status === 429;
    status = res.status;
    h = headersOf(res);
  } else if (t.api === 'gemini') {
    const model = t.model.replace(/^models\//, '');
    const res = await call(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': t.apiKey },
      body: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }], generationConfig: { maxOutputTokens: 1 } },
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) throw new AiError(`Google refused the request (${res.status}): check the key and model`);
    await refused(res);
    limitedNow = res.status === 429;
    status = res.status;
    h = headersOf(res);
  } else {
    const auth: Record<string, string> = t.apiKey ? { authorization: `Bearer ${t.apiKey}` } : {};
    const ask = (limit: Record<string, number>) => call(`${base}/chat/completions`, { method: 'POST', headers: auth, body: { model: t.model, messages: [{ role: 'user', content: 'Hi' }], ...limit } });
    let res = await ask({ max_tokens: 1 });
    // Newer OpenAI models take max_completion_tokens instead (and refuse max_tokens).
    if (res.status === 400 || res.status === 422) res = await ask({ max_completion_tokens: 16 });
    await refused(res);
    limitedNow = res.status === 429;
    status = res.status;
    h = headersOf(res);
  }

  if ((status < 200 || status >= 300) && !limitedNow && !Object.keys(h).some((k) => /ratelimit/.test(k))) {
    throw new AiError(`The service refused the test request (${status}); use Test to see why`);
  }
  const found = readLimitHeaders(h, { api: t.api, preset: presetId });

  // OpenRouter: the key's own details, and the daily cap on free models.
  if (presetId === 'openrouter') {
    try {
      const res = await call(`${base}/key`, { method: 'GET', headers: { authorization: `Bearer ${t.apiKey}` } });
      if (res.ok) {
        const d = ((await res.json()) as { data?: { limit?: number | null; limit_remaining?: number | null; is_free_tier?: boolean } }).data ?? {};
        if (/:free$/.test(t.model)) {
          const perDay = d.is_free_tier ? 50 : 1_000;
          found.requestsPerDay = found.requestsPerDay ? Math.min(found.requestsPerDay, perDay) : perDay;
          found.requestsPerMinute = found.requestsPerMinute ? Math.min(found.requestsPerMinute, 20) : 20;
          notes.push(
            `Free models on OpenRouter allow about ${fmt(perDay)} requests a day${d.is_free_tier ? ' (1,000 once you have bought at least $10 of credit)' : ''} and 20 a minute.`,
          );
        }
        if (typeof d.limit_remaining === 'number') notes.push(`This key has $${d.limit_remaining.toFixed(2)} of its credit limit left.`);
      }
    } catch {
      /* the key endpoint is a bonus */
    }
  }

  const allows = [
    found.requestsPerMinute ? `${fmt(found.requestsPerMinute)} requests a minute` : '',
    found.requestsPerDay ? `${fmt(found.requestsPerDay)} requests a day` : '',
    found.tokensPerMinute ? `${fmt(found.tokensPerMinute)} input tokens a minute` : '',
  ].filter(Boolean);
  if (found.tokensPerMinute) notes.unshift(`A message with a few rules takes about ${fmt(TOKENS_PER_REQUEST)} tokens.`);
  if (allows.length) notes.unshift(`${label} allows ${allows.length > 1 ? `${allows.slice(0, -1).join(', ')} and ${allows.at(-1)}` : allows[0]} for this key and model.`);

  let knowsDaily = false;
  if (local) {
    notes.push('This runs on your own hardware: no limits other than how fast it answers.');
  } else if (t.api === 'gemini') {
    notes.push(
      "Google doesn't tell apps its limits. Free-tier keys allow a limited number of requests a day per model; with billing turned on it's far more. See your key's limits in Google AI Studio (Usage).",
    );
    notes.push("If Google says a model's daily limit is used up, a cleanup stops there and goes on with Continue cleanup the next day.");
  } else if (!found.requestsPerDay) {
    knowsDaily = t.api === 'anthropic' || Object.keys(h).some((k) => /ratelimit/.test(k)) || presetId === 'deepseek';
    if (knowsDaily) {
      notes.push(
        `${label} sets no daily cap on requests, so DreyMail's daily limit only guards what you spend: each message the AI looks at is one request. The suggestion allows a big cleanup in a day.`,
      );
      if (t.api === 'anthropic') notes.push('Your monthly spend limit is in the Anthropic Console (Settings → Limits).');
    } else {
      notes.push(`${label} didn't report any limits for this key; check them on its website.`);
    }
  }
  if (limitedNow) notes.push('The key is at a limit right now (the service answered "too many requests"); try again in a minute.');
  notes.push('If other apps use the same key, they share these limits.');

  return { perMinute: found.requestsPerMinute, perDay: found.requestsPerDay, tokensPerMinute: found.tokensPerMinute, suggest: suggestLimits(found, { local, knowsDaily }), notes };
}
