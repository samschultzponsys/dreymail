// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The corner indicator for the assistant's cleanups (26.12.15): what each card says.

import { describe, expect, it } from 'vitest';
import { activityText } from '../src/components/AiActivity';

const scan = (over: object) => ({ accountId: 'a', running: false, total: 5000, done: 0, acted: 0, errors: 0, lastError: null, startedAt: null, finishedAt: null, ...over });

describe('AI activity card', () => {
  it('running, finished, stopped, paused at the limit', () => {
    expect(activityText(scan({ running: true, done: 340, acted: 120 }))).toEqual({ title: 'Cleaning up', detail: '340 of 5,000 checked · 120 sorted', tone: 'busy' });
    expect(activityText(scan({ done: 5000, acted: 900 })).title).toBe('Cleanup finished');
    expect(activityText(scan({ done: 5000, acted: 900, errors: 3 }))).toMatchObject({ detail: '5,000 of 5,000 checked · 900 sorted · 3 problems', tone: 'warn' });
    expect(activityText(scan({ done: 40 })).title).toBe('Cleanup stopped');
    expect(activityText(scan({ done: 500, stoppedAtLimit: true }))).toMatchObject({ title: 'Cleanup paused at the daily limit', tone: 'warn' });
  });
});
