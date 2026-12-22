// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Settings → Saved files (26.12.48).

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { SavedFiles } from '../src/components/SettingsDialog';

const g = globalThis as { dreymailDesktop?: unknown };
afterEach(() => {
  delete g.dreymailDesktop;
});
const render = (desktop: boolean, android = false) => renderToStaticMarkup(createElement(SavedFiles, { desktop, android }));

describe('Saved files setting', () => {
  it('desktop app: saves straight into Downloads by default, with the folder shown', () => {
    g.dreymailDesktop = { downloads: { ask: false, folder: '/home/me/Downloads', isDefault: true, writable: true }, setDownloads: async () => null };
    const html = render(true);
    expect(html).toMatch(/<input type="checkbox" checked=""[^>]*\/>Save straight into a folder, without asking/);
    expect(html).toContain('/home/me/Downloads');
    expect(html).toContain('Change folder');
    expect(html).not.toContain('Use Downloads');
  });
  it('desktop app: a chosen folder can go back to Downloads; asking is said so', () => {
    g.dreymailDesktop = { downloads: { ask: true, folder: '/home/me/Mail', isDefault: false, writable: true }, setDownloads: async () => null };
    const html = render(true);
    expect(html).not.toMatch(/checked=""/);
    expect(html).toContain('Use Downloads');
    expect(html).toContain('asks where to save');
  });
  it('desktop app: says when the folder cannot be written to', () => {
    g.dreymailDesktop = { downloads: { ask: false, folder: '/mnt/gone', isDefault: false, writable: false }, setDownloads: async () => null };
    expect(render(true)).toContain('can’t write to this folder');
  });
  it('older desktop app, Android and the browser explain where files go', () => {
    g.dreymailDesktop = {};
    expect(render(true)).toContain('Update the desktop app');
    delete g.dreymailDesktop;
    expect(render(false, true)).toContain('Downloads folder');
    expect(render(false)).toContain('browser’s download settings');
  });
});
