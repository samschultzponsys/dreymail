// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The calendar's events already in the app (26.12.32): shown for a range while it loads.

import type { CalendarEvent } from '../../shared/calendar';

/** Events already here (from other ranges) that may fall between from and to, each once. */
export function keptEvents(cached: [readonly unknown[], CalendarEvent[] | undefined][], from: number, to: number): CalendarEvent[] | undefined {
  const seen = new Map<string, CalendarEvent>();
  for (const [, list] of cached)
    for (const e of list ?? []) {
      const k = `${e.id}|${e.start}`;
      if (seen.has(k)) continue;
      if (Date.parse(e.start) >= to || (e.recurrence === 'none' && Date.parse(e.end) < from)) continue;
      seen.set(k, e);
    }
  return seen.size ? [...seen.values()] : undefined;
}
