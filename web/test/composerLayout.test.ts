// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// When the composer takes the phone layout on a wide screen (26.12.49).

import { describe, expect, it } from 'vitest';
import { isShortScreen } from '../src/components/Composer';

describe('composer on a short screen', () => {
  it('an open foldable or tablet with the keyboard up gets the phone layout', () => {
    expect(isShortScreen(300, true)).toBe(true);
    expect(isShortScreen(519, true)).toBe(true);
  });
  it('keeps the floating card with room to spare, and on ordinary computer windows', () => {
    expect(isShortScreen(640, true)).toBe(false);
    expect(isShortScreen(600, false)).toBe(false);
    expect(isShortScreen(480, false)).toBe(false);
  });
  it('a very short computer window gets it too', () => {
    expect(isShortScreen(400, false)).toBe(true);
  });
});
