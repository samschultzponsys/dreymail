// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { describe, expect, it } from 'vitest';
import { attachmentSizeCheck } from '../src/attachmentSize';

const MB = 1024 * 1024;

describe('attachmentSizeCheck', () => {
  it('shows the total when it is small', () => {
    expect(attachmentSizeCheck(3 * MB, 3 * MB, 25 * MB)).toEqual({ level: 'ok', text: '3.0 MB in all' });
  });
  it('warns over 20 MB, which some servers refuse', () => {
    expect(attachmentSizeCheck(22 * MB, 22 * MB, 25 * MB).level).toBe('warn');
  });
  it('counts forwarded attachments toward the warning', () => {
    expect(attachmentSizeCheck(5 * MB, 21 * MB, 25 * MB).level).toBe('warn');
  });
  it('blocks uploads over the server limit, naming it', () => {
    const c = attachmentSizeCheck(30 * MB, 30 * MB, 25 * MB);
    expect(c.level).toBe('over');
    expect(c.text).toContain('25.0 MB');
  });
  it('only uploads count toward the server limit', () => {
    expect(attachmentSizeCheck(5 * MB, 30 * MB, 25 * MB).level).toBe('warn');
  });
});
