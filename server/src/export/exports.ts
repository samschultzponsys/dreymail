// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Saving a message as a picture, PDF or Word file (26.12.45), the server's part: JPEG XL encoding
// (in a worker thread when the server runs from its build), and holding a finished file for a few
// minutes so the Android app can download it (its download manager only fetches web addresses).

import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { ExportError, pngToJxl } from './jxlEncode.js';

export { ExportError };

/** JPEG XL from a PNG, in a worker when one can start (from the build), else on this thread. */
export function encodeJxl(png: Buffer, quality = 90): Promise<Buffer> {
  const file = new URL('./jxlWorker.js', import.meta.url);
  if (!fs.existsSync(fileURLToPath(file))) return pngToJxl(png, quality);
  return new Promise((resolve, reject) => {
    const w = new Worker(file, { workerData: { png, quality } });
    w.once('message', (m: { out?: Uint8Array; error?: string; known?: boolean }) => {
      void w.terminate();
      if (m.out) resolve(Buffer.from(m.out));
      else reject(m.known ? new ExportError(m.error ?? 'Could not make the picture') : new Error(m.error ?? 'Could not make the picture'));
    });
    w.once('error', (err) => reject(err));
  });
}

export interface HeldFile {
  userId: string;
  name: string;
  type: string;
  body: Buffer;
  until: number;
}

/** Finished files waiting to be downloaded: per user, 10 minutes, 100 MB in all. */
export class HeldFiles {
  private readonly files = new Map<string, HeldFile>();
  constructor(
    private readonly ttlMs = 10 * 60_000,
    private readonly maxBytes = 100 * 1024 * 1024,
    private readonly now = () => Date.now(),
  ) {}

  hold(userId: string, name: string, type: string, body: Buffer): string {
    this.sweep();
    let total = body.length;
    for (const f of this.files.values()) total += f.body.length;
    // Oldest first, until the new one fits.
    for (const [k, f] of this.files) {
      if (total <= this.maxBytes) break;
      total -= f.body.length;
      this.files.delete(k);
    }
    if (total > this.maxBytes) throw new ExportError('The file is too large');
    const token = crypto.randomBytes(24).toString('base64url');
    this.files.set(token, { userId, name, type, body, until: this.now() + this.ttlMs });
    return token;
  }

  take(userId: string, token: string): HeldFile | null {
    this.sweep();
    const f = this.files.get(token);
    return f && f.userId === userId ? f : null;
  }

  private sweep() {
    const t = this.now();
    for (const [k, f] of this.files) if (f.until <= t) this.files.delete(k);
  }
}

/** A file name without path parts or characters file systems refuse. */
export function safeFileName(name: string, fallback = 'message'): string {
  const clean = name
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim()
    .slice(0, 150);
  return clean && !/^\.+$/.test(clean) ? clean : fallback;
}

/** Content-Disposition for a download, with a plain fallback and the UTF-8 name (RFC 6266). */
export function attachmentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, "'");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
