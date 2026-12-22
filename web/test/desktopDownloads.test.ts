// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Where the desktop app puts downloaded files (26.12.48).

import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const dl = require('../../desktop/downloads.cjs') as {
  downloadSettings(cfg: unknown): { ask: boolean; folder: string };
  targetFolder(s: { ask: boolean; folder: string }, downloadsDir: string, canWrite?: (d: string) => boolean): string | null;
  safeName(n: string): string;
  uniquePath(dir: string, name: string, exists?: (p: string) => boolean): string;
  writableDir(d: string): boolean;
};

describe('desktop downloads', () => {
  it('saves straight into a folder by default (not asked), in Downloads', () => {
    expect(dl.downloadSettings({})).toEqual({ ask: false, folder: '' });
    expect(dl.downloadSettings(null)).toEqual({ ask: false, folder: '' });
    expect(dl.downloadSettings({ downloads: { ask: true, folder: '/x' } })).toEqual({ ask: true, folder: '/x' });
    expect(dl.downloadSettings({ downloads: { ask: 'yes', folder: 3 } })).toEqual({ ask: false, folder: '' });
  });

  it('uses the chosen folder while it can be written to, else Downloads, else none (then it asks)', () => {
    const ok = new Set(['/home/me/Mail', '/home/me/Downloads']);
    const can = (d: string) => ok.has(d);
    expect(dl.targetFolder({ ask: false, folder: '' }, '/home/me/Downloads', can)).toBe('/home/me/Downloads');
    expect(dl.targetFolder({ ask: false, folder: '/home/me/Mail' }, '/home/me/Downloads', can)).toBe('/home/me/Mail');
    expect(dl.targetFolder({ ask: false, folder: '/gone' }, '/home/me/Downloads', can)).toBe('/home/me/Downloads');
    expect(dl.targetFolder({ ask: false, folder: 'relative' }, '/home/me/Downloads', can)).toBe('/home/me/Downloads');
    expect(dl.targetFolder({ ask: false, folder: '' }, '/nowhere', can)).toBeNull();
  });

  it('never overwrites a file: "name (1).pdf" and so on', () => {
    const taken = new Set([join('/d', 'Plan.pdf'), join('/d', 'Plan (1).pdf')]);
    expect(dl.uniquePath('/d', 'Plan.pdf', (p) => taken.has(p))).toBe(join('/d', 'Plan (2).pdf'));
    expect(dl.uniquePath('/d', 'Notes', () => false)).toBe(join('/d', 'Notes'));
    const dir = mkdtempSync(join(tmpdir(), 'dm-dl-'));
    writeFileSync(join(dir, 'a.txt'), 'x');
    expect(dl.uniquePath(dir, 'a.txt')).toBe(join(dir, 'a (1).txt'));
    expect(dl.writableDir(dir)).toBe(true);
    expect(dl.writableDir(join(dir, 'a.txt'))).toBe(false);
    expect(dl.writableDir(join(dir, 'missing'))).toBe(false);
  });

  it('keeps file names inside the folder and safe on every system', () => {
    expect(dl.safeName('../../etc/passwd')).toBe('passwd');
    expect(dl.safeName('a\\..\\b.pdf')).toBe('b.pdf');
    expect(dl.safeName('Re: Plan | Q1?.pdf')).toBe('Re_ Plan _ Q1_.pdf');
    expect(dl.safeName('Zoë “draft”.pdf')).toBe('Zoë “draft”.pdf');
    expect(dl.safeName('..')).toBe('download');
    expect(dl.safeName('')).toBe('download');
    expect(dl.safeName('name. ')).toBe('name');
  });
});
