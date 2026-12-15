// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Other copies of DreyMail on this computer (26.12.27). Installs that were never upgraded in place
// pile up: on Linux the rpm or deb next to a flatpak, or the flatpak both for the user (DreyMail's
// own commands) and system-wide (opening the .flatpak file in a software center); on Windows an
// install "for all users" next to one "just for me". Each has its own menu entry and its own
// updates. The running copy finds the others and offers to remove them. No Electron here, so it can
// be tested on its own; `run(cmd, args)` resolves { code, out }.
'use strict';

const APP_ID = 'io.github.samschultzponsys.dreymail';

/** What a copy is called in the list shown to the user. */
const LABELS = {
  rpm: 'the rpm package (dnf)',
  deb: 'the deb package (apt)',
  'flatpak-user': 'the Flatpak installed for you',
  'flatpak-system': 'the Flatpak installed for all users',
  'windows-user': 'the copy installed just for you',
  'windows-machine': 'the copy installed for all users',
};

/** `flatpak list --app --columns=application,version,installation` → DreyMail's flatpaks. */
function parseFlatpakList(out) {
  const copies = [];
  for (const line of String(out).split('\n')) {
    // Piped, columns are split by single tabs, and an empty one stays empty (DreyMail's flatpak has
    // no version listed: "id<TAB><TAB>system"); on a terminal by runs of spaces, an empty one vanishing.
    // So: the id first, the installation last, the version only if there is something between.
    const fields = line.includes('\t') ? line.split('\t').map((f) => f.trim()) : line.trim().split(/\s{2,}/);
    const id = fields[0];
    if (id !== APP_ID || fields.length < 2) continue;
    const where = (fields[fields.length - 1] || '').toLowerCase();
    const version = fields.length > 2 ? fields.slice(1, -1).join(' ').trim() : '';
    if (where === 'user') copies.push({ kind: 'flatpak-user', version });
    else if (where === 'system') copies.push({ kind: 'flatpak-system', version });
  }
  return copies;
}

/**
 * Every DreyMail on this Linux computer. Asked on the host: from inside the flatpak, `host` puts
 * flatpak-spawn --host in front of each command (the sandbox sees neither rpm, dpkg nor the
 * other installation).
 */
async function findLinuxCopies(run, host = false) {
  const on = (cmd, args) => (host ? run('flatpak-spawn', ['--host', cmd, ...args]) : run(cmd, args));
  const copies = [];
  const rpm = await on('rpm', ['-q', '--qf', '%{VERSION}\\n', 'dreymail']);
  if (rpm.code === 0 && /^\d/.test(rpm.out)) copies.push({ kind: 'rpm', version: rpm.out.split('\n')[0].trim() });
  // "ii" only: a package removed with its settings kept (rc) isn't installed.
  const deb = await on('dpkg-query', ['-W', '-f=${db:Status-Abbrev} ${Version}\\n', 'dreymail']);
  const debLine = deb.code === 0 ? /^ii\s+(\S+)/m.exec(deb.out) : null;
  if (debLine) copies.push({ kind: 'deb', version: debLine[1] });
  const flatpaks = await on('flatpak', ['list', '--app', '--columns=application,version,installation']);
  if (flatpaks.code === 0) copies.push(...parseFlatpakList(flatpaks.out));
  return copies;
}

/** This copy's kind in the list: installKind (update.cjs) and, for a flatpak, '--user' or '--system'. */
function selfKind(installKind, flatpakScope) {
  if (installKind === 'flatpak') return flatpakScope === '--system' ? 'flatpak-system' : 'flatpak-user';
  if (installKind === 'rpm' || installKind === 'deb') return installKind;
  return null;
}

