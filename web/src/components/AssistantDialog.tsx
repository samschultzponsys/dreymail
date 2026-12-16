// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-12-16: the Clean up tab can let the AI sort, without rules, in any folders.

// The AI mailbox assistant for one mailbox: the notice (first time), setup (on/off, AI connection,
// how much the AI sees), rules built point-and-click, a test against recent mail, and the history
// of what it did, with undo.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircleQuestion, Receipt, AlertTriangle, Archive, ArrowDown, ArrowUp, Ban, Check, Eraser, FlaskConical, GraduationCap, History, ListChecks, MailX, Minimize2, Pencil, Plus, Settings2, Sparkles, Square, Trash2, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { ACCURACY_LEVELS } from '../../../shared/aiProviders';
import { RULE_ACTION_LABELS, hiddenRules, type AssistantDecision, type RuleCorrections, type RuleMatches, type AssistantRule, type RuleAction, type RuleInput, type RuleSuggestion, type SenderGroup, LEARNING_PERIODS } from '../../../shared/assistant';
import type { AccountFolders, AccountView } from '../../../shared/types';
import { api, fetchJson } from '../api';
import { AiGuideLink, ConnectionForm, useAiConnections } from './AiConnections';
import { AiSortPanel } from './AiSortPanel';
import { MailboxIcon } from './MailboxIcon';
import { useAccounts } from '../hooks';
import { AskPanel, DigestSetting, InvoicesPanel } from './AssistantExtras';

type Tab = 'setup' | 'rules' | 'test' | 'cleanup' | 'learning' | 'history' | 'ask' | 'invoices';

function Notice({ onAccept }: { onAccept: () => void }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="dialog-body assistant-notice">
      <AlertTriangle size={28} />
      <h3>Before you start</h3>
      <p>
        The AI assistant reads your mail and acts on it in your mailbox (moving, labeling, archiving, deleting) according to the rules you set. <strong>AI can make
        mistakes.</strong> It can misread a message or pick the wrong rule.
      </p>
      <ul>
        <li>You use the assistant at your own risk.</li>
        <li>Test rules on recent mail before switching them on, and check the history now and then. Most actions can be undone there.</li>
        <li>What the AI sees of your mail goes to the AI service you choose, under that service's terms. A model on your own hardware keeps it on your network.</li>
        <li>AI services charge for use. Set a daily limit on each connection.</li>
      </ul>
      <label className="check">
        <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />I understand and want to use the AI assistant at my own risk.
      </label>
      <div className="row-buttons">
        <span className="grow" />
        <button className="btn primary" disabled={!ok} onClick={onAccept}>
          Continue
        </button>
      </div>
    </div>
  );
}

/** Accuracy: how much of each message the AI sees. Holding the slider shows exactly what. */
function AccuracySlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [held, setHeld] = useState(false);
  const level = ACCURACY_LEVELS.find((l) => l.level === value) ?? ACCURACY_LEVELS[3];
  return (
    <div className="accuracy">
      <label className="label" htmlFor="accuracy">
        Accuracy: how much of each message the AI sees
      </label>
      <div className="accuracy-track">
        {held && (
          <div className="accuracy-bubble" style={{ left: `${((value - 1) / 3) * 100}%` }} role="tooltip">
            <strong>{level.label}</strong>
            <span>{level.sees}</span>
          </div>
        )}
        <input
          id="accuracy"
          type="range"
          min={1}
          max={4}
          step={1}
          value={value}
          aria-valuetext={`${level.label}: ${level.sees}`}
          onChange={(e) => onChange(Number(e.target.value))}
          onPointerDown={() => setHeld(true)}
          onPointerUp={() => setHeld(false)}
          onPointerCancel={() => setHeld(false)}
          onBlur={() => setHeld(false)}
        />
        <div className="accuracy-labels">
          {ACCURACY_LEVELS.map((l) => (
            <span key={l.level} className={l.level === value ? 'on' : ''}>
              {l.label}
            </span>
          ))}
        </div>
      </div>
      <div className="hint">
        <strong>{level.label}:</strong> {level.sees}. More lets the AI decide more accurately; less keeps more of your mail private and costs less.
      </div>
    </div>
  );
}

const EMPTY_RULE: RuleInput = { name: '', instructions: '', conditions: {}, actions: [{ type: 'archive' }], enabled: true };

function actionText(a: RuleAction): string {
  if (a.type === 'move') return `Move to ${a.folder}`;
  if (a.type === 'label') return `Label "${a.name}"`;
  if (a.type === 'forward') return `Forward to ${a.to}`;
  if (a.type === 'category') return `Outlook category "${a.name}"`;
  if (a.type === 'draftReply') return a.instructions ? `Draft a reply: ${a.instructions}` : 'Draft a reply';
  if (a.type === 'followUp') return a.days ? `Follow up in ${a.days} day${a.days === 1 ? '' : 's'}` : 'Flag for follow-up';
  return RULE_ACTION_LABELS[a.type];
}

