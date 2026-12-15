// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_WHEEL, onWheelChange, saveWheel, savedWheel, spotAt, wheelSpots, WHEEL_MAX } from '../src/actionWheel';

/** The action wheel (26.12.21): where its actions sit, which one the finger is on, its settings. */

describe('action wheel', () => {
  it('fans the actions out from straight up to toward the middle of the screen, four on the inner ring', () => {
    const right = wheelSpots(6, 'right');
    expect(right).toHaveLength(6);
    // The inner ring: straight up first, straight left last.
    expect(right[0]).toEqual({ x: 0, y: -100 });
    expect(right[3]).toEqual({ x: -100, y: 0 });
    // The outer ring is farther out; nothing goes right of (or below) a dot at the right edge.
    for (const s of right.slice(4)) expect(Math.round(Math.hypot(s.x, s.y))).toBe(168);
    for (const s of right) {
      expect(s.x).toBeLessThanOrEqual(0);
      expect(s.y).toBeLessThanOrEqual(0);
    }
    // A dot at the left edge: the mirror image.
    expect(wheelSpots(6, 'left').map((s) => s.x)).toEqual(right.map((s) => -s.x || 0));
    // Never more than fit; one alone sits halfway.
    expect(wheelSpots(20, 'right')).toHaveLength(WHEEL_MAX);
    expect(wheelSpots(1, 'right')[0]).toEqual({ x: -71, y: -71 });
  });

  it('the nearest action under the finger, none while still on the dot or far from them all', () => {
    const spots = wheelSpots(4, 'right');
    expect(spotAt(spots, 0, 0)).toBe(-1);
    expect(spotAt(spots, -10, -20)).toBe(-1);
    expect(spotAt(spots, 3, -103)).toBe(0);
    expect(spotAt(spots, -103, 4)).toBe(3);
    // Past the ring in its direction still counts; far off to the side doesn't.
    expect(spotAt(spots, -2, -140)).toBe(0);
    expect(spotAt(spots, 200, 200)).toBe(-1);
  });

  describe('settings', () => {
    beforeEach(() => {
      const kept = new Map<string, string>();
      vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), clear: () => kept.clear() });
    });

    it('are off by default and kept on this device, cleaned of unknown or extra actions', () => {
      expect(savedWheel()).toEqual(DEFAULT_WHEEL);
      let changed = 0;
      const stop = onWheelChange(() => changed++);
      saveWheel({ on: true, actions: ['archive', 'reply'], side: 'left' });
      expect(changed).toBe(1);
      stop();
      expect(savedWheel()).toEqual({ on: true, actions: ['archive', 'reply'], side: 'left' });
      localStorage.setItem('dreymail.actionWheel', JSON.stringify({ on: true, actions: ['reply', 'nope', 'reply', 'archive', 'delete', 'flag', 'seen', 'snooze', 'spam', 'next', 'back'], side: 'up' }));
      const w = savedWheel();
      expect(w.actions).toEqual(['reply', 'archive', 'delete', 'flag', 'seen', 'snooze', 'spam', 'next']);
      expect(w.side).toBe('right');
      localStorage.setItem('dreymail.actionWheel', '{broken');
      expect(savedWheel()).toEqual(DEFAULT_WHEEL);
    });
  });
});
