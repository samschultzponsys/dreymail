// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-27: the flatpak download address uses the whole calendar tag.
// Modified by samschultzponsys, 2026-11-30: one-click deb and rpm updates (installAsset).
// Modified by samschultzponsys, 2026-12-14: an update is offered once its file is attached (packageReady).

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const update = createRequire(import.meta.url)('../../desktop/update.cjs') as {
  isNewer(a: string, b: string): boolean;
  displayVersion(v: string): string;
  detectInstall(platform: string, execPath: string, probe: { env(n: string): string | undefined; exists(p: string): boolean; owns(t: string, p: string): boolean }): string;
  assetName(kind: string, version: string, arch: string): string | null;
  downloadUrl(release: { tag_name: string; html_url: string; assets: { name: string; browser_download_url: string }[] }, kind: string, arch: string): string;
  upgradeInstructions(kind: string, version: string, arch: string): { text: string; command: string | null; fallback?: { text: string; command: string } };
  fetchLatest(f: typeof fetch): Promise<unknown>;
  packageReady(release: { tag_name: string; assets: { name: string }[] }, kind: string, arch: string): boolean;
  installAsset(release: { tag_name: string; assets: { name: string; browser_download_url: string; digest?: string }[] }, kind: string, arch: string): { name: string; url: string; sha256: string } | null;
};

const probe = (over: Partial<{ env: Record<string, string>; files: string[]; dpkg: boolean; rpm: boolean }> = {}) => ({
  env: (n: string) => over.env?.[n],
  exists: (p: string) => (over.files ?? []).includes(p),
  owns: (t: string) => (t === 'dpkg' ? !!over.dpkg : !!over.rpm),
});

