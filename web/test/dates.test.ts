// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The reused date formatters (26.12) write dates exactly as toLocale*String() did.
import { describe, expect, it } from 'vitest';
import { formatFullDate, formatListDate } from '../src/util';

const now = new Date('2026-12-04T15:00:00');
const full = { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } as const;

describe('date formatting', () => {
  it('full dates match toLocaleString', () => {
    for (const iso of ['2026-12-04T09:05:00', '2026-07-01T23:59:00', '2024-02-29T00:00:00']) {
      expect(formatFullDate(iso)).toBe(new Date(iso).toLocaleString(undefined, full));
    }
  });

  it('list dates match toLocale*String', () => {
    const at = (iso: string) => new Date(iso);
    expect(formatListDate('2026-12-04T09:05:00', now)).toBe(at('2026-12-04T09:05:00').toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }));
    expect(formatListDate('2026-12-03T09:05:00', now)).toBe('Yesterday');
    expect(formatListDate('2026-12-01T09:05:00', now)).toBe(at('2026-12-01T09:05:00').toLocaleDateString(undefined, { weekday: 'short' }));
    expect(formatListDate('2026-07-01T09:05:00', now)).toBe(at('2026-07-01T09:05:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
    expect(formatListDate('2024-02-29T09:05:00', now)).toBe(at('2024-02-29T09:05:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }));
  });

  it('a broken date still shows "Invalid Date" instead of failing', () => {
    expect(formatFullDate('garbage')).toBe('Invalid Date');
    expect(formatListDate('garbage', now)).toBe('Invalid Date');
  });
});
