// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '../../shared/calendar';
import { keptEvents } from '../src/calendarKept';

const ev = (id: string, start: string, end: string, recurrence = 'none') => ({ id, start, end, recurrence }) as unknown as CalendarEvent;
const t = (s: string) => Date.parse(s);

describe('events already here, shown while a range loads (26.12.32)', () => {
  it('takes the events of other ranges that may fall in this one, each once', () => {
    const a = ev('a', '2026-12-03T10:00:00Z', '2026-12-03T11:00:00Z');
    const b = ev('b', '2026-11-20T10:00:00Z', '2026-11-20T11:00:00Z');
    const weekly = ev('w', '2026-10-01T09:00:00Z', '2026-10-01T10:00:00Z', 'weekly');
    const later = ev('l', '2027-01-20T10:00:00Z', '2027-01-20T11:00:00Z');
    const got = keptEvents([[['events', 1, 2], [a, b, weekly]], [['events', 3, 4], [a, later]], [['events', 5, 6], undefined]], t('2026-12-01T00:00:00Z'), t('2026-12-08T00:00:00Z'));
    expect(got?.map((e) => e.id)).toEqual(['a', 'w']);
    expect(keptEvents([], 0, 1)).toBeUndefined();
  });
});
