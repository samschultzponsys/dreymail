// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Encodes one JPEG XL picture off the server's own thread (26.12.45): a long message takes a few
// seconds, and the server keeps answering everyone else meanwhile.

import { parentPort, workerData } from 'node:worker_threads';
import { pngToJxl } from './jxlEncode.js';

const { png, quality } = workerData as { png: Uint8Array; quality: number };
pngToJxl(Buffer.from(png), quality).then(
  (out) => parentPort?.postMessage({ out }),
  (err: Error) => parentPort?.postMessage({ error: err.message, known: err.name === 'ExportError' || err.constructor.name === 'ExportError' }),
);
