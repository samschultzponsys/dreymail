// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The cleanup's AI sort (26.12.31): no rules, the AI reads each message and picks its folder, in
// any folders you choose (also ones mail was already sorted into). Afterwards it suggests rules
// from what it did, in the order they should be checked, with your own rules placed among them.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Minimize2, Play, RotateCcw, Sparkles, Square, Wand2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ACCURACY_LEVELS } from '../../../shared/aiProviders';
import type { AiSortStatus, AssistantRule, OrderedRule, RuleAction, RuleInput } from '../../../shared/assistant';
import { api } from '../api';

const LIMITS = [100, 250, 500, 1000, 2500, 5000, 10000, 20000];

const actionText = (a: RuleAction) => (a.type === 'move' ? `move to ${a.folder}` : a.type === 'label' ? `label ${a.name}` : a.type);

export function AiSortPanel({
  accountId,
  hasConnection,
  accuracy,
  dailyLimit,
  onRules,
  onBackground,
}: {
  accountId: string;
  hasConnection: boolean;
  /** The mailbox's own accuracy setting: what a run reads unless changed here. */
  accuracy: number;
  dailyLimit: number;
  onRules: (r: AssistantRule[]) => void;
  onBackground: () => void;
}) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['ai', 'aisort', accountId],
    queryFn: () => api.aiSort(accountId),
    refetchInterval: (q) => (q.state.data?.running ? 1500 : false),
  });
  const folderList = useQuery({ queryKey: ['ai', 'aisort-folders', accountId], queryFn: () => api.aiSortFolders(accountId), enabled: hasConnection, staleTime: 30_000 });
  const s = status.data;
  const last = s?.options;
  const [picked, setPicked] = useState<Set<string>>(new Set(['INBOX']));
  const [focus, setFocus] = useState('');
  const [limit, setLimit] = useState(1000);
  const [reads, setReads] = useState(Math.max(accuracy, 1));
  const [newFolders, setNewFolders] = useState(false);
  const [parent, setParent] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // The last run's choices, to start from.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loaded || !last) return;
    setLoaded(true);
    setPicked(new Set(last.folders));
    setFocus(last.focus);
    setLimit(last.limit);
    setReads(last.accuracy);
    setNewFolders(last.newFolders);
    setParent(last.parent);
  }, [last, loaded]);
  // New rules ticked to add (by position in the suggestions).
  const [skip, setSkip] = useState<Set<number>>(new Set());

  const show = (st: AiSortStatus) => {
    qc.setQueryData(['ai', 'aisort', accountId], st);
    void qc.invalidateQueries({ queryKey: ['ai', 'aisorts'] });
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const folders = folderList.data ?? [];
  const toggle = (f: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });
  const start = () =>
    run(async () => {
      setSkip(new Set());
      show(await api.aiSortStart(accountId, { folders: folders.filter((f) => picked.has(f)), limit, focus, newFolders, parent, accuracy: reads }));
    });
  const pct = s && s.total ? Math.round((s.done / s.total) * 100) : 0;
  const level = ACCURACY_LEVELS.find((l) => l.level === reads) ?? ACCURACY_LEVELS[0];
  const suggestions = s?.suggestions ?? null;
  const newCount = suggestions ? suggestions.filter((x, i) => 'rule' in x && !skip.has(i)).length : 0;

  const applyOrder = () =>
    run(async () => {
      const items: ({ existing: string } | { rule: RuleInput })[] = [];
      suggestions!.forEach((x, i) => {
        if ('existing' in x) items.push({ existing: x.existing });
        else if (!skip.has(i)) {
          const { evidence: _e, matches: _m, matchesEstimated: _x, ...rule } = x.rule;
          items.push({ rule });
        }
      });
      onRules(await api.aiSortApplyOrder(accountId, items));
      show(await api.aiSort(accountId));
      setNote({ ok: true, text: `${newCount} rule${newCount === 1 ? '' : 's'} added, and your rules put in this order. New mail is sorted by them from now on.` });
    });

  return (
    <div>
      <label className="label">
        <Wand2 size={14} /> Let the AI sort (no rules)
      </label>
      <div className="hint">
        The AI reads each message and moves it to the folder it belongs in, without your rules. It can go through any folders, also ones mail was
        already sorted into: pick a folder that holds a mix (everything from one support address, say) and the AI moves each message on to the right
        place. Several messages go in one AI request (about one request per {reads >= 4 ? 4 : 10} messages)
        {dailyLimit > 0 ? `; this mailbox's AI connection allows ${dailyLimit.toLocaleString()} a day` : ''}. Every move is in the History, where it can be
        undone. When it's done, it suggests rules from what it did, in the order they should be checked.
      </div>

      {!s?.running && (
        <div className="stack" style={{ marginTop: 10 }}>
          <div>
            <div className="row-buttons" style={{ alignItems: 'baseline' }}>
              <span className="label" style={{ margin: 0 }}>
                Folders to go through
              </span>
              <button className="link-btn" onClick={() => setPicked(new Set(folders))}>
                All
              </button>
              <button className="link-btn" onClick={() => setPicked(new Set(['INBOX']))}>
                Just the inbox
              </button>
            </div>
            {folderList.isError && <div className="error-text">{(folderList.error as Error).message}</div>}
            <div className="check-list" style={{ maxHeight: 180, overflowY: 'auto', marginTop: 6, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
              {folders.map((f) => (
                <label key={f} className="check">
                  <input type="checkbox" checked={picked.has(f)} onChange={() => toggle(f)} /> {f === 'INBOX' ? 'Inbox' : f}
                </label>
              ))}
              {!folders.length && !folderList.isError && <span className="muted">Loading folders…</span>}
            </div>
            <div className="hint">The AI can put mail in any of these folders, whichever ones it goes through.</div>
          </div>
          <div>
            <label className="label" htmlFor="aisort-focus">
              How should it sort?
            </label>
            <textarea
              id="aisort-focus"
              className="input"
              rows={3}
              maxLength={2000}
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="For example: by restaurant location. Mail about Elm Street (also “Elm St”, store 12) goes in Locations/Elm Street, the airport store in Locations/Airport…"
            />
            <div className="hint">Name your places, clients or projects the way the mail does: street names, store numbers, nicknames.</div>
          </div>
          <div>
            <label className="label" htmlFor="aisort-reads">
              The AI reads
            </label>
            <select id="aisort-reads" className="input" value={reads} onChange={(e) => setReads(Number(e.target.value))}>
              {ACCURACY_LEVELS.map((l) => (
                <option key={l.level} value={l.level}>
                  {l.label}: {l.sees.toLowerCase()}
                </option>
              ))}
            </select>
          </div>
          {reads < 3 && (
            <div className="hint">
              <strong>{level.label}</strong> shows the AI little of each message: names further down (a location in a ticket's text) aren't seen. High or Full
              sorts by what the message says.
            </div>
          )}
          <div className="row-buttons">
            <label className="label" style={{ margin: 0 }} htmlFor="aisort-limit">
              At most
            </label>
            <select id="aisort-limit" className="input" style={{ width: 'auto' }} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {LIMITS.map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString()} messages, newest first
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="check">
              <input type="checkbox" checked={newFolders} onChange={(e) => setNewFolders(e.target.checked)} /> Make new folders when none fits (at most 40)
            </label>
            {newFolders && (
              <div className="row-buttons" style={{ marginTop: 6 }}>
                <label className="label" style={{ margin: 0 }} htmlFor="aisort-parent">
                  Inside
                </label>
                <input id="aisort-parent" className="input" style={{ maxWidth: 260 }} value={parent} maxLength={200} onChange={(e) => setParent(e.target.value)} placeholder="Top level, or e.g. Locations" />
              </div>
            )}
          </div>
        </div>
      )}

      <div className="row-buttons" style={{ marginTop: 10 }}>
        {s?.running ? (
          <>
            <button className="btn primary" onClick={onBackground} title="Close this window; the AI sort goes on and shows its progress in the bottom corner">
              <Minimize2 size={14} /> Run in background
            </button>
            <button className="btn" disabled={busy} onClick={() => void run(async () => show(await api.aiSortStop(accountId)))}>
              <Square size={14} /> Stop
            </button>
          </>
        ) : (
          <>
            <button className="btn primary" disabled={!hasConnection || busy || picked.size === 0 || !folders.length} onClick={() => void start()}>
              <Sparkles size={14} /> Start AI sort
            </button>
            {s?.canContinue && (
              <button className="btn" disabled={!hasConnection || busy} onClick={() => void run(async () => show(await api.aiSortContinue(accountId)))}>
                <Play size={14} /> Continue the last run
              </button>
            )}
          </>
        )}
      </div>
      {!hasConnection && <div className="hint">Needs an AI connection (Setup).</div>}

      {s && (s.running || s.finishedAt) && (
        <div className="scan-progress">
          <div className="bar">
            <span style={{ width: `${s.phase === 'suggesting' ? 100 : pct}%` }} />
          </div>
          <div className="hint">
            {s.phase === 'suggesting' ? 'Suggesting rules from what it did… ' : s.running ? 'Working… ' : s.canContinue ? 'Stopped. ' : 'Finished. '}
            {s.done.toLocaleString()} of {s.total.toLocaleString()} looked at · {s.moved.toLocaleString()} moved
            {s.errors ? ` · ${s.errors} problem${s.errors === 1 ? '' : 's'}` : ''}
            {s.lastError && <span className="error-text"> · {s.lastError}</span>}
          </div>
          {s.created.length > 0 && <div className="hint">New folders: {s.created.join(', ')}</div>}
          {s.running && <div className="hint">It keeps running on the server with this window closed (and goes on by itself after a restart); its progress shows in the bottom corner.</div>}
          {!s.running && s.stoppedAtLimit && (
            <div className="hint">
              {s.continuesTomorrow ? 'Paused at the daily limit: it goes on by itself tomorrow. ' : 'Stopped at the daily limit. '}
              Raise the limit in Settings → AI connections to continue now.
            </div>
          )}
        </div>
      )}

      {!s?.running && s?.suggestError && <div className="error-text" style={{ marginTop: 8 }}>Couldn't suggest rules: {s.suggestError}</div>}
      {!s?.running && s && s.logged >= 3 && !suggestions && (
        <div className="row-buttons" style={{ marginTop: 8 }}>
          <button className="btn" disabled={busy || !hasConnection} onClick={() => void run(async () => show(await api.aiSortSuggest(accountId)))}>
            <Sparkles size={14} /> Suggest rules from what it did
          </button>
        </div>
      )}

      {!s?.running && suggestions && (
        <div style={{ marginTop: 12 }}>
          <label className="label">Suggested rules, in order</label>
          <div className="hint">
            Rules are checked from the top and the first that fits wins, so specific ones (a location named in the mail) go above broad ones (everything
            from one sender). Your own rules are shown where they should go. Untick new rules you don't want.
          </div>
          <ol className="role-list" style={{ marginTop: 8 }}>
            {suggestions.map((x: OrderedRule, i) => (
              <li key={i}>
                {'existing' in x ? (
                  <div className="user-main">
                    <div className="user-name">
                      {i + 1}. Your rule: {x.name}
                    </div>
                    {x.note && <div className="hint">{x.note}</div>}
                  </div>
                ) : (
                  <>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={!skip.has(i)}
                        onChange={() =>
                          setSkip((cur) => {
                            const next = new Set(cur);
                            if (next.has(i)) next.delete(i);
                            else next.add(i);
                            return next;
                          })
                        }
                        aria-label={`Add ${x.rule.name}`}
                      />
                    </label>
                    <div className="user-main">
                      <div className="user-name">
                        {i + 1}. New: {x.rule.name}
                        {x.rule.matches ? <span className="muted"> · about {x.rule.matches.toLocaleString()} message{x.rule.matches === 1 ? '' : 's'}</span> : null}
                      </div>
                      <div className="muted user-meta">
                        {x.rule.instructions ? `“${x.rule.instructions}”` : ''}
                        {x.rule.conditions.from ? ` from ${x.rule.conditions.from}` : ''}
                        {x.rule.conditions.to ? ` · to ${x.rule.conditions.to}` : ''}
                        {x.rule.conditions.subject ? ` · subject has “${x.rule.conditions.subject}”` : ''} → {x.rule.actions.map(actionText).join(', ')}
                        {!x.rule.instructions && ' · no AI needed'}
                      </div>
                      {x.rule.evidence && <div className="hint">{x.rule.evidence}</div>}
                    </div>
                  </>
                )}
              </li>
            ))}
          </ol>
          <div className="row-buttons" style={{ marginTop: 8 }}>
            <button className="btn primary" disabled={busy} onClick={() => void applyOrder()}>
              Add {newCount} rule{newCount === 1 ? '' : 's'} and use this order
            </button>
            <button className="btn" disabled={busy || !hasConnection} onClick={() => void run(async () => show(await api.aiSortSuggest(accountId)))}>
              <RotateCcw size={14} /> Suggest again
            </button>
          </div>
        </div>
      )}
      {!s?.running && s?.finishedAt && (
        <div className="row-buttons" style={{ marginTop: 6 }}>
          <button className="link-btn" disabled={busy} onClick={() => void run(async () => (show(await api.aiSortClear(accountId)), setLoaded(true)))}>
            Forget this run
          </button>
          <span className="hint" style={{ margin: 0 }}>
            (the moves stay, and can still be undone in the History)
          </span>
        </div>
      )}
      {note && <div className={note.ok ? 'hint' : 'error-text'} style={{ marginTop: 8 }}>{note.text}</div>}
    </div>
  );
}