/** The rule builder: plain-language description, optional exact conditions, and actions to pick. */
function RuleEditor({
  initial,
  folders,
  onSave,
  onCancel,
  onTest,
  busy,
  account,
}: {
  initial: RuleInput;
  folders: string[];
  onSave: (r: RuleInput) => void;
  onCancel: () => void;
  onTest: (r: RuleInput) => void;
  busy: boolean;
  /** The mailbox (Outlook mailboxes can allow categories). */
  account?: AccountView;
}) {
  const [r, setR] = useState<RuleInput>(initial);
  const c = r.conditions;
  const setCond = (k: keyof typeof c, v: string | boolean | undefined) => {
    const next = { ...c } as Record<string, unknown>;
    if (v === undefined || v === '') delete next[k];
    else next[k] = v;
    setR({ ...r, conditions: next });
  };
  const setAction = (i: number, a: RuleAction) => setR({ ...r, actions: r.actions.map((x, j) => (j === i ? a : x)) });
  const valid = r.name.trim() && r.actions.length > 0 && r.actions.every((a) => (a.type === 'move' ? a.folder.trim() : a.type === 'label' || a.type === 'category' ? a.name.trim() : a.type === 'forward' ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.to.trim()) : true)) && (r.instructions.trim() || Object.keys(c).length > 0);

  return (
    <form
      className="sig-editor rule-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave(r);
      }}
    >
      <div>
        <label className="label" htmlFor="rule-name">
          Rule name
        </label>
        <input id="rule-name" className="input" value={r.name} maxLength={100} placeholder="Newsletters" onChange={(e) => setR({ ...r, name: e.target.value })} />
      </div>
      <div>
        <label className="label" htmlFor="rule-instr">
          Which mail is this for? <span className="muted">(in your own words; the AI decides)</span>
        </label>
        <textarea
          id="rule-instr"
          className="input"
          rows={3}
          maxLength={2000}
          value={r.instructions}
          placeholder="Newsletters and marketing emails I didn't ask for, except from my bank and my kids' school."
          onChange={(e) => setR({ ...r, instructions: e.target.value })}
        />
        <div className="hint">Leave empty to use only the exact conditions below (instant, no AI needed).</div>
      </div>
      <fieldset className="perm-group">
        <legend>Only when (optional, exact)</legend>
        <div className="grid2">
          <label className="sp-field">
            <span>From contains</span>
            <input className="input" value={c.from ?? ''} onChange={(e) => setCond('from', e.target.value)} placeholder="shop.example" />
          </label>
          <label className="sp-field">
            <span>To contains</span>
            <input className="input" value={c.to ?? ''} onChange={(e) => setCond('to', e.target.value)} />
          </label>
          <label className="sp-field">
            <span>Subject contains</span>
            <input className="input" value={c.subject ?? ''} onChange={(e) => setCond('subject', e.target.value)} placeholder="Invoice" />
          </label>
          <label className="sp-field">
            <span>Attachments</span>
            <select className="input" value={c.hasAttachment === undefined ? '' : c.hasAttachment ? 'yes' : 'no'} onChange={(e) => setCond('hasAttachment', e.target.value === '' ? undefined : e.target.value === 'yes')}>
              <option value="">Doesn't matter</option>
              <option value="yes">Has attachments</option>
              <option value="no">No attachments</option>
            </select>
          </label>
        </div>
      </fieldset>
      <fieldset className="perm-group">
        <legend>Then</legend>
        {r.actions.map((a, i) => (
          <div key={i} className="rule-action">
            <select
              className="input"
              value={a.type}
              onChange={(e) => {
                const t = e.target.value as RuleAction['type'];
                setAction(
                  i,
                  t === 'move'
                    ? { type: 'move', folder: '' }
                    : t === 'label' || t === 'category'
                      ? { type: t, name: '' }
                      : t === 'forward'
                        ? { type: 'forward', to: '' }
                        : t === 'draftReply'
                          ? { type: 'draftReply', instructions: '' }
                          : t === 'followUp'
                            ? { type: 'followUp', days: 1 }
                            : ({ type: t } as RuleAction),
                );
              }}
            >
              {(Object.keys(RULE_ACTION_LABELS) as RuleAction['type'][]).map((t) => (
                <option key={t} value={t}>
                  {RULE_ACTION_LABELS[t]}
                </option>
              ))}
            </select>
            {a.type === 'move' && (
              <>
                <input className="input grow" list="rule-folders" value={a.folder} placeholder="Folder (new ones are created)" onChange={(e) => setAction(i, { type: 'move', folder: e.target.value })} />
                <datalist id="rule-folders">
                  {folders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </>
            )}
            {a.type === 'label' && <input className="input grow" value={a.name} placeholder="Label name" onChange={(e) => setAction(i, { type: 'label', name: e.target.value })} />}
            {a.type === 'category' && <input className="input grow" value={a.name} placeholder="Category name, e.g. Red category or Clients" onChange={(e) => setAction(i, { type: 'category', name: e.target.value })} />}
            {a.type === 'forward' && <input className="input grow" type="email" value={a.to} placeholder="Address to forward to" onChange={(e) => setAction(i, { type: 'forward', to: e.target.value })} />}
            {a.type === 'draftReply' && <input className="input grow" value={a.instructions} placeholder="How to reply (optional), e.g. thank them and say I'll answer by Friday" onChange={(e) => setAction(i, { type: 'draftReply', instructions: e.target.value })} />}
            {a.type === 'followUp' && (
              <select className="input" style={{ width: 'auto' }} value={a.days} onChange={(e) => setAction(i, { type: 'followUp', days: Number(e.target.value) })}>
                {[0, 1, 2, 3, 7, 14].map((d) => (
                  <option key={d} value={d}>
                    {d === 0 ? 'No due date' : d === 1 ? 'Due tomorrow' : `Due in ${d} days`}
                  </option>
                ))}
              </select>
            )}
            {r.actions.length > 1 && (
              <button type="button" className="icon-btn" title="Remove this action" onClick={() => setR({ ...r, actions: r.actions.filter((_, j) => j !== i) })}>
                <X size={15} />
              </button>
            )}
          </div>
        ))}
        {r.actions.length < 8 && (
          <button type="button" className="btn" onClick={() => setR({ ...r, actions: [...r.actions, { type: 'read' }] })}>
            <Plus size={14} /> Another action
          </button>
        )}
        <div className="hint">
          Labels are real labels in Gmail; elsewhere they are tags where the server supports them, or a copy in a folder of that name. Outlook
          categories need Outlook / Microsoft 365 mailboxes signed in with Microsoft (elsewhere they become labels). Draft replies are saved in
          Drafts, never sent by themselves. Unsubscribe only uses the sender&apos;s one-click link. A follow-up flag reminds you when it is due. Mail moved out of
          the inbox brings no notification unless the rule also says Notify me anyway; Don&apos;t notify me keeps it quiet in the inbox.
        </div>
        {account?.auth === 'microsoft' && r.actions.some((a) => a.type === 'category') && (
          <div>
            <button
              type="button"
              className="btn"
              onClick={() =>
                void fetchJson<{ url: string }>('POST', '/api/oauth/microsoft/start', { color: account.color, allow: ['mail'] }).then(
                  ({ url }) => (window.location.href = url),
                  (e: Error) => window.alert(e.message),
                )
              }
            >
              Allow Outlook categories
            </button>
            <div className="hint">Signs in to this mailbox again, asking Microsoft for permission to change mail (needed once for categories).</div>
          </div>
        )}
      </fieldset>
      <div className="row-buttons">
        <button type="button" className="btn" disabled={!valid || busy} onClick={() => onTest(r)}>
          <FlaskConical size={15} /> Test this rule
        </button>
        <span className="grow" />
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={!valid || busy}>
          Save rule
        </button>
      </div>
    </form>
  );
}

