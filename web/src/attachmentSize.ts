// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { formatSize } from './util';

/** Many mail servers refuse larger mail (Outlook.com's limit; plenty of workplace servers). */
export const WIDELY_ACCEPTED_BYTES = 20 * 1024 * 1024;

export interface AttachmentSizeCheck {
  level: 'ok' | 'warn' | 'over';
  text: string;
}

/**
 * What the composer says about its attachments' size. `uploadBytes` are the files picked on this
 * device (what the server's upload limit counts); `totalBytes` adds attachments carried over from
 * a forwarded message or saved draft (what the recipient's server receives).
 */
export function attachmentSizeCheck(uploadBytes: number, totalBytes: number, maxUploadBytes: number): AttachmentSizeCheck {
  const total = formatSize(totalBytes);
  if (maxUploadBytes > 0 && uploadBytes > maxUploadBytes) {
    return { level: 'over', text: `${total}: too large to send (the limit is ${formatSize(maxUploadBytes)}). Remove some, or send them in more than one email.` };
  }
  if (totalBytes > WIDELY_ACCEPTED_BYTES) {
    return { level: 'warn', text: `${total}: some mail servers (Outlook.com, many workplaces) refuse mail over ${formatSize(WIDELY_ACCEPTED_BYTES)}.` };
  }
  return { level: 'ok', text: `${total} in all` };
}
