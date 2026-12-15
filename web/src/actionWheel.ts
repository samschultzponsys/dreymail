// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The action wheel (26.12.21): a small floating dot beside an open message. Hold it and the chosen
// actions fan out around it; slide onto one and let go to do it (or tap the dot, then an action).
// A setting of this device, like the interface size: a phone wants it, a desktop maybe not.

export type WheelAction = 'reply' | 'replyAll' | 'forward' | 'archive' | 'delete' | 'flag' | 'seen' | 'snooze' | 'spam' | 'next' | 'previous' | 'back';

export const WHEEL_ACTIONS: readonly WheelAction[] = ['reply', 'replyAll', 'forward', 'archive', 'delete', 'flag', 'seen', 'snooze', 'spam', 'next', 'previous', 'back'];
export const WHEEL_NAMES: Record<WheelAction, string> = {
  reply: 'Reply',
  replyAll: 'Reply all',
  forward: 'Forward',
  archive: 'Archive',
  delete: 'Delete',
  flag: 'Flag',
  seen: 'Mark read / unread',
  snooze: 'Snooze',
  spam: 'Spam',
  next: 'Next message',
  previous: 'Previous message',
  back: 'Back to the list',
};
/** At most this many fit around the dot (two rings of four). */
export const WHEEL_MAX = 8;

export interface WheelSettings {
  on: boolean;
  actions: WheelAction[];
  /** The screen edge the dot sits at. */
  side: 'right' | 'left';
}
export const DEFAULT_WHEEL: WheelSettings = { on: false, actions: ['reply', 'archive', 'delete', 'snooze', 'flag', 'seen'], side: 'right' };

const KEY = 'dreymail.actionWheel';
const listeners = new Set<() => void>();

export function savedWheel(): WheelSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<WheelSettings> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT_WHEEL;
    const actions = Array.isArray(raw.actions) ? [...new Set(raw.actions.filter((a): a is WheelAction => WHEEL_ACTIONS.includes(a)))].slice(0, WHEEL_MAX) : DEFAULT_WHEEL.actions;
    return { on: raw.on === true, actions, side: raw.side === 'left' ? 'left' : 'right' };
  } catch {
    return DEFAULT_WHEEL;
  }
}

export function saveWheel(w: WheelSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...w, actions: w.actions.slice(0, WHEEL_MAX) }));
  } catch {
    /* private mode: for this visit only */
  }
  for (const l of listeners) l();
}

/** Calls `fn` when the wheel's settings change on this page. */
export function onWheelChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Where each action sits, relative to the dot's center (px; y grows downward). */
export interface WheelSpot {
  x: number;
  y: number;
}

const INNER = 100;
const OUTER = 168;

/**
 * The actions fan out in a quarter circle from straight up to straight toward the middle of the
 * screen (left of a dot at the right edge, right of one at the left edge): up to four on an inner
 * ring, the rest on an outer one, each ring spread evenly.
 */
export function wheelSpots(count: number, side: 'right' | 'left'): WheelSpot[] {
  const n = Math.max(0, Math.min(WHEEL_MAX, count));
  const inner = Math.min(4, n);
  const rings: { r: number; k: number }[] = [{ r: INNER, k: inner }];
  if (n > inner) rings.push({ r: OUTER, k: n - inner });
  const out: WheelSpot[] = [];
  for (const { r, k } of rings) {
    for (let i = 0; i < k; i++) {
      // 90° (up) to 180° (toward the middle); one alone sits halfway.
      const deg = k === 1 ? 135 : 90 + (90 * i) / (k - 1);
      const a = (deg * Math.PI) / 180;
      const x = Math.round(r * Math.cos(a));
      // `|| 0`: no -0 (straight up or across).
      out.push({ x: (side === 'right' ? x : -x) || 0, y: Math.round(-r * Math.sin(a)) || 0 });
    }
  }
  return out;
}

/** The action under the finger: the nearest spot within reach, or none (still on the dot, or away from them all). */
export function spotAt(spots: WheelSpot[], dx: number, dy: number, reach = 56): number {
  if (Math.hypot(dx, dy) < 40) return -1;
  let best = -1;
  let bestD = reach;
  spots.forEach((s, i) => {
    const d = Math.hypot(dx - s.x, dy - s.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
