// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageRef } from '../../shared/types';
import type { OutboxBackend, QueuedOp } from '../src/outbox';

/** Offline actions (26.12.19): done here at once, on the server once it answers, in order. */

function memory() {
  const kept = new Map<number, QueuedOp>();
  const b: OutboxBackend = {
    all: async () => [...kept.values()],
    put: async (op) => void kept.set(op.id, op),
    remove: async (id) => void kept.delete(id),
    clear: async () => kept.clear(),
  };
  return { b, kept };
}

const ref = (uid: number): MessageRef => ({ accountId: 'a', folder: 'INBOX', uid, uidValidity: '1' }) as unknown as MessageRef;

describe('outbox', () => {
  beforeEach(() => vi.resetModules());

  it('does what waits in order, stops while the server still can\'t be reached, and drops what the server refuses', async () => {
    const o = await import('../src/outbox');
    const { b, kept } = memory();
    o.setOutboxBackendForTests(b);
    o.setOutboxUser('u1');
    await o.enqueue({ kind: 'action', refs: [ref(1)], action: { type: 'archive' } });
    await o.enqueue({ kind: 'action', refs: [ref(2)], action: { type: 'delete' } });
    await o.enqueue({ kind: 'action', refs: [ref(3)], action: { type: 'seen', value: true } });
    expect(kept.size).toBe(3);

    const down = new Error('offline');
    const run1: string[] = [];
    let r = await o.flushOutbox(async (op) => {
      run1.push(o.describeOp(op));
      if (run1.length === 2) throw down;
    }, (e) => e === down);
    expect(run1).toEqual(['Archive a message', 'Delete a message']);
    expect(r).toMatchObject({ done: 1, stillOffline: true });
    expect(o.queued().map((q) => o.describeOp(q))).toEqual(['Delete a message', 'Mark a message read']);

    const run2: string[] = [];
    r = await o.flushOutbox(async (op) => {
      run2.push(o.describeOp(op));
      if (op.kind === 'action' && op.action.type === 'delete') throw new Error('The message is gone');
    }, (e) => e === down);
    expect(run2).toEqual(['Delete a message', 'Mark a message read']);
    expect(r.done).toBe(1);
    expect(r.failed.map((f) => f.error)).toEqual(['The message is gone']);
    expect(o.queued()).toEqual([]);
    expect(kept.size).toBe(0);
  });

  it("keeps each person's queue to themselves, across restarts, and takes one back (Undo)", async () => {
    const o = await import('../src/outbox');
    const { b } = memory();
    o.setOutboxBackendForTests(b);
    o.setOutboxUser('u1');
    const id = await o.enqueue({ kind: 'send', payload: { subject: 'Hi' } as never, files: [], sendAt: null, subject: 'Hi' });
    await o.enqueue({ kind: 'action', refs: [ref(1)], action: { type: 'flagged', value: true } });
    expect(await o.dequeue(id)).toBe(true);
    expect(await o.dequeue(id)).toBe(false);

    vi.resetModules();
    const again = await import('../src/outbox');
    again.setOutboxBackendForTests(b);
    await again.loadOutbox();
    again.setOutboxUser('u2');
    expect(again.queued()).toEqual([]);
    again.setOutboxUser('u1');
    expect(again.queued().map((q) => again.describeOp(q))).toEqual(['Flag a message']);
  });

  it('an action that can\'t reach the server stays done here and waits; any other error is shown and undone', async () => {
    const o = await import('../src/outbox');
    const { b } = memory();
    o.setOutboxBackendForTests(b);
    o.setOutboxUser('u1');
    const { OfflineError } = await import('../src/offline');
    const { runMessageAction } = await import('../src/messageActions');
    const qc = new QueryClient();
    const errors: string[] = [];
    const out = await runMessageAction(qc, [ref(7)], { type: 'archive' }, { send: async () => Promise.reject(new OfflineError('no')), onError: (m) => errors.push(m) });
    expect(out.ok).toBe(true);
    expect(errors).toEqual([]);
    expect(o.queued().map((q) => o.describeOp(q))).toEqual(['Archive a message']);

    const bad = await runMessageAction(qc, [ref(8)], { type: 'archive' }, { send: async () => Promise.reject(new Error('Nope')), onError: (m) => errors.push(m) });
    expect(bad.ok).toBe(false);
    expect(errors).toEqual(['Nope']);
    expect(o.queued()).toHaveLength(1);
  });
});
