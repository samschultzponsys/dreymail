// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// A message saved as a JPEG XL picture (26.12.45): the browser draws the message as a PNG (its
// page may not run WebAssembly), and the server turns that into JPEG XL with libjxl (WebAssembly).

import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const require = createRequire(import.meta.url);
/** The biggest picture taken (pixels): about a 1640 × 20000 message. */
export const MAX_PIXELS = 1640 * 20_000;

type Encode = (data: { data: Uint8ClampedArray; width: number; height: number; colorSpace?: string }, opts: { quality?: number; effort?: number }) => Promise<ArrayBuffer>;
let encoder: Promise<Encode> | null = null;
/** Node's WebAssembly (the server's TypeScript setup has no DOM types for it). */
const wasm = (globalThis as unknown as { WebAssembly: { compile(bytes: Uint8Array): Promise<unknown> } }).WebAssembly;

function loadEncoder(): Promise<Encode> {
  encoder ??= (async () => {
    // The single-threaded build, compiled from the file (Node's fetch can't read file: URLs): beside
    // this file where the desktop app's bundled server keeps it, else in node_modules.
    const beside = fileURLToPath(new URL('./jxl_enc.wasm', import.meta.url));
    const file = fs.existsSync(beside) ? beside : require.resolve('@jsquash/jxl/codec/enc/jxl_enc.wasm');
    const mod = await wasm.compile(fs.readFileSync(file));
    const lib = (await import('@jsquash/jxl/encode.js')) as unknown as { default: Encode; init: (m: unknown) => Promise<unknown> };
    await lib.init(mod);
    return lib.default;
  })();
  encoder.catch(() => (encoder = null));
  return encoder;
}

export class ExportError extends Error {}

/** PNG bytes → JPEG XL bytes. */
export async function pngToJxl(png: Buffer, quality = 90): Promise<Buffer> {
  let img: PNG;
  try {
    img = PNG.sync.read(png);
  } catch {
    throw new ExportError('Not a PNG picture');
  }
  if (img.width * img.height > MAX_PIXELS) throw new ExportError('The picture is too large');
  const encode = await loadEncoder();
  const data = new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  const out = await encode({ data, width: img.width, height: img.height, colorSpace: 'srgb' }, { quality, effort: 3 });
  return Buffer.from(out);
}
