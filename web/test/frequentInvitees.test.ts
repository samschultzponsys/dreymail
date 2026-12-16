// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { describe, expect, it } from 'vitest';
import { guestOf, inviteeChoices } from '../src/components/FrequentInvitees';

describe('frequently invited people (26.12.32)', () => {
  it('reads "Name <a@b>" and bare addresses', () => {
    expect(guestOf('Ann Lee <Ann@Example.com>')).toEqual({ email: 'ann@example.com', name: 'Ann Lee', status: 'needs-action' });
    expect(guestOf('bob@example.com')).toMatchObject({ email: 'bob@example.com', name: '' });
    expect(guestOf('not an address')).toBeNull();
  });

  it('lists your people once, and recommended ones not already on the list', () => {
    const got = inviteeChoices(['Ann <ann@example.com>', 'ann@example.com', 'bob@example.com'], [{ name: 'Ann', address: 'ANN@example.com' }, { name: 'Cy', address: 'cy@example.com' }, { name: 'Di', address: 'di@example.com' }], 1);
    expect(got.frequent.map((g) => g.email)).toEqual(['ann@example.com', 'bob@example.com']);
    expect(got.recommended.map((g) => g.email)).toEqual(['cy@example.com']);
  });
});
