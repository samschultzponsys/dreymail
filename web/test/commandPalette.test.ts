// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { describe, expect, it } from 'vitest';
import { matchCommands, type Command } from '../src/components/CommandPalette';

const c = (label: string, hint?: string): Command => ({ id: `${label}|${hint}`, label, hint, run: () => undefined });

describe('command palette', () => {
  const list = [c('Compose a new message'), c('Inbox', 'Main Street'), c('Locations › Main Street', 'Orders'), c('Inbox', 'Orders'), c('Settings')];

  it('matches every typed word in the label or the mailbox, labels starting with it first', () => {
    expect(matchCommands(list, 'main').map((x) => x.label)).toEqual(['Locations › Main Street', 'Inbox']);
    expect(matchCommands(list, 'inbox orders').map((x) => x.hint)).toEqual(['Orders']);
    expect(matchCommands(list, 'set').map((x) => x.label)).toEqual(['Settings']);
    expect(matchCommands(list, '')).toHaveLength(5);
    expect(matchCommands(list, 'nothing here')).toEqual([]);
  });
});