describe('desktop app updates', () => {
  it('compares two-part versions, including the rollover after .9', () => {
    expect(update.isNewer('v1.8', '1.7.0')).toBe(true);
    expect(update.isNewer('v2.0', '1.9.0')).toBe(true);
    expect(update.isNewer('v1.7', '1.7.0')).toBe(false);
    expect(update.isNewer('v1.6', '1.7.0')).toBe(false);
    expect(update.isNewer('nonsense', '1.7.0')).toBe(false);
    expect(update.displayVersion('1.7.0')).toBe('1.7');
    // Calendar versions YY.M.N since 26.11: compared and named whole.
    expect(update.isNewer('v26.11.0', '14.7.0')).toBe(true);
    expect(update.isNewer('v26.11.3', '26.11.2')).toBe(true);
    expect(update.isNewer('v26.11.2', '26.11.2')).toBe(false);
    expect(update.isNewer('v26.12.0', '26.11.9')).toBe(true);
    expect(update.displayVersion('26.11.0')).toBe('26.11.0');
  });

  it('tells flatpak, deb, rpm and Windows installs apart', () => {
    expect(update.detectInstall('linux', '/app/dreymail', probe({ env: { FLATPAK_ID: 'io.github.x' } }))).toBe('flatpak');
    expect(update.detectInstall('linux', '/app/dreymail', probe({ files: ['/.flatpak-info'] }))).toBe('flatpak');
    expect(update.detectInstall('linux', '/opt/DreyMail/dreymail', probe({ dpkg: true }))).toBe('deb');
    expect(update.detectInstall('linux', '/opt/DreyMail/dreymail', probe({ rpm: true }))).toBe('rpm');
    expect(update.detectInstall('linux', '/home/me/dreymail', probe())).toBe('unknown');
    expect(update.detectInstall('win32', 'C:\\DreyMail.exe', probe())).toBe('windows');
  });

  it('names the right file with the version in it, and gives the exact upgrade command', () => {
    expect(update.assetName('rpm', 'v1.8', 'x64')).toBe('DreyMail-1.8-x86_64.rpm');
    expect(update.assetName('deb', 'v1.8', 'x64')).toBe('DreyMail-1.8-amd64.deb');
    expect(update.assetName('flatpak', 'v1.8', 'x64')).toBe('DreyMail-1.8-x86_64.flatpak');
    expect(update.assetName('windows', 'v1.8', 'x64')).toBe('DreyMail-Setup-1.8-x64.exe');
    expect(update.assetName('windows', 'v26.11.2', 'x64')).toBe('DreyMail-Setup-26.11.2-x64.exe');
    expect(update.assetName('deb', 'v26.11.2', 'x64')).toBe('DreyMail-26.11.2-amd64.deb');
    // Flatpak: one command downloads and installs; downloading by hand is the fallback.
    const flatpak = update.upgradeInstructions('flatpak', 'v1.8', 'x64');
    expect(flatpak.command).toBe(
      'curl -fL -o /tmp/DreyMail-1.8-x86_64.flatpak https://github.com/samschultzponsys/dreymail/releases/download/v1.8/DreyMail-1.8-x86_64.flatpak && flatpak install --user --reinstall -y /tmp/DreyMail-1.8-x86_64.flatpak' +
        ' && { flatpak kill io.github.samschultzponsys.dreymail 2>/dev/null; sleep 1; setsid -f flatpak run io.github.samschultzponsys.dreymail >/dev/null 2>&1; }',
    );
    expect(flatpak.fallback?.command).toMatch(/^flatpak install --user --reinstall -y "\$\(xdg-user-dir DOWNLOAD 2>\/dev\/null \|\| echo ~\/Downloads\)\/DreyMail-1\.8-x86_64\.flatpak" && \{ flatpak kill /);
    expect(update.upgradeInstructions('deb', 'v1.8', 'x64').command).toBe('sudo apt install ./DreyMail-1.8-amd64.deb');
    expect(update.upgradeInstructions('rpm', 'v1.8', 'x64').command).toBe('sudo dnf install ./DreyMail-1.8-x86_64.rpm');
    expect(update.upgradeInstructions('windows', 'v1.8', 'x64').command).toBeNull();
  });

  it('links the matching release asset, or the release page when there is none', () => {
    const release = {
      tag_name: 'v1.8',
      html_url: 'https://github.com/samschultzponsys/dreymail/releases/tag/v1.8',
      assets: [{ name: 'DreyMail-1.8-x86_64.rpm', browser_download_url: 'https://example.test/rpm' }],
    };
    expect(update.downloadUrl(release, 'rpm', 'x64')).toBe('https://example.test/rpm');
    expect(update.downloadUrl(release, 'deb', 'x64')).toBe(release.html_url);
  });

  it('treats an unreachable GitHub as "no answer", not an error', async () => {
    expect(await update.fetchLatest((() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)).toBeNull();
    const ok = (async () => ({ ok: true, json: async () => ({ tag_name: 'v1.8', assets: [] }) })) as unknown as typeof fetch;
    expect(await update.fetchLatest(ok)).toMatchObject({ tag_name: 'v1.8' });
  });

  it('downloads a calendar release from its whole tag (14.7 asked for v26.11, which does not exist)', () => {
    const flatpak = update.upgradeInstructions('flatpak', 'v26.11.1', 'x64') as { command: string };
    expect(flatpak.command).toContain('/releases/download/v26.11.1/DreyMail-26.11.1-x86_64.flatpak');
  });

  it('installs deb and rpm updates in one click only with the checksum GitHub recorded (26.11.7)', () => {
    const sum = 'c116a6a8c64a7cd6aa29494a7e2ee0980f3f68888ad95f78af47ca79beef4712';
    const dl = (n: string) => `https://github.com/samschultzponsys/dreymail/releases/download/v26.11.7/${n}`;
    const release = {
      tag_name: 'v26.11.7',
      assets: [
        { name: 'DreyMail-26.11.7-x86_64.rpm', browser_download_url: dl('DreyMail-26.11.7-x86_64.rpm'), digest: `sha256:${sum}` },
        { name: 'DreyMail-26.11.7-amd64.deb', browser_download_url: dl('DreyMail-26.11.7-amd64.deb') },
        { name: 'DreyMail-26.11.7-x86_64.flatpak', browser_download_url: dl('DreyMail-26.11.7-x86_64.flatpak'), digest: `sha256:${sum}` },
      ],
    };
    expect(update.installAsset(release, 'rpm', 'x64')).toEqual({ name: 'DreyMail-26.11.7-x86_64.rpm', url: dl('DreyMail-26.11.7-x86_64.rpm'), sha256: sum });
    // No checksum on the release: the command, as before.
    expect(update.installAsset(release, 'deb', 'x64')).toBeNull();
    // The flatpak too (26.12.2); Windows has its own way.
    expect(update.installAsset(release, 'flatpak', 'x64')).toEqual({ name: 'DreyMail-26.11.7-x86_64.flatpak', url: dl('DreyMail-26.11.7-x86_64.flatpak'), sha256: sum });
    expect(update.installAsset(release, 'windows', 'x64')).toBeNull();
    // Only from GitHub.
    const elsewhere = { ...release, assets: [{ ...release.assets[0]!, browser_download_url: 'https://example.com/DreyMail-26.11.7-x86_64.rpm' }] };
    expect(update.installAsset(elsewhere, 'rpm', 'x64')).toBeNull();
  });

  it('offers an update only once its file is attached (GitHub publishes the release before the desktop files are built)', () => {
    const early = { tag_name: 'v26.12.16', assets: [{ name: 'DreyMail-26.12.16.apk' }, { name: 'DreyMail-Setup-26.12.16-x64.exe' }] };
    expect(update.packageReady(early, 'flatpak', 'x64')).toBe(false);
    expect(update.packageReady(early, 'deb', 'x64')).toBe(false);
    expect(update.packageReady(early, 'windows', 'x64')).toBe(true);
    const done = { ...early, assets: [...early.assets, { name: 'DreyMail-26.12.16-x86_64.flatpak' }] };
    expect(update.packageReady(done, 'flatpak', 'x64')).toBe(true);
    // A build DreyMail can't name a file for (development) isn't held back.
    expect(update.packageReady(early, 'dev', 'x64')).toBe(true);
  });
});
