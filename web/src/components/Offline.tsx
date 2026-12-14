// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Offline (26.12.18): while the server can't be reached the app keeps going with the mail kept on
// this device, says so in a banner and tries again by itself; once the server answers it does
// what was done meanwhile (outbox.ts, 26.12.19), fetches everything again and the banner goes.

import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { desktopBridge } from '../desktop';
import { isOffline, unreachable, useOffline } from '../offline';
import { describeOp, flushOutbox, loadOutbox, queued, useQueued, type QueuedOp } from '../outbox';

const FIRST_TRY_MS = 5000;
const MAX_WAIT_MS = 30_000;

/** Asks the server again and again, waiting longer each time (up to 30 s), while `on`. */
function useRetry(on: boolean, attempt: () => Promise<unknown>): { tryNow: () => void; trying: boolean } {
  const [trying, setTrying] = useState(false);
  const timer = useRef<number | null>(null);
  const wait = useRef(FIRST_TRY_MS);
  const run = useRef<() => void>(() => {});
  run.current = () => {
    if (timer.current) window.clearTimeout(timer.current);
    setTrying(true);
    void attempt()
      .catch(() => undefined)
      .finally(() => {
        setTrying(false);
        wait.current = Math.min(MAX_WAIT_MS, wait.current * 1.5);
        timer.current = window.setTimeout(() => run.current(), wait.current);
      });
  };
  useEffect(() => {
    if (!on) return;
    wait.current = FIRST_TRY_MS;
    timer.current = window.setTimeout(() => run.current(), wait.current);
    // Back on the network, or back at the computer: at once.
    const now = () => {
      wait.current = FIRST_TRY_MS;
      run.current();
    };
    window.addEventListener('online', now);
    document.addEventListener('visibilitychange', now);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
      window.removeEventListener('online', now);
      document.removeEventListener('visibilitychange', now);
    };
  }, [on]);
  return {
    tryNow: () => {
      wait.current = FIRST_TRY_MS;
      run.current();
    },
    trying,
  };
}

/** Does on the server what waited in the outbox (26.12.19). */
function runQueued(op: QueuedOp): Promise<unknown> {
  if (op.kind === 'action') return api.action(op.refs, op.action);
  // A time that has passed meanwhile: now.
  const at = op.sendAt && Date.parse(op.sendAt) > Date.now() + 5000 ? new Date(op.sendAt) : undefined;
  return api.send(op.payload, op.files, at);
}

/** The banner while offline; it also brings the app back online by itself, and does what waited. */
export function OfflineBanner({ onToast }: { onToast: (text: string, error?: boolean) => void }) {
  const offline = useOffline();
  const waiting = useQueued();
  const qc = useQueryClient();
  const was = useRef(false);
  const flush = useRef<() => void>(() => {});
  flush.current = () => {
    // Signed out or locked meanwhile: it waits too, for after signing in again.
    const notYet = (err: unknown) => unreachable(err) || [401, 423].includes((err as { status?: number }).status ?? 0);
    void flushOutbox(runQueued, notYet).then((r) => {
      if (r.done) onToast(r.done === 1 ? 'Done on the server: 1 change made offline.' : `Done on the server: ${r.done} changes made offline.`);
      for (const f of r.failed) onToast(`${describeOp(f.op)} couldn't be done: ${f.error}`, true);
      // Everything shown from this device is fetched fresh, with those changes in it.
      void qc.invalidateQueries();
    });
  };
  useEffect(() => {
    if (offline) was.current = true;
    else if (was.current) {
      was.current = false;
      flush.current();
    }
  }, [offline]);
  // Left from last time (the app was closed while offline): done as soon as it's open and online.
  useEffect(() => {
    void loadOutbox().then(() => {
      if (!isOffline() && queued().length) flush.current();
    });
  }, []);
  // Any answer from DreyMail switches offline off (api.ts); /auth/methods needs no sign-in.
  const { tryNow, trying } = useRetry(offline, () => (isOffline() ? api.authMethods() : Promise.resolve()));
  if (!offline) return null;
  return (
    <div className="offline-banner" role="status">
      <WifiOff size={16} aria-hidden="true" />
      <span>
        <strong>Offline.</strong> Showing the mail kept on this device
        {waiting.length ? `; ${waiting.length === 1 ? '1 change waits' : `${waiting.length} changes wait`} to be done on the server` : ''}. DreyMail reconnects by itself.
      </span>
      <button type="button" className="btn" onClick={tryNow} disabled={trying}>
        <RefreshCw size={14} className={trying ? 'spin' : undefined} /> {trying ? 'Trying…' : 'Try now'}
      </button>
    </div>
  );
}

/** Instead of the app when the server can't be reached and nothing is kept on this device to show. */
export function ServerUnreachable({ error, retry }: { error: Error; retry: () => Promise<unknown> }) {
  const desktop = desktopBridge();
  const { tryNow, trying } = useRetry(true, retry);
  return (
    <div className="center unreachable">
      <WifiOff size={36} aria-hidden="true" />
      <h2>Can't reach DreyMail right now</h2>
      <p className="muted">{error.message}</p>
      <p className="muted">DreyMail tries again by itself and opens as soon as the server answers.</p>
      <div className="unreachable-actions">
        <button type="button" className="btn primary" onClick={tryNow} disabled={trying}>
          <RefreshCw size={14} className={trying ? 'spin' : undefined} /> {trying ? 'Trying…' : 'Try again'}
        </button>
        {desktop && (
          <button type="button" className="btn" onClick={() => desktop.changeServer()}>
            Connect to a different server…
          </button>
        )}
      </div>
    </div>
  );
}
