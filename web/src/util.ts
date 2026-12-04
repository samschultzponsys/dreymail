// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: DreyMail cyan first in the preset account colours; more presets.
// Modified by samschultzponsys, 2026-11-17: formatDelay for send delays.
// Modified by samschultzponsys, 2026-11-17: formatSize goes up to GB.
// Modified by samschultzponsys, 2026-12-04: dates formatted with reused formatters (much faster).

import type { Address, MessageRef, MessageSummary } from '../../shared/types';

export const toRef = (m: Pick<MessageSummary, 'accountId' | 'folder' | 'uid' | 'uidValidity'>): MessageRef => ({
  accountId: m.accountId,
  folder: m.folder,
  uid: m.uid,
  uidValidity: m.uidValidity,
});

export const refKey = (r: MessageRef) => `${r.accountId}|${r.folder}|${r.uidValidity}|${r.uid}`;

export function formatAddress(a: Address): string {
  if (!a.name) return a.address;
  const needsQuotes = /[",;<>@()[\]:\\]/.test(a.name);
  return `${needsQuotes ? `"${a.name.replace(/["\\]/g, '\\$&')}"` : a.name} <${a.address}>`;
}

export const displayName = (a: Address | undefined) => (a ? a.name || a.address : '');

/**
 * Date formatters made once and reused (26.12): toLocaleString() with options builds a new one on
 * every call, which made drawing the list and each opened message noticeably slower on phones.
 */
const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(options: Intl.DateTimeFormatOptions): { format: (d: Date) => string } {
  const key = JSON.stringify(options);
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.DateTimeFormat(undefined, options)));
  const formatter = f;
  // A message with a broken date: "Invalid Date" as before, where format() would throw.
  return { format: (d) => (Number.isNaN(d.getTime()) ? 'Invalid Date' : formatter.format(d)) };
}

export function formatListDate(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return fmt({ hour: '2-digit', minute: '2-digit' }).format(d);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  if (now.getTime() - d.getTime() < 6 * 86400e3 && d < now) return fmt({ weekday: 'short' }).format(d);
  if (d.getFullYear() === now.getFullYear()) return fmt({ month: 'short', day: 'numeric' }).format(d);
  return fmt({ year: 'numeric', month: 'short', day: 'numeric' }).format(d);
}

export const formatFullDate = (iso: string) =>
  fmt({ weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function initials(a: Address | undefined): string {
  const s = (a?.name || a?.address || '?').replace(/["']/g, '').trim();
  const parts = s.split(/[\s.@_-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[1]?.[0] ?? '') : '')).toUpperCase();
}

/** Deterministic pleasant colour for an avatar. */
export function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return `hsl(${h} 55% 48%)`;
}

/** Where the server serves a sender's picture, or null for something that isn't an address. */
export function avatarUrl(email: string): string | null {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  return `/api/avatar?email=${encodeURIComponent(e)}`;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function textToHtml(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br>');
}

export function prefixSubject(prefix: 'Re' | 'Fwd', subject: string): string {
  const re = prefix === 'Re' ? /^\s*(re|aw|sv|antw)\s*:/i : /^\s*(fwd?|wg|vs)\s*:/i;
  return re.test(subject) ? subject : `${prefix}: ${subject}`;
}

/** Preset account colours; the first (DreyMail cyan) goes to the first account. Any other colour can be picked too. */
export const ACCOUNT_COLORS = ['#22d3ee', '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#f59e0b', '#a3e635', '#10b981', '#14b8a6'];

/** "45 s", "2 min", "1 min 30 s". */
export function formatDelay(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}
