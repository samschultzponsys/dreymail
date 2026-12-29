// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// An event's message or location to read, with links that open (26.12.50). React escapes the text.

import { composeUrl } from '../mailto';
import { noteParts } from '../noteText';

export function NoteText({ text }: { text: string }) {
  return (
    <>
      {noteParts(text).map((p, i) =>
        typeof p === 'string' ? (
          p
        ) : (
          <a key={i} href={p.mailto ? composeUrl(p.href, window.location.origin) : p.href} target="_blank" rel="noopener noreferrer nofollow" title={p.href}>
            {p.text}
          </a>
        ),
      )}
    </>
  );
}