/** The command that removes a Linux copy (run on the host). Settings stay: none of these delete data. */
function linuxRemoveCommand(kind) {
  switch (kind) {
    case 'flatpak-user':
      return ['flatpak', 'uninstall', '--user', '-y', '--noninteractive', APP_ID];
    case 'flatpak-system':
      // flatpak asks for the password itself (polkit) for a system-wide install.
      return ['flatpak', 'uninstall', '--system', '-y', '--noninteractive', APP_ID];
    case 'rpm':
      // pkexec asks for the password; whichever of dnf, zypper or rpm the system has.
      return ['pkexec', 'sh', '-c', 'if command -v dnf >/dev/null; then dnf remove -y dreymail; elif command -v zypper >/dev/null; then zypper --non-interactive remove dreymail; else rpm -e dreymail; fi'];
    case 'deb':
      return ['pkexec', 'env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'remove', '-y', 'dreymail'];
    default:
      return null;
  }
}

// ---- Windows ------------------------------------------------------------------------------------

const UNINSTALL_KEYS = [
  ['HKCU', 'windows-user'],
  ['HKLM', 'windows-machine'],
  ['HKLM\\SOFTWARE\\WOW6432Node', 'windows-machine'],
];

/**
 * `reg query <root>\Software\Microsoft\Windows\CurrentVersion\Uninstall /s /f DreyMail /d` →
 * DreyMail's entries (the installer names them "DreyMail <version>").
 */
function parseRegQuery(out, kind) {
  const copies = [];
  let cur = null;
  const flush = () => {
    if (cur && /^DreyMail\b/.test(cur.DisplayName || '') && (cur.UninstallString || cur.QuietUninstallString)) {
      const uninstall = cur.QuietUninstallString || cur.UninstallString;
      // No InstallLocation: the uninstaller's folder is where it's installed.
      const exe = (/^\s*"([^"]+)"/.exec(uninstall) || /^\s*(\S+)/.exec(uninstall) || [])[1] || '';
      copies.push({
        kind,
        version: cur.DisplayVersion || '',
        location: cur.InstallLocation || exe.replace(/[\\/][^\\/]*$/, ''),
        uninstall,
        quiet: !!cur.QuietUninstallString,
      });
    }
    cur = null;
  };
  for (const raw of String(out).split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (/^HKEY_/i.test(line)) {
      flush();
      cur = {};
      continue;
    }
    const m = /^\s+(\w+)\s+REG_\w+\s+(.*)$/.exec(line);
    if (m && cur) cur[m[1]] = m[2].trim();
  }
  flush();
  return copies;
}

async function findWindowsCopies(run) {
  const copies = [];
  const seen = new Set();
  for (const [root, kind] of UNINSTALL_KEYS) {
    const key = `${root}${root.includes('\\') ? '' : '\\Software'}\\Microsoft\\Windows\\CurrentVersion\\Uninstall`;
    const res = await run('reg', ['query', key, '/s', '/f', 'DreyMail', '/d']);
    if (res.code !== 0) continue;
    for (const c of parseRegQuery(res.out, kind)) {
      const id = `${c.kind}|${c.location.toLowerCase()}`;
      if (!seen.has(id)) copies.push(c);
      seen.add(id);
    }
  }
  return copies;
}

/** Windows paths compare without case and trailing backslashes. */
const samePath = (a, b) => String(a).replace(/[\\/]+$/, '').toLowerCase() === String(b).replace(/[\\/]+$/, '').toLowerCase();

/** `"C:\…\Uninstall DreyMail.exe" /currentuser` → the program and its arguments, run silently. */
function windowsRemoveCommand(copy) {
  const m = /^\s*"([^"]+)"\s*(.*)$/.exec(copy.uninstall) || /^\s*(\S+)\s*(.*)$/.exec(copy.uninstall);
  if (!m) return null;
  const args = m[2] ? m[2].split(/\s+/).filter(Boolean) : [];
  if (!args.some((a) => a.toUpperCase() === '/S')) args.push('/S');
  return [m[1], ...args];
}

/** The copies that aren't this one. On Windows this one is the entry installed where it runs from. */
function otherCopies(copies, self) {
  // A copy whose folder can't be told is left alone rather than risk removing this one.
  if (self.platform === 'win32') return copies.filter((c) => c.location && !samePath(c.location, self.dir));
  return self.kind ? copies.filter((c) => c.kind !== self.kind) : [];
}

/** One line per copy for the dialog. */
function describe(copy) {
  return `${LABELS[copy.kind] || copy.kind}${copy.version ? `, version ${copy.version}` : ''}${copy.location ? ` (${copy.location})` : ''}`;
}

module.exports = { APP_ID, parseFlatpakList, findLinuxCopies, selfKind, linuxRemoveCommand, parseRegQuery, findWindowsCopies, windowsRemoveCommand, otherCopies, describe, samePath };
