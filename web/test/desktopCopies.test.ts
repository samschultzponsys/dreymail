// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Other copies of DreyMail left by earlier installs (26.12.27): found and removed by the desktop app.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

type Copy = { kind: string; version: string; location?: string; uninstall?: string };
type Run = (cmd: string, args: string[]) => Promise<{ code: number; out: string }>;
const copies = createRequire(import.meta.url)('../../desktop/copies.cjs') as {
  findLinuxCopies(run: Run, host?: boolean): Promise<Copy[]>;
  findWindowsCopies(run: Run): Promise<Copy[]>;
  selfKind(kind: string, scope: string | null): string | null;
  otherCopies(list: Copy[], self: { platform: string; kind?: string | null; dir?: string }): Copy[];
  linuxRemoveCommand(kind: string): string[] | null;
  windowsRemoveCommand(c: Copy): string[] | null;
  describe(c: Copy): string;
};

/** A Fedora computer with the rpm, the flatpak for the user and the flatpak system-wide. */
const fedora: Run = async (cmd, args) => {
  const [c, a] = cmd === 'flatpak-spawn' ? [args[1]!, args.slice(2)] : [cmd, args];
  if (c === 'rpm') return { code: 0, out: '14.7.0' };
  if (c === 'dpkg-query') return { code: 127, out: 'not found' };
  if (c === 'flatpak' && a[0] === 'list')
    return { code: 0, out: 'org.gnome.Platform\t46\tsystem\nio.github.samschultzponsys.dreymail\t26.12.26\tuser\nio.github.samschultzponsys.dreymail\t26.11.2\tsystem' };
  return { code: 1, out: '' };
};

describe('other copies of DreyMail', () => {
  it('finds every Linux copy, from the host or from inside the flatpak, and leaves this one out', async () => {
    const found = await copies.findLinuxCopies(fedora);
    expect(found).toEqual([
      { kind: 'rpm', version: '14.7.0' },
      { kind: 'flatpak-user', version: '26.12.26' },
      { kind: 'flatpak-system', version: '26.11.2' },
    ]);
    expect(await copies.findLinuxCopies(fedora, true)).toEqual(found);
    const self = copies.selfKind('flatpak', '--user');
    expect(copies.otherCopies(found, { platform: 'linux', kind: self }).map((c) => c.kind)).toEqual(['rpm', 'flatpak-system']);
    // A copy that can't tell what it is (a development build) removes nothing.
    expect(copies.otherCopies(found, { platform: 'linux', kind: copies.selfKind('unknown', null) })).toEqual([]);
  });

  it("reads flatpak's list with DreyMail's empty version column, piped or as shown on a terminal", async () => {
    // As flatpak prints it into a pipe: single tabs, the empty version kept as an empty column.
    const piped: Run = async (cmd) =>
      cmd === 'flatpak'
        ? { code: 0, out: 'io.github.samschultzponsys.CatFlap\t2.3\tsystem\nio.github.samschultzponsys.dreymail\t\tsystem\nio.github.samschultzponsys.dreymail\t\tuser\nio.mpv.Mpv\t0.42.0\tsystem' }
        : { code: 1, out: '' };
    const found = await copies.findLinuxCopies(piped);
    expect(found).toEqual([
      { kind: 'flatpak-system', version: '' },
      { kind: 'flatpak-user', version: '' },
    ]);
    expect(copies.otherCopies(found, { platform: 'linux', kind: copies.selfKind('flatpak', '--user') })).toEqual([{ kind: 'flatpak-system', version: '' }]);
    expect(copies.describe(found[0]!)).toBe('the Flatpak installed for all users');
    // As shown on a terminal (padded with spaces).
    const shown: Run = async (cmd) =>
      cmd === 'flatpak' ? { code: 0, out: 'io.github.samschultzponsys.dreymail                                     system\nio.github.samschultzponsys.dreymail             26.12.27            user' } : { code: 1, out: '' };
    expect(await copies.findLinuxCopies(shown)).toEqual([
      { kind: 'flatpak-system', version: '' },
      { kind: 'flatpak-user', version: '26.12.27' },
    ]);
  });

  it('counts a deb only when installed, not when only its settings are left', async () => {
    const run = (status: string): Run => async (cmd) => (cmd === 'dpkg-query' ? { code: 0, out: `${status} 26.12.1` } : { code: 1, out: '' });
    expect(await copies.findLinuxCopies(run('ii'))).toEqual([{ kind: 'deb', version: '26.12.1' }]);
    expect(await copies.findLinuxCopies(run('rc'))).toEqual([]);
  });

  it('removes Linux copies without deleting their data', () => {
    expect(copies.linuxRemoveCommand('flatpak-user')).toEqual(['flatpak', 'uninstall', '--user', '-y', '--noninteractive', 'io.github.samschultzponsys.dreymail']);
    expect(copies.linuxRemoveCommand('flatpak-system')).not.toContain('--delete-data');
    expect(copies.linuxRemoveCommand('rpm')![0]).toBe('pkexec');
    expect(copies.linuxRemoveCommand('deb')).toContain('remove');
  });

  it('finds Windows installs for the user and for all users, and keeps the one running', async () => {
    const entry = (dir: string, version: string, extra = '') =>
      `\r\nHKEY_X\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\guid\r\n    DisplayName    REG_SZ    DreyMail ${version}\r\n    DisplayVersion    REG_SZ    ${version}\r\n    UninstallString    REG_SZ    "${dir}\\Uninstall DreyMail.exe" ${extra}\r\n`;
    const run: Run = async (_cmd, args) => {
      if (args[1]!.startsWith('HKCU')) return { code: 0, out: entry('C:\\Users\\sam\\AppData\\Local\\Programs\\DreyMail', '26.12.27', '/currentuser') };
      if (args[1]!.startsWith('HKLM\\Software')) return { code: 0, out: entry('C:\\Program Files\\DreyMail', '1.9', '/allusers') };
      return { code: 1, out: 'ERROR: The system was unable to find the specified registry key or value.' };
    };
    const found = await copies.findWindowsCopies(run);
    expect(found.map((c) => [c.kind, c.version])).toEqual([
      ['windows-user', '26.12.27'],
      ['windows-machine', '1.9'],
    ]);
    const others = copies.otherCopies(found, { platform: 'win32', dir: 'c:\\users\\sam\\appdata\\local\\programs\\dreymail\\' });
    expect(others.map((c) => c.version)).toEqual(['1.9']);
    expect(copies.windowsRemoveCommand(others[0]!)).toEqual(['C:\\Program Files\\DreyMail\\Uninstall DreyMail.exe', '/allusers', '/S']);
    expect(copies.describe(others[0]!)).toBe('the copy installed for all users, version 1.9 (C:\\Program Files\\DreyMail)');
  });
});
