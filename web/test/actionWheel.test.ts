// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { describe, expect, it } from 'vitest';
import { pickAction, wheelPositions } from '../src/actionWheel';

describe('the action wheel', () => {
  it('fans the actions out over a quarter circle, up and towards the middle of the screen', () => {
    const right = wheelPositions(5, 'right');
    expect(right).toHaveLength(5);
    expect(right[0]!.x).toBe(0); // straight up
    expect(right[0]!.y).toBeLessThan(0);
    expect(right[4]!.x).toBeLessThan(0); // straight left
    expect(right[4]!.y).toBe(-0);
    const left = wheelPositions(5, 'left');
    expect(left[4]!.x).toBeGreaterThan(0); // straight right
    expect(wheelPositions(1, 'right')[0]!.x).toBeLessThan(0); // one action: on the diagonal
    // More actions, a wider circle, so they don't crowd.
    expect(Math.abs(wheelPositions(8, 'right')[0]!.y)).toBeGreaterThan(Math.abs(right[0]!.y));
  });

  it('picks the action under the finger, and none near the dot or between actions', () => {
    const pos = wheelPositions(3, 'right');
    expect(pickAction(pos[0]!.x + 5, pos[0]!.y - 4, pos)).toBe(0);
    expect(pickAction(pos[2]!.x, pos[2]!.y + 10, pos)).toBe(2);
    expect(pickAction(5, -10, pos)).toBeNull(); // still on the dot: letting go cancels
    expect(pickAction(200, 200, pos)).toBeNull(); // far away
  });
});
