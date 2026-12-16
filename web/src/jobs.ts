// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Background jobs (26.12.32): requests that can take a while run on the server as jobs, and the app
// asks how they're going with short requests (see server/src/jobs.ts for why). The promise
// `inBackground` returns settles like the request would have, whether or not the window that
// asked is still open; the bottom-corner card lists the jobs meanwhile.
//
// `useKept` is state that outlives the window it belongs to (kept in the query cache for an
// hour), so closing the assistant in the middle of something and opening it again shows the
// result, or that it's still working.

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ApiError, request } from './api';

export interface JobWhere {
  accountId?: string;
  tab?: string;
}

interface JobView {
  id: string;
  running: boolean;
  status: number | null;
  error: string | null;
  result: unknown;
}

/** Jobs started or ended: the corner card asks for the list again. */
export const JOBS_EVENT = 'dreymail:jobs';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs an API request as a server job and settles with its answer, as `request` would. */
export async function inBackground<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body: unknown, label: string, where: JobWhere | null = null): Promise<T> {
  const job = await request<{ id: string }>('POST', '/api/jobs', { method, url, ...(body !== undefined ? { body } : {}), label, where });
  window.dispatchEvent(new Event(JOBS_EVENT));
  try {
    // Quick at first (most finish in a second or two), then every 1.5 s.
    for (let i = 0; ; i++) {
      await pause(i < 3 ? 400 : i < 8 ? 800 : 1500);
      let j: JobView;
      try {
        j = await request<JobView>('GET', `/api/jobs/${encodeURIComponent(job.id)}`);
      } catch (err) {
        // Gone (the server restarted): it won't answer any more.
        if (err instanceof ApiError && err.status === 404) throw err;
        // Not reached this time (offline for a moment): ask again.
        continue;
      }
      if (j.running) continue;
      if (j.error || (j.status ?? 500) >= 400) throw new ApiError(j.error ?? 'Failed', j.status ?? 500);
      return j.result as T;
    }
  } finally {
    window.dispatchEvent(new Event(JOBS_EVENT));
  }
}

const KEEP_MS = 60 * 60_000;

/** State kept beyond the component (an hour), by key. */
export function useKept<T>(key: string, initial: T): [T, (v: T | ((cur: T) => T)) => void] {
  const qc = useQueryClient();
  const q = useQuery<T>({ queryKey: ['kept', key], queryFn: () => initial, initialData: initial, staleTime: Infinity, gcTime: KEEP_MS, enabled: false });
  const set = useCallback((v: T | ((cur: T) => T)) => setKept(qc, key, v), [qc, key]);
  return [q.data as T, set];
}

export function setKept<T>(qc: QueryClient, key: string, v: T | ((cur: T) => T)) {
  qc.setQueryData<T>(['kept', key], (cur) => (typeof v === 'function' ? (v as (c: T) => T)(cur as T) : v));
}

/**
 * Runs `fn` with a "working" flag and an error message kept under `key`, so a window closed and
 * opened again still shows it's working, or what went wrong.
 */
export function useKeptRun(key: string): { busy: boolean; error: string | null; run: (fn: () => Promise<void>) => Promise<void>; clearError: () => void } {
  const qc = useQueryClient();
  const [busy] = useKept<boolean>(`${key}:busy`, false);
  const [error, setError] = useKept<string | null>(`${key}:error`, null);
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      setKept(qc, `${key}:busy`, true);
      setKept<string | null>(qc, `${key}:error`, null);
      try {
        await fn();
      } catch (err) {
        setKept<string | null>(qc, `${key}:error`, (err as Error).message);
      } finally {
        setKept(qc, `${key}:busy`, false);
      }
    },
    [qc, key],
  );
  return { busy, error, run, clearError: () => setError(null) };
}
