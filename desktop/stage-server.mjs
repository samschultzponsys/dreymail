// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-12-22: the JPEG XL worker and libjxl's WebAssembly (saving a message as JPEG XL).

// Puts the DreyMail server into desktop/server, for "Run on this computer": the server bundled
// with its dependencies into three files (the server, its text worker and its JPEG XL worker) and
// libjxl's WebAssembly beside them, the built web app (run
// `npm run build` in the repository first) and the files the server reads at run time.
// electron-builder copies the folder into the app's resources.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const desktop = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(desktop);
const out = path.join(desktop, 'server');
const built = path.join(root, 'dist', 'server', 'server', 'src');

for (const p of [path.join(built, 'index.js'), path.join(root, 'dist', 'web', 'index.html')]) {
  if (!fs.existsSync(p)) throw new Error(`${p} is missing: run "npm run build" in the repository first`);
}
fs.rmSync(out, { recursive: true, force: true });

// Same place as in the repository's build, so the app starts it the same way. The text worker sits
// next to the server: the server finds it beside itself (new URL('./textWorker.js', import.meta.url)).
const serverDir = path.join(out, 'dist', 'server', 'server', 'src');
await build({
  entryPoints: { index: path.join(built, 'index.js'), textWorker: path.join(built, 'cache', 'textWorker.js'), jxlWorker: path.join(built, 'export', 'jxlWorker.js') },
  outdir: serverDir,
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  // Pure JavaScript, nothing compiled: the same files run with Electron's Node on every platform.
  // Dependencies written as CommonJS still find require, __filename and __dirname.
  banner: {
    js: [
      "import { createRequire as __dmCreateRequire } from 'node:module';",
      "import { fileURLToPath as __dmFileURLToPath } from 'node:url';",
      "import { dirname as __dmDirname } from 'node:path';",
      'const require = __dmCreateRequire(import.meta.url);',
      'const __filename = __dmFileURLToPath(import.meta.url);',
      'const __dirname = __dmDirname(__filename);',
    ].join('\n'),
  },
  legalComments: 'linked',
  logLevel: 'warning',
});
// Saving a message as JPEG XL (26.12.45): libjxl's encoder, read from beside the server.
fs.copyFileSync(path.join(root, 'node_modules', '@jsquash', 'jxl', 'codec', 'enc', 'jxl_enc.wasm'), path.join(serverDir, 'jxl_enc.wasm'));
fs.cpSync(path.join(root, 'dist', 'web'), path.join(out, 'dist', 'web'), { recursive: true });
for (const f of ['package.json', 'CHANGES.md', 'LICENSE', 'NOTICE']) fs.copyFileSync(path.join(root, f), path.join(out, f));

const size = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
console.log(`Staged the server in ${out} (${(size(out) / 1e6).toFixed(1)} MB).`);