function Decisions({ items, rules, onApply, busy }: { items: AssistantDecision[]; rules: AssistantRule[]; onApply?: (d: AssistantDecision) => void; busy: boolean }) {
  if (items.length === 0) return <div className="muted">No messages in the inbox.</div>;
  return (
    <ul className="decisions">
      {items.map((d) => (
        <li key={`${d.uidValidity}:${d.uid}`} className={d.error ? 'error' : d.ruleId ? 'hit' : ''}>
          <div className="user-main">
            <div className="decision-subject">{d.subject || '(no subject)'}</div>
            <div className="muted user-meta">{d.from}</div>
            {d.error ? (
              <div className="error-text">{d.error}</div>
            ) : d.ruleId ? (
              <div className="decision-rule">
                <Check size={13} /> <strong>{d.ruleName || rules.find((r) => r.id === d.ruleId)?.name}</strong>: {d.actions.map(actionText).join(', ')}
                <span className="muted"> · {d.reason}</span>
              </div>
            ) : (
              <div className="muted">No rule applies · {d.reason}</div>
            )}
          </div>
          {onApply && d.ruleId && d.ruleId !== 'draft' && !d.error && (
            <button className="btn" disabled={busy} onClick={() => onApply(d)}>
              Do it
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Suggested rules to accept (as they are, or edited first) or reject. */
function SuggestionList({
  accountId,
  items,
  onChange,
  folders,
  onRules,
  onAdded,
}: {
  accountId: string;
  items: RuleSuggestion[];
  onChange: (items: RuleSuggestion[]) => void;
  folders: string[];
  onRules: (r: AssistantRule[]) => void;
  /** Ids of rules added from here (26.12.24). */
  onAdded?: (ids: string[]) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const [matches, setMatches] = useState<{ sg: RuleSuggestion; m: RuleMatches } | null>(null);
  /** Saves a rule and tells which ids are new. */
  const add = async (rule: RuleInput) => {
    const before = new Set((await api.assistantMailbox(accountId)).rules.map((r) => r.id));
    const after = await api.saveAssistantRule(accountId, null, rule);
    onRules(after);
    onAdded?.(after.filter((r) => !before.has(r.id)).map((r) => r.id));
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const without = (sg: RuleSuggestion) => items.filter((x) => x !== sg);
  const ruleOf = ({ evidence: _e, matches: _m, matchesEstimated: _x, ...rule }: RuleSuggestion): RuleInput => rule;
  const acceptAll = () =>
    run(async () => {
      let left = items;
      for (const sg of items) {
        await add(ruleOf(sg));
        left = left.filter((x) => x !== sg);
        onChange(left);
      }
    });

  return (
    <>
      {items.length > 1 && (
        <div className="row-buttons" style={{ marginTop: 8 }}>
          <button className="btn" disabled={busy} onClick={() => void acceptAll()}>
            <Check size={14} /> Accept all {items.length}
          </button>
        </div>
      )}
      <ul className="role-list" style={{ marginTop: 10 }}>
        {items.map((sg, i) =>
          editing === i ? (
            <li key={i}>
              <div className="grow">
                <RuleEditor
                  initial={ruleOf(sg)}
                  folders={folders}
                  busy={busy}
                  onCancel={() => setEditing(null)}
                  onTest={() => undefined}
                  onSave={(rule) =>
                    void run(async () => {
                      await add(rule);
                      setEditing(null);
                      onChange(without(sg));
                    })
                  }
                />
              </div>
            </li>
          ) : (
            <li key={i}>
              <div className="user-main">
                <div className="user-name">
                  {sg.name}
                  {sg.matches !== undefined && (
                    <span className="muted">
                      {' '}
                      · {sg.matchesEstimated ? 'about ' : ''}
                      {sg.matches.toLocaleString()} message{sg.matches === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <div className="muted user-meta">
                  {sg.instructions ? `“${sg.instructions}”` : ''}
                  {sg.conditions.from ? ` from ${sg.conditions.from}` : ''}
                  {sg.conditions.to ? ` · to ${sg.conditions.to}` : ''}
                  {sg.conditions.subject ? ` · subject has “${sg.conditions.subject}”` : ''} → {sg.actions.map(actionText).join(', ')}
                  {!sg.instructions && ' · no AI needed'}
                </div>
                <div className="hint">{sg.evidence}</div>
                {matches?.sg === sg && (
                  <div className="suggest-matches">
                    <div className="hint">
                      {sg.instructions
                        ? `${matches.m.items.length} of the ${matches.m.checked} newest messages that could fit were taken by the AI (${matches.m.candidates.toLocaleString()} could fit in all).`
                        : `${matches.m.candidates.toLocaleString()} inbox message${matches.m.candidates === 1 ? '' : 's'} fit; the newest:`}
                    </div>
                    <Decisions items={matches.m.items} rules={[]} busy={busy} />
                  </div>
                )}
              </div>
              <div className="user-actions">
                <button className="btn primary" disabled={busy} onClick={() => void run(async () => (await add(ruleOf(sg)), onChange(without(sg))))}>
                  Accept
                </button>
                <button
                  className="icon-btn"
                  title={matches?.sg === sg ? 'Hide the messages' : 'Show which messages it would take (nothing is changed)'}
                  disabled={busy}
                  onClick={() => (matches?.sg === sg ? setMatches(null) : void run(async () => setMatches({ sg, m: await api.assistantMatches(accountId, ruleOf(sg)) })))}
                >
                  <FlaskConical size={15} />
                </button>
                <button className="icon-btn" title="Edit, then add" onClick={() => setEditing(i)}>
                  <Pencil size={15} />
                </button>
                <button className="icon-btn" title="Reject" onClick={() => onChange(without(sg))}>
                  <X size={15} />
                </button>
              </div>
            </li>
          ),
        )}
      </ul>
      {error && <div className="error-text">{error}</div>}
    </>
  );
}

/**
 * Learning mode: for a period you pick (up to a month) the assistant watches what arrives and what
 * you do with it, then suggests rules to accept, edit or reject.
 */
function LearningTab({ accountId, hasConnection, folders, onRules }: { accountId: string; hasConnection: boolean; folders: string[]; onRules: (r: AssistantRule[]) => void }) {
  const qc = useQueryClient();
  const learning = useQuery({ queryKey: ['ai', 'learning', accountId], queryFn: () => api.assistantLearning(accountId) });
  const [days, setDays] = useState(14);
  const [suggestions, setSuggestions] = useState<RuleSuggestion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const set = (l: Awaited<ReturnType<typeof api.assistantLearning>>) => {
    qc.setQueryData(['ai', 'learning', accountId], l);
    void qc.invalidateQueries({ queryKey: ['ai', 'reviews'] });
  };
  const l = learning.data;
  if (!l) return <div className="hint">Loading…</div>;
  const left = l.active && l.until ? Math.max(0, Math.ceil((Date.parse(l.until) - Date.now()) / 86_400_000)) : 0;

  return (
    <div className="stack">
      <div className="hint">
        While learning, the assistant looks at each new message (what kind of mail it is) and notes what you do with it: archive, delete, move, read, star, reply, or leave unread. Afterwards
        it suggests rules from that. Nothing is sorted by learning itself.
      </div>
      <div className="hint warn-text">
        <AlertTriangle size={12} /> Learning uses the AI more: one extra request for every new message in this mailbox for the whole period, plus one to suggest rules at the end. It counts
        toward the connection's daily limit.
      </div>
      {l.active ? (
        <div className="learning-on">
          <GraduationCap size={18} />
          <div className="grow">
            <strong>Learning</strong> until {new Date(l.until!).toLocaleDateString()} ({left} day{left === 1 ? '' : 's'} left) · {l.observations} things noticed so far
          </div>
          <select className="input" style={{ width: 'auto' }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {LEARNING_PERIODS.map((p) => (
              <option key={p.days} value={p.days}>
                +{p.label}
              </option>
            ))}
          </select>
          <button className="btn" disabled={busy} onClick={() => void run(async () => set(await api.assistantStartLearning(accountId, days)))}>
            Extend
          </button>
          <button className="btn" disabled={busy} onClick={() => void run(async () => set(await api.assistantStopLearning(accountId)))}>
            End now
          </button>
        </div>
      ) : (
        <div>
          <label className="label">Learn for</label>
          <div className="row-buttons">
            <div className="segmented">
              {LEARNING_PERIODS.map((p) => (
                <button key={p.days} type="button" className={days === p.days ? 'on' : ''} onClick={() => setDays(p.days)} style={{ padding: '6px 12px' }}>
                  {p.label}
                </button>
              ))}
            </div>
            <button className="btn primary" disabled={busy || !hasConnection} onClick={() => void run(async () => set(await api.assistantStartLearning(accountId, days)))}>
              <GraduationCap size={15} /> {l.from ? 'Learn again' : 'Start learning'}
            </button>
          </div>
          {!hasConnection && <div className="hint">Choose an AI connection in Setup first.</div>}
          <div className="hint">Two weeks catches most weekly mail; a month also catches monthly statements and bills. When it ends, DreyMail brings you back here to review the suggestions.</div>
        </div>
      )}

      {(l.observations > 0 || l.reviewDue) && (
        <div>
          <label className="label">Suggested rules</label>
          <div className="row-buttons">
            <button className="btn primary" disabled={busy} onClick={() => void run(async () => setSuggestions((await api.assistantSuggest(accountId)).suggestions))}>
              <Sparkles size={15} /> {busy && !suggestions ? 'Thinking…' : suggestions ? 'Suggest again' : 'Suggest rules'}
            </button>
            {l.reviewDue && (
              <>
                <button className="btn" disabled={busy} onClick={() => void run(async () => set(await api.assistantReview(accountId, 'later')))}>
                  Remind me tomorrow
                </button>
                <button className="btn" disabled={busy} onClick={() => void run(async () => set(await api.assistantReview(accountId, 'done')))}>
                  Finish review
                </button>
              </>
            )}
          </div>
          {suggestions && suggestions.length === 0 && <div className="hint">No rule stood out yet. Learning longer gives clearer patterns.</div>}
          {suggestions && suggestions.length > 0 && <SuggestionList accountId={accountId} items={suggestions} onChange={setSuggestions} folders={folders} onRules={onRules} />}
          <div className="hint">Accepted rules are added to the Rules tab, switched on. They only run on new mail if “Sort new mail automatically” is on in Setup.</div>
        </div>
      )}
      {error && <div className="error-text">{error}</div>}
    </div>
  );
}

/**
 * Rules suggested from the mail itself (26.12.23): no learning period, no rules to write first. The
 * server reads the inbox, folds similar mail together and asks the AI for groups in a few large
 * requests; an optional hint says what to group by ("by restaurant location").
 */
function MailSuggest({ accountId, hasConnection, folders, onRules, onBackground }: { accountId: string; hasConnection: boolean; folders: string[]; onRules: (r: AssistantRule[]) => void; onBackground: () => void }) {
  const qc = useQueryClient();
  const key = ['ai', 'mail-suggest', accountId];
  const status = useQuery({ queryKey: key, queryFn: () => api.assistantMailSuggest(accountId), refetchInterval: (q) => (q.state.data?.running ? 1500 : false) });
  const [limit, setLimit] = useState(1000);
  const [focus, setFocus] = useState('');
  const [fromFolders, setFromFolders] = useState(true);
  const [added, setAdded] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const s = status.data;
  const sortWithAdded = async () => {
    setError(null);
    try {
      qc.setQueryData(['ai', 'scan', accountId], await api.assistantStartScan(accountId, 5000, true, added));
      void qc.invalidateQueries({ queryKey: ['ai', 'scans'] });
      setAdded([]);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const start = async () => {
    setError(null);
    try {
      qc.setQueryData(key, await api.assistantStartMailSuggest(accountId, limit, focus, fromFolders));
      void qc.invalidateQueries({ queryKey: ['ai', 'suggests'] });
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const setItems = (items: RuleSuggestion[]) => s && qc.setQueryData(key, { ...s, suggestions: items });

  return (
    <div>
      <label className="label">Suggest rules from your mail</label>
      <div className="hint">
        The assistant reads your inbox, puts similar mail together and suggests rules for each group: by sender, and by what the mail is about (each location,
        store, client or project of its own). It uses a few AI requests for the lot, not one per message. Say what you'd like it grouped by, if anything.
      </div>
      <input
        className="input"
        style={{ marginTop: 8 }}
        placeholder="Optional, e.g. group by restaurant location; keep vendor invoices separate"
        value={focus}
        maxLength={500}
        disabled={s?.running}
        onChange={(e) => setFocus(e.target.value)}
      />
      <div className="row-buttons" style={{ marginTop: 8 }}>
        <select className="input" style={{ width: 'auto' }} value={limit} disabled={s?.running} onChange={(e) => setLimit(Number(e.target.value))}>
          {[250, 500, 1000, 2500, 5000].map((n) => (
            <option key={n} value={n}>
              Newest {n.toLocaleString()}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={fromFolders} disabled={s?.running} onChange={(e) => setFromFolders(e.target.checked)} /> Learn from my folders too
        </label>
        {s?.running ? (
          <>
            <button className="btn primary" onClick={onBackground} title="Close this window; it goes on, with its progress in the bottom corner, and you can come back to the suggestions">
              Keep going in the background
            </button>
            <button className="btn" onClick={() => void api.assistantStopMailSuggest(accountId).then((r) => qc.setQueryData(key, r))}>
              <Square size={14} /> Stop
            </button>
          </>
        ) : (
          <button className="btn primary" disabled={!hasConnection} onClick={() => void start()}>
            <Sparkles size={15} /> {s?.suggestions ? 'Suggest again' : 'Suggest rules'}
          </button>
        )}
      </div>
      {!hasConnection && <div className="hint">Choose an AI connection in Setup first.</div>}
      {added.length > 0 && (
        <div className="row-buttons" style={{ marginTop: 8 }}>
          <button className="btn primary" onClick={() => void sortWithAdded()} title="Runs only these rules over your whole inbox (up to 5,000), including mail an earlier cleanup already checked">
            <Eraser size={14} /> Sort my inbox with the {added.length} new rule{added.length === 1 ? '' : 's'}
          </button>
        </div>
      )}
      {s?.running && (
        <div className="scan-progress">
          <div className="bar">
            <span style={{ width: `${s.phase === 'reading' ? (s.total ? Math.round((s.read / s.total) * 50) : 0) : 50 + (s.requests ? Math.round((s.asked / s.requests) * 50) : 0)}%` }} />
          </div>
          <div className="hint">
            {s.phase === 'reading'
              ? `Reading your inbox… ${s.read.toLocaleString()} of ${s.total.toLocaleString()}`
              : `Looking for groups in ${s.patterns.toLocaleString()} kinds of mail… AI request ${Math.min(s.asked + 1, s.requests)} of ${s.requests}`}
          </div>
        </div>
      )}
      {s?.note && <div className="hint">{s.note}</div>}
      {(error || s?.error) && <div className="error-text">{error || s?.error}</div>}
      {s && !s.running && s.suggestions && s.suggestions.length === 0 && <div className="hint">No groups stood out. Try a hint above, or more messages.</div>}
      {s && !s.running && s.suggestions && s.suggestions.length > 0 && (
        <>
          <SuggestionList accountId={accountId} items={s.suggestions} onChange={setItems} folders={folders} onRules={onRules} onAdded={(ids) => setAdded((cur) => [...cur, ...ids])} />
          <div className="hint">
            Accepted rules are added to the Rules tab, in the order you accept them (the first rule that fits a message wins). Rules marked “no AI needed” sort without
            AI requests. The flask shows which messages a suggestion would take before you accept it. Once accepted, “Sort my inbox with the new rules” runs just those over the whole inbox, including mail an earlier cleanup already checked.
          </div>
        </>
      )}
    </div>
  );
}

/** Clean up: run the rules over older mail once, and tidy up by sender (no AI needed for that). */
function CleanupTab({
  accountId,
  accuracy,
  hasConnection,
  hasRules,
  dailyLimit,
  folders,
  onRules,
  onBackground,
}: {
  accountId: string;
  /** The mailbox's accuracy setting (what the AI sort reads unless changed there). */
  accuracy: number;
  hasConnection: boolean;
  hasRules: boolean;
  dailyLimit: number;
  folders: string[];
  onRules: (r: AssistantRule[]) => void;
  /** Close the assistant and let the cleanup go on (its progress shows in the corner, 26.12.15). */
  onBackground: () => void;
}) {
  const qc = useQueryClient();
  const [limit, setLimit] = useState(250);
  const scan = useQuery({
    queryKey: ['ai', 'scan', accountId],
    queryFn: () => api.assistantScan(accountId),
    refetchInterval: (q) => (q.state.data?.running ? 1500 : false),
  });
  const [senders, setSenders] = useState<SenderGroup[] | null>(null);
  /** Senders ticked for unsubscribing in one go (26.12.24). */
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setNote(null);
    try {
      await fn();
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const s = scan.data;
  const pct = s && s.total ? Math.round((s.done / s.total) * 100) : 0;

  return (
    <div className="stack">
      <AiSortPanel accountId={accountId} hasConnection={hasConnection} accuracy={accuracy} dailyLimit={dailyLimit} onRules={onRules} onBackground={onBackground} />

      <MailSuggest accountId={accountId} hasConnection={hasConnection} folders={folders} onRules={onRules} onBackground={onBackground} />

      <div>
        <label className="label">Sort existing mail with your rules</label>
        <div className="hint">
          Run your rules once over mail already in the inbox, newest first. Each message is one AI request (rules with only exact conditions are
          free){dailyLimit > 0 ? `, and this mailbox's AI connection allows ${dailyLimit.toLocaleString()} a day` : ''}. A run that
          stops (at that limit, or when you stop it) goes on from where it stopped next time. To go faster, open Settings → AI connections, edit the
          connection and use Check limits: it sees what your AI service allows and sets the limit to match.
        </div>
        <div className="row-buttons" style={{ marginTop: 8 }}>
          <select className="input" style={{ width: 'auto' }} value={limit} disabled={s?.running} onChange={(e) => setLimit(Number(e.target.value))}>
            {[50, 100, 250, 500, 1000, 2500, 5000].map((n) => (
              <option key={n} value={n}>
                Newest {n.toLocaleString()}
              </option>
            ))}
          </select>
          {s?.running ? (
            <>
            <button className="btn primary" onClick={onBackground} title="Close this window; the cleanup goes on and shows its progress in the bottom corner">
              <Minimize2 size={14} /> Run in background
            </button>
            <button className="btn" onClick={() => void run('stop', async () => (qc.setQueryData(['ai', 'scan', accountId], await api.assistantStopScan(accountId)), void qc.invalidateQueries({ queryKey: ['ai', 'scans'] })))}>
              <Square size={14} /> Stop
            </button>
            </>
          ) : (
            <>
              <button className="btn primary" disabled={!hasConnection || !hasRules || !!busy} onClick={() => void run('scan', async () => (qc.setQueryData(['ai', 'scan', accountId], await api.assistantStartScan(accountId, limit)), void qc.invalidateQueries({ queryKey: ['ai', 'scans'] })))}>
                <Eraser size={14} /> {s?.resumeChecked ? 'Continue cleanup' : 'Start cleanup'}
              </button>
              {!!s?.resumeChecked && (
                <button className="btn" disabled={!hasConnection || !hasRules || !!busy} onClick={() => void run('scan', async () => (qc.setQueryData(['ai', 'scan', accountId], await api.assistantStartScan(accountId, limit, true)), void qc.invalidateQueries({ queryKey: ['ai', 'scans'] })))}>
                  Start over from the newest
                </button>
              )}
            </>
          )}
        </div>
        {(!hasConnection || !hasRules) && <div className="hint">Needs an AI connection (Setup) and at least one rule.</div>}
        {s && (s.running || s.finishedAt) && (
          <div className="scan-progress">
            <div className="bar">
              <span style={{ width: `${pct}%` }} />
            </div>
            <div className="hint">
              {s.running ? 'Working… ' : 'Finished. '}
              {s.done} of {s.total} checked · {s.acted} sorted{s.errors ? ` · ${s.errors} problem${s.errors === 1 ? '' : 's'}` : ''}
              {s.lastError && <span className="error-text"> · {s.lastError}</span>}
            </div>
            {s.running && <div className="hint">Run in background (or just close this window) to go on using DreyMail: the cleanup keeps running on the server, even with DreyMail closed (and goes on by itself after a server restart or update), and its progress shows in the bottom corner. Click it to come back here.</div>}
            {!s.running && s.stoppedAtLimit && (
              <div className="hint">
                {s.continuesTomorrow
                  ? 'Paused at the daily limit: it goes on by itself tomorrow, where it stopped. Or raise the limit in Settings → AI connections and continue now. '
                  : 'Stopped at the daily limit. Continue tomorrow, or raise the limit in Settings → AI connections and continue now: it picks up where it stopped.'}
                {s.continuesTomorrow && (
                  <button className="link-btn" onClick={() => void run('stop', async () => (qc.setQueryData(['ai', 'scan', accountId], await api.assistantStopScan(accountId)), void qc.invalidateQueries({ queryKey: ['ai', 'scans'] })))}>
                    Don't go on tomorrow
                  </button>
                )}
              </div>
            )}
            {!s.running && !!s.resumeChecked && !s.stoppedAtLimit && <div className="hint">{s.resumeChecked.toLocaleString()} checked so far; Continue goes on with older mail.</div>}
          </div>
        )}
      </div>

      <div>
        <label className="label">Senders</label>
        <div className="hint">Who fills your inbox, biggest first. Archive everything from a sender, keep archiving them automatically, or unsubscribe (tick several to unsubscribe in one go). No AI is used here.</div>
        <div className="row-buttons" style={{ marginTop: 8 }}>
          <button className="btn" disabled={!!busy} onClick={() => void run('senders', async () => setSenders(await api.assistantSenders(accountId, 1000)))}>
            {busy === 'senders' ? 'Looking…' : senders ? 'Refresh' : 'Show senders'}
          </button>
        </div>
        {note && <div className={note.ok ? 'hint ok-text' : 'error-text'}>{note.text}</div>}
        {senders && senders.some((g) => g.unsubscribe?.oneClick) && (
          <div className="row-buttons" style={{ marginTop: 8 }}>
            <button
              className="btn"
              onClick={() => setPicked(picked.size ? new Set() : new Set(senders.slice(0, 100).filter((g) => g.unsubscribe?.oneClick).map((g) => g.address)))}
            >
              {picked.size ? 'Untick all' : 'Tick every one-click unsubscribe'}
            </button>
            <button
              className="btn primary"
              disabled={!picked.size || !!busy}
              onClick={() =>
                void run('bulk', async () => {
                  let done = 0;
                  const failed: string[] = [];
                  for (const g of senders.filter((x) => picked.has(x.address) && x.unsubscribe?.oneClick)) {
                    try {
                      await api.assistantUnsubscribe(accountId, g.unsubscribe!.oneClick!);
                      done++;
                    } catch {
                      failed.push(g.address);
                    }
                  }
                  setPicked(new Set());
                  setNote({ ok: !failed.length, text: `Unsubscribed from ${done} sender${done === 1 ? '' : 's'}.${failed.length ? ` Couldn't for ${failed.join(', ')}.` : ''}` });
                })
              }
            >
              <MailX size={14} /> {busy === 'bulk' ? 'Unsubscribing…' : `Unsubscribe from ${picked.size} ticked`}
            </button>
          </div>
        )}
        {senders && (
          <ul className="decisions senders">
            {senders.slice(0, 100).map((g) => (
              <li key={g.address}>
                {g.unsubscribe?.oneClick && (
                  <label className="check" title="Tick to unsubscribe together with others">
                    <input
                      type="checkbox"
                      checked={picked.has(g.address)}
                      onChange={(e) =>
                        setPicked((cur) => {
                          const next = new Set(cur);
                          if (e.target.checked) next.add(g.address);
                          else next.delete(g.address);
                          return next;
                        })
                      }
                    />
                  </label>
                )}
                <div className="user-main">
                  <div className="decision-subject">{g.name || g.address}</div>
                  <div className="muted user-meta">
                    {g.name ? `${g.address} · ` : ''}
                    {g.count} message{g.count === 1 ? '' : 's'} · {g.unread} unread · latest {new Date(g.latest).toLocaleDateString()}
                  </div>
                </div>
                <div className="user-actions">
                  <button
                    className="icon-btn"
                    title="Archive all from this sender"
                    disabled={!!busy}
                    onClick={() =>
                      void run(g.address, async () => {
                        const r = await api.assistantArchiveSender(accountId, g.address);
                        setSenders((cur) => (cur ?? []).filter((x) => x.address !== g.address));
                        setNote({ ok: true, text: `Archived ${r.archived} from ${g.address}. Undo in History.` });
                        void qc.invalidateQueries({ queryKey: ['messages'] });
                      })
                    }
                  >
                    <Archive size={16} />
                  </button>
                  <button
                    className="icon-btn"
                    title="Always archive mail from this sender (adds a rule)"
                    disabled={!!busy}
                    onClick={() =>
                      void run(g.address, async () => {
                        onRules(await api.saveAssistantRule(accountId, null, { name: `Archive ${g.name || g.address}`, instructions: '', conditions: { from: g.address }, actions: [{ type: 'archive' }], enabled: true }));
                        setNote({ ok: true, text: `Added a rule: mail from ${g.address} is archived from now on (no AI needed).` });
                      })
                    }
                  >
                    <Ban size={16} />
                  </button>
                  {g.unsubscribe &&
                    (g.unsubscribe.oneClick ? (
                      <button
                        className="btn"
                        disabled={!!busy}
                        onClick={() =>
                          void run(g.address, async () => {
                            await api.assistantUnsubscribe(accountId, g.unsubscribe!.oneClick!);
                            setNote({ ok: true, text: `Unsubscribed from ${g.address}.` });
                          })
                        }
                      >
                        <MailX size={14} /> Unsubscribe
                      </button>
                    ) : (
                      <a className="btn" href={g.unsubscribe.url ?? g.unsubscribe.mailto ?? '#'} target="_blank" rel="noreferrer noopener">
                        <MailX size={14} /> Unsubscribe…
                      </a>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Mail the assistant sorted that you then moved elsewhere, per rule, so the rule can be fixed (26.12.24). */
function Corrections({ accountId, rules, onEdit }: { accountId: string; rules: AssistantRule[]; onEdit: (r: AssistantRule) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ai', 'corrections', accountId], queryFn: () => api.assistantCorrections(accountId) });
  const list = (q.data ?? []).filter((c) => c.count >= 1);
  if (!list.length) return null;
  const dismiss = (c: RuleCorrections) => void api.assistantDismissCorrections(accountId, c.ruleId).then((r) => qc.setQueryData(['ai', 'corrections', accountId], r));
  return (
    <div>
      <label className="label">Corrections</label>
      <div className="hint">Mail a rule sorted that you moved somewhere else afterwards. Fix the rule, or dismiss if it was a one-off.</div>
      <ul className="role-list" style={{ marginTop: 8 }}>
        {list.map((c) => {
          const rule = rules.find((r) => r.id === c.ruleId);
          const where = [...new Set(c.items.map((i) => i.movedTo))].slice(0, 3).join(', ');
          return (
            <li key={c.ruleId}>
              <div className="user-main">
                <div className="user-name">
                  {c.ruleName} · moved {c.count} time{c.count === 1 ? '' : 's'}
                </div>
                <div className="muted user-meta">
                  You moved its mail to {where}: {c.items.slice(0, 3).map((i) => `“${i.subject || i.from}”`).join(', ')}
                </div>
              </div>
              <div className="user-actions">
                {rule && (
                  <button className="btn" onClick={() => onEdit(rule)}>
                    <Pencil size={14} /> Fix the rule
                  </button>
                )}
                <button className="icon-btn" title="Dismiss" onClick={() => dismiss(c)}>
                  <X size={15} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Rules out and in (26.12.24): a file to keep or share, a file to add from, or a copy into another mailbox. */
function RulesTransfer({ account, rules, onRules }: { account: AccountView; rules: AssistantRule[]; onRules: (r: AssistantRule[]) => void }) {
  const accounts = useAccounts();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const others = (accounts.data ?? []).filter((a) => a.id !== account.id);
  const plain = (r: AssistantRule): RuleInput => ({ name: r.name, instructions: r.instructions, conditions: r.conditions, actions: r.actions, enabled: r.enabled });
  const exportFile = () => {
    const blob = new Blob([JSON.stringify({ dreymailRules: 1, rules: rules.map(plain) }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rules-${account.email || account.name}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const addAll = async (to: string, list: RuleInput[]) => {
    let last: AssistantRule[] = [];
    for (const r of list) last = await api.saveAssistantRule(to, null, r);
    return last;
  };
  const importFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as { rules?: RuleInput[] } | RuleInput[];
      const list = (Array.isArray(parsed) ? parsed : (parsed.rules ?? [])).filter((r) => r && typeof r.name === 'string' && Array.isArray(r.actions));
      if (!list.length) throw new Error('No rules in that file');
      onRules(await addAll(account.id, list.map((r) => ({ name: r.name, instructions: r.instructions ?? '', conditions: r.conditions ?? {}, actions: r.actions, enabled: r.enabled !== false }))));
      setNote({ ok: true, text: `Added ${list.length} rule${list.length === 1 ? '' : 's'}.` });
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message });
    }
  };
  const copyTo = async (to: string) => {
    try {
      await addAll(to, rules.map(plain));
      setNote({ ok: true, text: `Copied ${rules.length} rule${rules.length === 1 ? '' : 's'} to ${others.find((a) => a.id === to)?.name ?? 'the other mailbox'}.` });
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message });
    }
  };
  return (
    <div className="row-buttons">
      <button className="btn" disabled={!rules.length} onClick={exportFile} title="Download this mailbox's rules as a file">
        Export rules
      </button>
      <label className="btn" title="Add rules from a file exported here or elsewhere">
        Import rules
        <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />
      </label>
      {others.length > 0 && rules.length > 0 && (
        <select className="input" style={{ width: 'auto' }} value="" onChange={(e) => e.target.value && void copyTo(e.target.value)}>
          <option value="">Copy rules to…</option>
          {others.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      )}
      {note && <span className={note.ok ? 'hint ok-text' : 'error-text'}>{note.text}</span>}
    </div>
  );
}

export function AssistantDialog({ account, folders, onClose, initialTab = 'setup' }: { account: AccountView; folders: AccountFolders | undefined; onClose: () => void; initialTab?: Tab }) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['ai', 'status'], queryFn: api.assistantStatus });
  const conns = useAiConnections(!!status.data?.allowed);
  const data = useQuery({ queryKey: ['ai', 'mailbox', account.id], queryFn: () => api.assistantMailbox(account.id), enabled: !!status.data?.allowed });
  const history = useQuery({ queryKey: ['ai', 'history', account.id], queryFn: () => api.assistantHistory(account.id), enabled: false });
  const [tab, setTab] = useState<Tab>(initialTab);
  const [editing, setEditing] = useState<{ id: string | null; rule: RuleInput } | null>(null);
  const [preview, setPreview] = useState<{ title: string; items: AssistantDecision[] } | null>(null);
  const [limit, setLimit] = useState(25);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addingConn, setAddingConn] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const setRules = (rules: AssistantRule[]) => {
    qc.setQueryData(['ai', 'mailbox', account.id], (old: typeof data.data) => (old ? { ...old, rules } : old));
  };
  const folderPaths = (folders?.folders ?? []).filter((f) => f.selectable && f.specialUse !== 'inbox').map((f) => f.path);

  const body = () => {
    if (!status.data || (status.data.allowed && (!data.data || !conns.data))) return <div className="dialog-body hint">Loading…</div>;
    if (!status.data.allowed) return <div className="dialog-body hint">Your role doesn't include the AI assistant. An administrator can turn it on for you.</div>;
    if (!status.data.acceptedTerms) return <Notice onAccept={() => void run(async () => (await api.acceptAssistantTerms(), void (await status.refetch())))} />;
    const { settings, rules } = data.data!;
    const hidden = hiddenRules(rules);
    const connections = conns.data!;
    const save = (s: Partial<typeof settings>) =>
      void run(async () => {
        const next = await api.saveAssistantSettings(account.id, { enabled: settings.enabled, connectionId: settings.connectionId, accuracy: settings.accuracy, holdNew: settings.holdNew ?? true, ...s });
        qc.setQueryData(['ai', 'mailbox', account.id], { settings: next, rules });
        void qc.invalidateQueries({ queryKey: ['ai', 'connections'] });
      });

    return (
      <>
        <div className="tabs" role="tablist">
          {(
            [
              ['setup', 'Setup', Settings2],
              ['rules', `Rules (${rules.length})`, ListChecks],
              ['test', 'Test', FlaskConical],
              ['cleanup', 'Clean up', Eraser],
              ['learning', 'Learning', GraduationCap],
              ['ask', 'Ask', MessageCircleQuestion],
              ['invoices', 'Invoices', Receipt],
              ['history', 'History', History],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={`tab ${tab === key ? 'on' : ''}`}
              onClick={() => {
                setTab(key);
                if (key === 'history') void history.refetch();
              }}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>
        <div className="dialog-body">
          {tab === 'setup' && (
            <div className="stack">
              <div>
                <label className="label" htmlFor="ai-conn">
                  AI connection
                </label>
                {connections.length > 0 && (
                  <select id="ai-conn" className="input" value={settings.connectionId ?? ''} onChange={(e) => save({ connectionId: e.target.value || null, ...(e.target.value ? {} : { enabled: false }) })}>
                    <option value="">Choose…</option>
                    {connections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.model}
                        {c.shared ? ' (shared)' : ''}
                      </option>
                    ))}
                  </select>
                )}
                {addingConn ? (
                  <ConnectionForm
                    initial={null}
                    canShare={status.data.canShare}
                    onCancel={() => setAddingConn(false)}
                    onSaved={(l) => {
                      qc.setQueryData(['ai', 'connections'], l);
                      setAddingConn(false);
                      const added = l.find((c) => !connections.some((o) => o.id === c.id));
                      if (added && !settings.connectionId) save({ connectionId: added.id });
                    }}
                  />
                ) : (
                  <button className="btn" style={{ marginTop: 8 }} onClick={() => setAddingConn(true)}>
                    <Plus size={14} /> Add AI connection
                  </button>
                )}
              </div>
              <AccuracySlider value={settings.accuracy} onChange={(accuracy) => save({ accuracy })} />
              <label className="check assistant-switch">
                <input type="checkbox" checked={settings.enabled} disabled={!settings.connectionId || busy} onChange={(e) => save({ enabled: e.target.checked })} />
                <span>
                  <strong>Sort new mail automatically</strong>
                  <span className="hint">New mail in this mailbox's inbox goes through your rules as it arrives, even while DreyMail isn't open.</span>
                </span>
              </label>
              <label className="check assistant-switch">
                <input type="checkbox" checked={settings.holdNew ?? true} disabled={!settings.enabled || busy} onChange={(e) => save({ holdNew: e.target.checked })} />
                <span>
                  <strong>Show new mail once it's sorted</strong>
                  <span className="hint">
                    New mail appears in DreyMail's inbox (and notifies you) only after your rules have run: already labeled, or not at all if a rule
                    moved it. If the AI takes longer than 90 seconds, the mail shows anyway. Other mail apps show it as it arrives.
                  </span>
                </span>
              </label>
              {!rules.length && <div className="hint">Next: add rules in the Rules tab, then try them in Test.</div>}
              {settings.connectionId && <DigestSetting accountId={account.id} />}
              <div className="hint warn-text">
                <AlertTriangle size={12} /> AI can make mistakes; you use the assistant at your own risk. Check the History tab now and then.
              </div>
              <AiGuideLink />
            </div>
          )}

          {tab === 'rules' && (
            <div className="stack">
              {!editing && (
                <div className="hint">Rules are checked from the top; the first that applies wins. Rules with only exact conditions don't use the AI at all.</div>
              )}
              {!editing && (
                <ul className="role-list">
                  {rules.map((r, i) => (
                    <li key={r.id} className={r.enabled ? '' : 'rule-off'}>
                      <label className="check" title={r.enabled ? 'On' : 'Off'}>
                        <input type="checkbox" checked={r.enabled} onChange={(e) => void run(async () => setRules(await api.saveAssistantRule(account.id, r.id, { ...r, enabled: e.target.checked })))} />
                      </label>
                      <div className="user-main">
                        <div className="user-name">{r.name}</div>
                        <div className="muted user-meta">
                          {r.instructions ? `“${r.instructions.slice(0, 120)}${r.instructions.length > 120 ? '…' : ''}”` : 'Exact conditions only'} → {r.actions.map(actionText).join(', ')}
                        </div>
                        {hidden.get(r.id) && (
                          <div className="hint warn-text">
                            <AlertTriangle size={12} /> Never applies: “{hidden.get(r.id)!.name}” above takes all its mail first.{' '}
                            <button
                              className="link-btn"
                              onClick={() => {
                                const ids = rules.map((x) => x.id).filter((id) => id !== r.id);
                                ids.splice(ids.indexOf(hidden.get(r.id)!.id), 0, r.id);
                                void run(async () => setRules(await api.orderAssistantRules(account.id, ids)));
                              }}
                            >
                              Move it above
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="user-actions">
                        <button className="icon-btn" title="Move up" disabled={i === 0} onClick={() => void run(async () => setRules(await api.orderAssistantRules(account.id, rules.map((x) => x.id).toSpliced(i - 1, 2, r.id, rules[i - 1]!.id))))}>
                          <ArrowUp size={15} />
                        </button>
                        <button className="icon-btn" title="Move down" disabled={i === rules.length - 1} onClick={() => void run(async () => setRules(await api.orderAssistantRules(account.id, rules.map((x) => x.id).toSpliced(i, 2, rules[i + 1]!.id, r.id))))}>
                          <ArrowDown size={15} />
                        </button>
                        <button className="icon-btn" title="Edit" onClick={() => setEditing({ id: r.id, rule: r })}>
                          <Pencil size={15} />
                        </button>
                        <button className="icon-btn danger-text" title="Delete" onClick={() => window.confirm(`Delete the rule "${r.name}"?`) && void run(async () => setRules(await api.deleteAssistantRule(account.id, r.id)))}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {!editing && <Corrections accountId={account.id} rules={rules} onEdit={(r: AssistantRule) => setEditing({ id: r.id, rule: r })} />}
              {!editing && <RulesTransfer account={account} rules={rules} onRules={setRules} />}
              {editing ? (
                <>
                  <RuleEditor
                    initial={editing.rule}
                    folders={folderPaths}
                    account={account}
                    busy={busy}
                    onCancel={() => {
                      setEditing(null);
                      setPreview(null);
                    }}
                    onSave={(rule) =>
                      void run(async () => {
                        setRules(await api.saveAssistantRule(account.id, editing.id, rule));
                        setEditing(null);
                        setPreview(null);
                      })
                    }
                    onTest={(rule) => void run(async () => setPreview({ title: `"${rule.name}" on your newest ${limit} messages`, items: (await api.assistantPreview(account.id, limit, rule)).decisions }))}
                  />
                  {preview && (
                    <div>
                      <label className="label">{preview.title}</label>
                      <Decisions items={preview.items} rules={rules} busy={busy} />
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <button className="btn" onClick={() => setEditing({ id: null, rule: EMPTY_RULE })}>
                    <Plus size={15} /> New rule
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'test' && (
            <div className="stack">
              <div className="hint">See what your rules would do with the newest messages in the inbox. Nothing changes unless you press Do it.</div>
              <div className="row-buttons">
                <select className="input" style={{ width: 'auto' }} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                  {[10, 25, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      Newest {n}
                    </option>
                  ))}
                </select>
                <button className="btn primary" disabled={busy || !settings.connectionId || !rules.some((r) => r.enabled)} onClick={() => void run(async () => setPreview({ title: '', items: (await api.assistantPreview(account.id, limit)).decisions }))}>
                  <Sparkles size={15} /> {busy ? 'Checking…' : 'Check now'}
                </button>
              </div>
              {!settings.connectionId && <div className="hint">Choose an AI connection in Setup first.</div>}
              {preview && !editing && (
                <Decisions
                  items={preview.items}
                  rules={rules}
                  busy={busy}
                  onApply={(d) =>
                    void run(async () => {
                      await api.assistantApply(account.id, d);
                      setPreview({ ...preview, items: preview.items.filter((x) => !(x.uid === d.uid && x.uidValidity === d.uidValidity)) });
                      void qc.invalidateQueries({ queryKey: ['messages'] });
                    })
                  }
                />
              )}
            </div>
          )}

          {tab === 'ask' && <AskPanel accountId={account.id} onOpen={onClose} />}
          {tab === 'invoices' && <InvoicesPanel account={account} folders={folderPaths} onOpen={onClose} />}
          {tab === 'learning' && <LearningTab accountId={account.id} hasConnection={!!settings.connectionId} folders={folderPaths} onRules={setRules} />}

          {tab === 'cleanup' && <CleanupTab accountId={account.id} accuracy={settings.accuracy} folders={folderPaths} hasConnection={!!settings.connectionId} hasRules={rules.some((r) => r.enabled)} dailyLimit={connections.find((c) => c.id === settings.connectionId)?.dailyLimit ?? 0} onRules={setRules} onBackground={onClose} />}

          {tab === 'history' && <AssistantReportPanel accountId={account.id} onRule={() => setTab('rules')} />}
          {tab === 'history' && (
            <div className="stack">
              {!history.data ? (
                <div className="hint">{history.isFetching ? 'Loading…' : ''}</div>
              ) : history.data.length === 0 ? (
                <div className="muted">Nothing yet. What the assistant does shows up here.</div>
              ) : (
                <ul className="decisions">
                  {history.data.map((h) => (
                    <li key={h.id} className={h.error ? 'error' : h.undone ? 'undone' : ''}>
                      <div className="user-main">
                        <div className="decision-subject">{h.subject || '(no subject)'}</div>
                        <div className="muted user-meta">
                          {new Date(h.at).toLocaleString()} · {h.source === 'auto' ? 'automatic' : h.source === 'manual' ? 'from Test' : 'cleanup'} · {h.from}
                        </div>
                        {h.error ? (
                          <div className="error-text">{h.error}</div>
                        ) : (
                          <div className="decision-rule">
                            <strong>{h.ruleName}</strong>: {h.actions.map(actionText).join(', ')}
                            {h.undone && <span className="muted"> · undone</span>}
                          </div>
                        )}
                      </div>
                      {h.undoable && (
                        <button className="btn" disabled={busy} onClick={() => void run(async () => (qc.setQueryData(['ai', 'history', account.id], await api.assistantUndo(account.id, h.id)), void qc.invalidateQueries({ queryKey: ['messages'] })))}>
                          <Undo2 size={14} /> Undo
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {error && <div className="error-text">{error}</div>}
        </div>
      </>
    );
  };

  return (
    <div className="overlay">
      {/* No closing on a click outside: it would lose what was typed. Close with × or Cancel. */}
      <div className="dialog" role="dialog" aria-modal="true" aria-label={`AI assistant for ${account.name}`} style={{ width: 'min(720px, 100%)', height: 'min(780px, calc(100dvh - 32px))' }}>
        <div className="dialog-head">
          <h2 className="assistant-title">
            {/* The mailbox goes to a second line where it doesn't fit beside the title, and only a name
                longer than the whole line shortens (…), never running under the close button (26.12.22). */}
            <span className="assistant-what">
              <Sparkles size={17} /> AI assistant
            </span>
            <span className="assistant-mailbox">
              <MailboxIcon icon={account.icon} image={account.iconImage} color={account.color} size={16} />
              <span className="assistant-name">{account.name}</span>
            </span>
          </h2>
          <button className="icon-btn" onClick={onClose} title="Close">
            <X size={17} />
          </button>
        </div>
        {body()}
      </div>
    </div>
  );
}

/** What the assistant did in the past week or month, per rule (26.12.24), above the History list. */
function AssistantReportPanel({ accountId, onRule }: { accountId: string; onRule: () => void }) {
  const [days, setDays] = useState(7);
  const q = useQuery({ queryKey: ['ai', 'report', accountId, days], queryFn: () => api.assistantReport(accountId, days), staleTime: 60_000 });
  const r = q.data;
  if (!r) return null;
  const idle = r.rules.filter((x) => x.enabled && x.matched === 0);
  const shaky = r.rules.filter((x) => x.matched > 0 && (x.undone + x.corrections) / x.matched >= 0.2);
  return (
    <div className="report">
      <div className="row-buttons">
        <label className="label">Report</label>
        <div className="segmented">
          {[7, 30].map((d) => (
            <button key={d} type="button" className={days === d ? 'on' : ''} onClick={() => setDays(d)} style={{ padding: '4px 10px' }}>
              {d === 7 ? 'Past week' : 'Past 30 days'}
            </button>
          ))}
        </div>
      </div>
      <div className="report-stats">
        <span>
          <strong>{r.checked.toLocaleString()}</strong> checked
        </span>
        <span>
          <strong>{r.acted.toLocaleString()}</strong> sorted by a rule
        </span>
        <span>
          <strong>{r.undone.toLocaleString()}</strong> undone
        </span>
        <span className={r.errors ? 'report-bad' : ''}>
          <strong>{r.errors.toLocaleString()}</strong> {r.errors === 1 ? 'error' : 'errors'}
        </span>
        <span>
          <strong>{r.requests.toLocaleString()}</strong> AI requests
        </span>
      </div>
      {r.recentErrors.length > 0 && (
        <ul className="report-errors">
          {r.recentErrors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {r.rules.length > 0 && (
        <table className="report-table">
          <thead>
            <tr>
              <th>Rule</th>
              <th>Sorted</th>
              <th>Undone</th>
              <th>Moved elsewhere</th>
            </tr>
          </thead>
          <tbody>
            {r.rules.map((x) => (
              <tr key={x.ruleId} className={x.enabled ? '' : 'rule-off'}>
                <td>{x.name}</td>
                <td>{x.matched}</td>
                <td>{x.undone || ''}</td>
                <td>{x.corrections || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(idle.length > 0 || shaky.length > 0) && (
        <div className="hint">
          {idle.length > 0 && <>Rules that sorted nothing: {idle.map((x) => x.name).join(', ')} (too narrow, or an earlier rule takes their mail). </>}
          {shaky.length > 0 && <>Often undone or moved elsewhere: {shaky.map((x) => x.name).join(', ')}, worth a look. </>}
          <button className="link-btn" onClick={onRule}>
            Open the rules
          </button>
        </div>
      )}
    </div>
  );
}
