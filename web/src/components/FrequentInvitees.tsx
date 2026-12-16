// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Frequently invited people (26.12.32): a list kept in Settings → General that shows as checkboxes
// in the event editor for a quick invite, with people recommended from those you invite and write
// to most underneath.

import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { Attendee } from '../../../shared/calendar';
import type { AccountView, Preferences } from '../../../shared/types';
import { isAddress, splitAddresses } from '../addresses';
import { api, fetchJson } from '../api';
import { AddressField } from './AddressField';

/** "Name <a@b>" or "a@b" as a guest. */
export function guestOf(entry: string): Attendee | null {
  if (!isAddress(entry)) return null;
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(entry);
  const email = (m ? m[2]! : entry).trim().toLowerCase();
  return { email, name: m ? m[1]!.trim() : '', status: 'needs-action' };
}

/** "Name <a@b>", or the address alone. */
const entryOf = (p: { name: string; address: string }) => (p.name ? `${p.name.replace(/[<>"]/g, '')} <${p.address}>` : p.address);

const recommendedQuery = { queryKey: ['invitees-recommended'], queryFn: () => fetchJson<{ name: string; address: string }[]>('GET', '/api/invitees/recommended'), staleTime: 300_000 };

/** The people from the list (and recommended ones not on it), as guests to tick, without duplicates. */
export function inviteeChoices(list: string[], recommended: { name: string; address: string }[], max = 6): { frequent: Attendee[]; recommended: Attendee[] } {
  const frequent: Attendee[] = [];
  for (const e of list) {
    const g = guestOf(e);
    if (g && !frequent.some((x) => x.email === g.email)) frequent.push(g);
  }
  const rec: Attendee[] = [];
  for (const r of recommended) {
    const email = r.address.toLowerCase();
    if (frequent.some((x) => x.email === email) || rec.some((x) => x.email === email)) continue;
    if (rec.length < max) rec.push({ email, name: r.name, status: 'needs-action' });
  }
  return { frequent, recommended: rec };
}

/** In the event editor: tick people to invite them. */
export function FrequentInviteesPicker({ guests, onToggle }: { guests: Attendee[]; onToggle: (g: Attendee, on: boolean) => void }) {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: Infinity });
  const rec = useQuery(recommendedQuery);
  const { frequent, recommended } = inviteeChoices(me.data?.preferences.frequentInvitees ?? [], rec.data ?? []);
  if (!frequent.length && !recommended.length) return null;
  const box = (g: Attendee) => {
    const on = guests.some((x) => x.email === g.email);
    return (
      <label key={g.email} className="check" title={g.email}>
        <input type="checkbox" checked={on} onChange={(e) => onToggle(g, e.target.checked)} />
        <span className="ev-invitee-name">{g.name || g.email}</span>
      </label>
    );
  };
  return (
    <div className="ev-invitees">
      {frequent.length > 0 && (
        <>
          <div className="hint">Frequent</div>
          <div className="ev-invitee-boxes">{frequent.map(box)}</div>
        </>
      )}
      {recommended.length > 0 && (
        <>
          <div className="hint">Recommended{frequent.length ? '' : ' (add people you invite often in Settings → General)'}</div>
          <div className="ev-invitee-boxes">{recommended.map(box)}</div>
        </>
      )}
    </div>
  );
}

/** Settings → General: the people to invite often. */
export function FrequentInviteesSettings({ prefs, save, accounts }: { prefs: Preferences; save: (p: Preferences) => void; accounts: AccountView[] }) {
  const list = prefs.frequentInvitees ?? [];
  const [typed, setTyped] = useState('');
  const rec = useQuery(recommendedQuery);
  const { recommended } = inviteeChoices(list, rec.data ?? [], 8);
  const add = (entries: string[]) => {
    const next = [...list];
    for (const e of entries) {
      const g = guestOf(e);
      if (g && !next.some((x) => guestOf(x)?.email === g.email)) next.push(e.trim());
    }
    if (next.length !== list.length) save({ ...prefs, frequentInvitees: next.slice(0, 50) });
  };
  const addTyped = () => {
    const { done, draft } = splitAddresses(typed);
    add([...done, draft]);
    setTyped('');
  };
  return (
    <div className="invitees-settings">
      <div className="label">People you invite often</div>
      <div className="hint">They show as checkboxes when you make an event, for a quick invite; people recommended from those you invite and write to most show underneath.</div>
      {list.length > 0 && (
        <div className="invitees-chips">
          {list.map((e) => (
            <span key={e} className="chip">
              {e}
              <button className="icon-btn" aria-label={`Remove ${e}`} onClick={() => save({ ...prefs, frequentInvitees: list.filter((x) => x !== e) })}>
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="invitee-add">
        <div className="ev-guests-field">
          <AddressField label="Add" value={typed} onChange={setTyped} from={accounts[0]?.id ?? ''} />
        </div>
        <button className="btn" disabled={!typed.trim()} onClick={addTyped}>
          Add
        </button>
      </div>
      {recommended.length > 0 && (
        <div className="invitees-chips">
          <span className="hint">Recommended:</span>
          {recommended.map((g) => (
            <button key={g.email} className="chip" title={g.email} onClick={() => add([entryOf({ name: g.name, address: g.email })])}>
              <Plus size={12} /> {g.name || g.email}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
