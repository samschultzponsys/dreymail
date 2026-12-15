// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Going somewhere in the app from a component that has no access to the router (26.12.23): the
// answer to a question opening its source message, the command palette opening a folder.

import { buildUrl, HOME } from './routing';

export const GO_EVENT = 'dreymail:go';

/** Shows this in-app URL (like /mail/<account>/INBOX?open=…). */
export function goTo(url: string) {
  window.dispatchEvent(new CustomEvent<string>(GO_EVENT, { detail: url }));
}

/** The URL of a message, opened from its own folder. */
export function messageUrl(m: { accountId: string; folder: string; uid: number; uidValidity: string }): string {
  return buildUrl({ ...HOME, accountId: m.accountId, folder: m.folder, open: { accountId: m.accountId, uidValidity: m.uidValidity, uid: m.uid, folder: m.folder } });
}
