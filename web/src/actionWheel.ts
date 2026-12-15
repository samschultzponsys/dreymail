// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The action wheel (phones and tablets, optional): a floating dot; hold it and the chosen actions
// fan out around it; slide onto one and let go to do it. Kept per device.

export type WheelAction = 'reply' | 'replyAll' | 'forward' | 'archive' | 'delete' | 'flag' | 'seen' | 'junk';
export const WHEEL_ACTIONS: readonly WheelAction[] = ['reply', 'replyAll', 'forward', 'archive', 'delete', 'flag', 'seen', 'junk'];
export const WHEEL_LABELS: Record<WheelAction, string> = {
  reply: 'Reply',
  replyAll: 'Reply all',
  forward: 'Forward',
  archive: 'Archive',
  delete: 'Delete',
  flag: 'Flag',
  seen: 'Read / unread',
  junk: 'Spam',
};

export interface WheelSettings {
  on: boolean;
  /** The corner the dot sits in. */
  side: 'right' | 'left';
  actions: WheelAction[];
}
export const DEFAULT_WHEEL: WheelSettings = { on: false, side: 'right', actions: ['reply', 'replyAll', 'forward', 'archive', 'delete'] };
const KEY = 'dm-action-wheel';

export function loadWheel(): WheelSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<WheelSettings> | null;
    if (!raw) return { ...DEFAULT_WHEEL };
    const actions = Array.isArray(raw.actions) ? raw.actions.filter((a): a is WheelAction => WHEEL_ACTIONS.includes(a as WheelAction)) : DEFAULT_WHEEL.actions;
    return { on: !!raw.on, side: raw.side === 'left' ? 'left' : 'right', actions };
  } catch {
    return { ...DEFAULT_WHEEL };
  }
}

export function saveWheel(w: WheelSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(w));
  } catch {
    /* this device only, best effort */
  }
  window.dispatchEvent(new Event('dm-action-wheel'));
}

/**
 * Where each action sits, relative to the dot's centre (px; y grows downwards): spread over a
 * quarter circle that opens up and towards the middle of the screen, wider as there are more.
 */
export function wheelPositions(n: number, side: 'right' | 'left'): { x: number; y: number }[] {
  if (n <= 0) return [];
  const radius = Math.max(96, 30 + n * 17);
  // Angles from straight up (90°) to straight sideways (180° on the right, 0° on the left).
  const from = 90;
  const to = side === 'right' ? 180 : 0;
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const deg = from + (to - from) * t;
    const rad = (deg * Math.PI) / 180;
    return { x: Math.round(Math.cos(rad) * radius), y: Math.round(-Math.sin(rad) * radius) };
  });
}

/**
 * The action under the finger: the nearest one, once the finger is at least `dead` px from the dot
 * and within `reach` px of that action. null: none (letting go there cancels).
 */
export function pickAction(dx: number, dy: number, positions: { x: number; y: number }[], dead = 36, reach = 56): number | null {
  if (Math.hypot(dx, dy) < dead) return null;
  let best: number | null = null;
  let bestD = Infinity;
  positions.forEach((p, i) => {
    const d = Math.hypot(dx - p.x, dy - p.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return bestD <= reach ? best : null;
}
