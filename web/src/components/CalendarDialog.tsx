// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The calendar: a list of calendars with show/hide checkboxes (grouped as My calendars, by
// mailbox, and Shared with me), month / week / day / agenda views, and the event and calendar
// editors. Repeating events are expanded here, in the browser's time zone. Shown as a page of its
// own (/calendar), filling the space of the message list and reader.
// Modified by samschultzponsys, 2026-11-17: the event editor moved to EventEditor.tsx (repeats, reminders, guests, meetings).
// Modified by samschultzponsys, 2026-11-22: opens on an event found by the search at the top.
// Modified by samschultzponsys, 2026-11-23: names of your own for calendars; colors that follow the mailbox; Microsoft 365 group calendars.
// Modified by samschultzponsys, 2026-11-18: drag events to another time or day in the week and day views; show-as.
// Modified by samschultzponsys, 2026-12-01: a dragged event with guests asks whether to send them the update; drag in the month view and all-day row; why group calendars are missing.
// Modified by samschultzponsys, 2026-12-02: a drag sends only the new time; a failed move says so.
// Modified by samschultzponsys, 2026-12-15: today stands out: a "Today" tag, a tinted, outlined cell and column.
// Modified by samschultzponsys, 2026-12-18: a new event starts in the calendar used last; a saved event is looked for again a little later.
// Modified by samschultzponsys, 2026-12-16: events kept longer, shown from what's kept while a range loads, the next and previous ranges read ahead.
// Modified by samschultzponsys, 2026-12-21: events asked again every 30 s while open, and on coming back.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Link2, MapPin, Menu, Pencil, Plus, RefreshCw, Repeat, Trash2, Video, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, Fragment } from 'react';
import { occurrences, type CalendarEvent, type CalendarSourceView, type CalendarView, type EventOccurrence } from '../../../shared/calendar';
import type { AccountView } from '../../../shared/types';
import { fetchJson } from '../api';
import { keptEvents } from '../calendarKept';
import { ACCOUNT_COLORS } from '../util';
import { EventEditor, lastCalendar } from './EventEditor';

type Mode = 'month' | 'week' | 'day' | 'agenda';
const DAY = 86_400_000;
const AGENDA_DAYS = 30;

/** The days a view shows: [first, after the last). */
function rangeOf(mode: Mode, cursor: Date): [Date, Date] {
  if (mode === 'month') {
    const start = startOfWeek(new Date(cursor.getFullYear(), cursor.getMonth(), 1));
    return [start, addDays(start, 42)];
  }
  if (mode === 'week') return [startOfWeek(cursor), addDays(startOfWeek(cursor), 7)];
  if (mode === 'day') return [cursor, addDays(cursor, 1)];
  return [cursor, addDays(cursor, AGENDA_DAYS)];
}

/** The cursor one step back or forward. */
function stepped(mode: Mode, c: Date, dir: number): Date {
  return mode === 'month' ? new Date(c.getFullYear(), c.getMonth() + dir, 1) : addDays(c, dir * (mode === 'week' ? 7 : mode === 'day' ? 1 : AGENDA_DAYS));
}

/** A range's events: fresh for a minute, kept half an hour after the calendar closes (26.12.32). */
// Asked again every 30 s while the calendar is open, and on coming back to it (26.12.40), so changes
// made in Outlook or Google show within about a minute; before, only after a few.
const eventsQuery = (from: Date, to: Date) => ({ queryKey: ['events', from.getTime(), to.getTime()], staleTime: 30_000, gcTime: 30 * 60_000, refetchInterval: 30_000, refetchOnWindowFocus: true });

const pad = (n: number) => String(n).padStart(2, '0');
/** Local calendar day as YYYY-MM-DD. */
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const utcKeyOf = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = (d: Date) => addDays(startOfDay(d), -d.getDay());
const timeLabel = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The local days an occurrence covers. */
function daysOf(o: EventOccurrence): string[] {
  const out: string[] = [];
  if (o.allDay) {
    const end = Date.parse(o.occurrenceEnd);
    for (let t = Date.parse(o.occurrenceStart); t < end && out.length < 400; t += DAY) out.push(utcKeyOf(new Date(t)));
    return out.length ? out : [utcKeyOf(new Date(o.occurrenceStart))];
  }
  const end = Math.max(Date.parse(o.occurrenceStart), Date.parse(o.occurrenceEnd) - 1);
  for (let d = startOfDay(new Date(o.occurrenceStart)); d.getTime() <= end && out.length < 400; d = addDays(d, 1)) out.push(keyOf(d));
  return out;
}

const calendarsApi = {
  list: (refresh = false) => fetchJson<CalendarView[]>('GET', `/api/calendars${refresh ? '?refresh=1' : ''}`),
  sources: () => fetchJson<CalendarSourceView[]>('GET', '/api/calendar-sources'),
  people: () => fetchJson<{ id: string; name: string }[]>('GET', '/api/calendars/people'),
  events: (from: number, to: number, live = false) =>
    fetchJson<CalendarEvent[]>('GET', `/api/events?from=${encodeURIComponent(new Date(from).toISOString())}&to=${encodeURIComponent(new Date(to).toISOString())}${live ? '&live=1' : ''}`),
};

/** The calendar page; `onNav` opens the folder drawer (phones and tablets). */
export function CalendarDialog({ accounts, onNav, focus }: { accounts: AccountView[]; onNav: () => void; focus?: CalendarEvent }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>(() => (window.matchMedia('(max-width: 700px)').matches ? 'agenda' : 'month'));
  // Opened from the search at the top (DreyMail 12.1): on that event's day, with the event open.
  const [cursor, setCursor] = useState(() => startOfDay(focus ? new Date(focus.allDay ? `${focus.start.slice(0, 10)}T12:00:00` : focus.start) : new Date()));
  const [editing, setEditing] = useState<{ event: Partial<CalendarEvent> } | null>(() => (focus ? { event: focus } : null));
  const [calEditing, setCalEditing] = useState<CalendarView | 'new' | null>(null);
  const [showList, setShowList] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** An event dropped at a new time: shown there while asking about the guests and saving. */
  const [moving, setMoving] = useState<{ o: EventOccurrence; start: number; ask: boolean } | null>(null);

  const cals = useQuery({ queryKey: ['calendars'], queryFn: () => calendarsApi.list(), staleTime: 60_000 });
  const sources = useQuery({ queryKey: ['calendar-sources'], queryFn: calendarsApi.sources, enabled: !!cals.data });
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const calMap = useMemo(() => new Map((cals.data ?? []).map((c) => [c.id, c])), [cals.data]);

  // The days shown.
  const [from, to] = useMemo(() => rangeOf(mode, cursor), [mode, cursor]);
  // All-day events sit on UTC midnights, so ask for a day more on each side.
  const evQ = useQuery({
    ...eventsQuery(from, to),
    // Provider problems are found while reading events: refresh the connection list afterwards.
    queryFn: () => calendarsApi.events(from.getTime() - DAY, to.getTime() + DAY).finally(() => void qc.invalidateQueries({ queryKey: ['calendar-sources'] })),
    enabled: !!cals.data,
    // 26.12.32: while a range loads, the events already here for those days show.
    placeholderData: () => keptEvents(qc.getQueriesData<CalendarEvent[]>({ queryKey: ['events'] }), from.getTime() - DAY, to.getTime() + DAY),
  });
  // ...and the ranges before and after are read ahead, so stepping through is instant.
  const loaded = !!evQ.data && !evQ.isPlaceholderData;
  useEffect(() => {
    if (!loaded) return;
    for (const dir of [1, -1]) {
      const [f, t] = rangeOf(mode, stepped(mode, cursor, dir));
      void qc.prefetchQuery({ ...eventsQuery(f, t), queryFn: () => calendarsApi.events(f.getTime() - DAY, t.getTime() + DAY) });
    }
  }, [loaded, mode, cursor, qc]);

  /** Occurrences per local day key, all-day events first, then by start. */
  const byDay = useMemo(() => {
    const map = new Map<string, EventOccurrence[]>();
    const firstKey = keyOf(from);
    const lastKey = keyOf(addDays(to, -1));
    // An event being moved shows at its new time while that is asked and saved (26.12.1).
    const shift = (o: EventOccurrence): EventOccurrence => {
      if (!moving || moving.o.id !== o.id || moving.o.occurrenceStart !== o.occurrenceStart) return o;
      const length = Date.parse(o.occurrenceEnd) - Date.parse(o.occurrenceStart);
      return { ...o, occurrenceStart: new Date(moving.start).toISOString(), occurrenceEnd: new Date(moving.start + length).toISOString() };
    };
    for (const e of evQ.data ?? []) {
      if (!calMap.get(e.calendarId)?.visible) continue;
      for (const o0 of occurrences(e, from.getTime() - DAY, to.getTime() + DAY)) {
        const o = shift(o0);
        for (const k of daysOf(o)) if (k >= firstKey && k <= lastKey) map.set(k, [...(map.get(k) ?? []), o]);
      }
    }
    for (const list of map.values()) list.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.occurrenceStart.localeCompare(b.occurrenceStart));
    return map;
  }, [evQ.data, calMap, from, to, moving]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['events'] });
  };
  /** After a change: now, and again a little later, for Google or Outlook slow to list it (26.12.35). */
  const refreshAfterChange = () => {
    refresh();
    window.setTimeout(refresh, 8000);
  };
  /**
   * An event dragged to a new time (DreyMail 10.2). One occurrence of a repeating event moves on
   * its own. With guests (and you the organizer), you're asked first whether they get the update
   * (26.12.1); without, it just moves.
   */
  const moveEvent = (o: EventOccurrence, start: number) => {
    const ask = o.isOrganizer !== false && guestsOf(o).length > 0;
    setMoving({ o, start, ask });
    if (!ask) void saveMove(o, start, true);
  };
  const saveMove = async (o: EventOccurrence, start: number, notify: boolean) => {
    setMoving({ o, start, ask: false });
    const length = Date.parse(o.occurrenceEnd) - Date.parse(o.occurrenceStart);
    const local = calMap.get(o.calendarId)?.source === 'local';
    const repeatingHere = local && o.recurrence !== 'none';
    const body = {
      ...o,
      start: new Date(start).toISOString(),
      end: new Date(start + length).toISOString(),
      ...(repeatingHere ? { recurrence: 'none', until: null, count: null, scope: 'this', occurrenceStart: o.occurrenceStart } : {}),
      ...(!local ? { instance: !!o.instance } : {}),
      timeZone: o.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(o.isOrganizer === false ? { attendees: undefined } : {}),
      notify,
      // Only the time changes (26.12.3): Google and Outlook get just that.
      move: true,
    };
    try {
      const r = await fetchJson<{ warning?: string }>('PUT', `/api/events/${encodeURIComponent(o.id)}`, body);
      if (r?.warning) setError(r.warning);
    } catch (e) {
      setError(`Couldn't move “${o.title}”: ${(e as Error).message}`);
    }
    // Shown at the new time until the calendar has it.
    await qc.refetchQueries({ queryKey: ['events'] }).catch(() => undefined);
    setMoving(null);
  };
  const canMoveOcc = (o: EventOccurrence) => !o.readOnly && calMap.get(o.calendarId)?.access !== 'view';

  // Month view and the all-day row (26.12.1): drag a chip to another day; it keeps its time.
  const [chipDrag, setChipDrag] = useState<{ key: string; over: number | null } | null>(null);
  const startChipDrag = (e: React.PointerEvent<HTMLButtonElement>, o: EventOccurrence) => {
    if (e.button !== 0 || !canMoveOcc(o)) return;
    const dayAt = (x: number, y: number) => {
      const el = document.elementsFromPoint(x, y).find((n) => n instanceof HTMLElement && n.dataset.drop) as HTMLElement | undefined;
      return el ? Number(el.dataset.drop) : null;
    };
    const origin = dayAt(e.clientX, e.clientY);
    if (origin === null) return;
    const key = `${o.id}-${o.occurrenceStart}`;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    let over: number | null = origin;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      moved = true;
      over = dayAt(ev.clientX, ev.clientY);
      setChipDrag({ key, over });
    };
    const up = (ev: PointerEvent) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      setChipDrag(null);
      if (!moved) return ev.type === 'pointerup' ? open(o) : undefined;
      if (ev.type !== 'pointerup' || over === null || over === origin) return;
      const days = Math.round((over - origin) / DAY);
      const s = new Date(o.occurrenceStart);
      // All-day events sit on UTC midnights; timed ones keep their local time of day.
      const start = o.allDay ? s.getTime() + days * DAY : new Date(s.getFullYear(), s.getMonth(), s.getDate() + days, s.getHours(), s.getMinutes()).getTime();
      moveEvent(o, start);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const syncNow = async () => {
    setSyncing(true);
    try {
      qc.setQueryData(['calendars'], await calendarsApi.list(true));
      // The range on screen read live from Google, Outlook and CalDAV (26.12.35), the rest again later.
      qc.setQueryData(eventsQuery(from, to).queryKey, await calendarsApi.events(from.getTime() - DAY, to.getTime() + DAY, true));
      void qc.invalidateQueries({ queryKey: ['events'], predicate: (q) => q.queryKey[1] !== from.getTime() || q.queryKey[2] !== to.getTime() });
      void qc.invalidateQueries({ queryKey: ['calendar-sources'] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  };
  const reconnect = async (src: CalendarSourceView) => {
    const acc = accounts.find((a) => a.id === src.id);
    try {
      const { url } = await fetchJson<{ url: string }>('POST', `/api/oauth/${src.kind}/start`, { color: acc?.color ?? '#22d3ee' });
      window.location.href = url;
    } catch (e) {
      setError((e as Error).message);
    }
  };
  /** Sign in to the Outlook mailbox again, allowing its group calendars (DreyMail 12.5). */
  const allowGroupCalendars = async (src: CalendarSourceView) => {
    const acc = accounts.find((a) => a.id === src.id);
    try {
      const { url } = await fetchJson<{ url: string }>('POST', '/api/oauth/microsoft/start', { color: acc?.color ?? '#3b82f6', allow: ['groups'] });
      window.location.href = url;
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const setCals = (l: CalendarView[]) => {
    qc.setQueryData(['calendars'], l);
    refresh();
  };
  const toggle = (c: CalendarView) => void fetchJson<CalendarView[]>('PUT', `/api/calendars/${encodeURIComponent(c.id)}/visible`, { visible: !c.visible }).then(setCals, (e: Error) => setError(e.message));

  const step = (dir: number) => setCursor((c) => stepped(mode, c, dir));
  const title =
    mode === 'month'
      ? cursor.toLocaleDateString([], { month: 'long', year: 'numeric' })
      : mode === 'day'
        ? cursor.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
        : `${from.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${addDays(to, -1).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`;

  const writable = (cals.data ?? []).filter((c) => c.access !== 'view');
  const newEvent = (day: Date, hour?: number) => {
    // The calendar used last for a new event, if it's still there and shown (26.12.33).
    const last = lastCalendar();
    const cal = writable.find((c) => c.id === last && c.visible) ?? writable.find((c) => c.visible) ?? writable[0];
    if (!cal) return setError('None of your calendars can take new events. Make a calendar first.');
    const start = hour === undefined ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.min(new Date().getHours() + 1, 23)) : new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour);
    setEditing({ event: { calendarId: cal.id, start: start.toISOString(), end: new Date(start.getTime() + 3_600_000).toISOString(), allDay: false, recurrence: 'none', until: null, title: '', location: '', notes: '' } });
  };
  const open = (o: EventOccurrence) => setEditing({ event: o });

  const chip = (o: EventOccurrence, compact = false) => {
    const c = calMap.get(o.calendarId);
    return (
      <button
        key={`${o.id}-${o.occurrenceStart}`}
        className={`cal-chip ${o.allDay ? 'allday' : ''} ${canMoveOcc(o) ? 'movable' : ''} ${chipDrag?.key === `${o.id}-${o.occurrenceStart}` ? 'dragging' : ''}`}
        style={{ ['--cal' as string]: c?.color ?? 'var(--accent)' }}
        onPointerDown={(e) => {
          e.stopPropagation();
          startChipDrag(e, o);
        }}
        onClick={(e) => {
          e.stopPropagation();
          // Movable chips open on pointer-up (a drag is not a click).
          if (!canMoveOcc(o)) open(o);
        }}
        onKeyDown={(e) => {
          if (canMoveOcc(o) && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            open(o);
          }
        }}
        title={canMoveOcc(o) ? `${o.title} (drag to another day)` : o.title}
      >
        {!o.allDay && <span className="cal-time">{timeLabel(new Date(o.occurrenceStart))}</span>}
        <span className="cal-title">{o.title}</span>
        {!compact && (o.recurrence !== 'none' || o.instance) && <Repeat size={11} />}
        {!compact && o.joinUrl && <Video size={11} />}
      </button>
    );
  };

  // ---- the calendar list ----------------------------------------------------------------
  // My calendars, then each mailbox (its own calendars, its Google/Outlook calendars and CalDAV
  // accounts shown under it), then CalDAV accounts of their own, then calendars shared with me.
  const all = cals.data ?? [];
  const srcs = sources.data ?? [];
  const groups: { key: string; label: string; items: CalendarView[]; problems: CalendarSourceView[]; caldav: CalendarSourceView[]; allowGroups?: CalendarSourceView; groupsNote?: string; groupsSource?: CalendarSourceView }[] = [];
  const isMine = (c: CalendarView) => c.source !== 'local' || c.access === 'owner';
  const known = (id: string | null) => !!id && accounts.some((a) => a.id === id);
  groups.push({ key: 'mine', label: 'My calendars', items: all.filter((c) => c.source === 'local' && c.access === 'owner' && !known(c.accountId)), problems: [], caldav: [] });
  for (const a of accounts) {
    const items = all.filter((c) => isMine(c) && c.accountId === a.id);
    const here = srcs.filter((x) => x.accountId === a.id);
    // Group calendars after the mailbox's own (DreyMail 12.5).
    items.sort((x, y) => Number(!!x.group) - Number(!!y.group));
    const allowGroups = here.find((x) => x.kind === 'microsoft' && x.groups === false);
    // Why the group calendars are missing, if the server knows (26.12.1).
    const groupsSource = here.find((x) => x.kind === 'microsoft' && x.groupsError);
    const groupsNote = groupsSource?.groupsError;
    if (items.length || here.some((x) => x.error)) groups.push({ key: a.id, label: a.name, items, problems: here.filter((x) => x.error), caldav: here.filter((x) => x.kind === 'caldav'), allowGroups, groupsNote, groupsSource });
  }
  for (const x of srcs.filter((x) => x.kind === 'caldav' && !known(x.accountId)))
    groups.push({ key: x.id, label: x.name, items: all.filter((c) => c.source === 'caldav' && c.sourceId === x.id), problems: x.error ? [x] : [], caldav: [x] });
  const shared = all.filter((c) => c.source === 'local' && c.access !== 'owner');
  if (shared.length) groups.push({ key: 'shared', label: 'Shared with me', items: shared, problems: [], caldav: [] });

  const list = (
    <aside className={`cal-list ${showList ? 'open' : ''}`}>
      {groups.map((g) => (
        <div key={g.key} className="cal-group">
          <div className="cal-group-label">{g.label}</div>
          {g.items.map((c, i) => (
            <Fragment key={c.id}>
            {c.group && !g.items[i - 1]?.group && <div className="cal-sub-label">Groups</div>}
            <div className="cal-item">
              <label className="check" title={c.visible ? 'Hide this calendar' : 'Show this calendar'}>
                <input type="checkbox" checked={c.visible} onChange={() => toggle(c)} style={{ accentColor: c.color }} />
                <span className="cal-dot" style={{ background: c.color }} />
                <span className="cal-name" title={c.officialName ? `${c.name} (${c.officialName})` : c.name}>
                  {c.name}
                </span>
              </label>
              {c.source === 'local' && c.access !== 'owner' && <span className="muted cal-owner">{c.ownerName}</span>}
              <button className="icon-btn" title={c.source === 'local' && c.access === 'owner' ? 'Edit and share' : 'Details'} onClick={() => setCalEditing(c)}>
                <Pencil size={13} />
              </button>
            </div>
            </Fragment>
          ))}
          {g.allowGroups && (
            <div className="cal-allow hint">
              Calendars of your Microsoft 365 groups?{' '}
              <button className="link-btn" onClick={() => void allowGroupCalendars(g.allowGroups!)}>
                Allow
              </button>
              {g.groupsNote && (
                <details className="cal-groups-why">
                  <summary>Allowed it already?</summary>
                  {g.groupsNote}
                </details>
              )}
            </div>
          )}
          {!g.allowGroups && g.groupsNote && (
            <div className="cal-allow hint">
              <AlertTriangle size={13} /> Group calendars: {g.groupsNote}{' '}
              {g.groupsSource && (
                <button className="link-btn" onClick={() => void allowGroupCalendars(g.groupsSource!)}>
                  Allow again
                </button>
              )}
            </div>
          )}
          {g.problems.map((x) => (
            <div key={x.id} className="cal-problem">
              <AlertTriangle size={13} />
              <span>{x.error}</span>
              {x.reconnect && (
                <button className="btn" onClick={() => void reconnect(x)}>
                  Reconnect
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
      <button className="btn" onClick={() => setCalEditing('new')}>
        <Plus size={14} /> New calendar
      </button>
      <button className="btn" onClick={() => setConnecting(true)} title="Nextcloud, iCloud, Fastmail and other CalDAV calendars">
        <Link2 size={14} /> Connect CalDAV
      </button>
      {srcs.some((x) => x.kind !== 'caldav') ? null : accounts.some((a) => a.auth === 'password') && <div className="hint">Google and Outlook calendars appear here for mailboxes added with Google or Microsoft sign-in.</div>}
    </aside>
  );

  // ---- the views ------------------------------------------------------------------------
  const today = keyOf(new Date());
  let body: React.ReactNode;
  if (mode === 'month') {
    const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
    body = (
      <div className="cal-month">
        {days.slice(0, 7).map((d) => (
          <div key={`h${d.getDay()}`} className="cal-weekday">
            {d.toLocaleDateString([], { weekday: 'short' })}
          </div>
        ))}
        {days.map((d) => {
          const k = keyOf(d);
          const items = byDay.get(k) ?? [];
          return (
            <div key={k} data-drop={d.getTime()} className={`cal-cell ${d.getMonth() !== cursor.getMonth() ? 'other' : ''} ${k === today ? 'today' : ''} ${chipDrag?.over === d.getTime() ? 'drop-here' : ''}`} onClick={() => newEvent(d)}>
              <button
                className="cal-daynum"
                onClick={(e) => {
                  e.stopPropagation();
                  setCursor(d);
                  setMode('day');
                }}
              >
                {d.getDate()}
              </button>
              {k === today && <span className="cal-today-tag">Today</span>}
              {items.slice(0, 3).map((o) => chip(o, true))}
              {items.length > 3 && (
                <button
                  className="cal-more"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCursor(d);
                    setMode('day');
                  }}
                >
                  +{items.length - 3} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  } else if (mode === 'agenda') {
    const days = Array.from({ length: AGENDA_DAYS }, (_, i) => addDays(from, i)).filter((d) => byDay.has(keyOf(d)));
    body = (
      <div className="cal-agenda">
        {days.length === 0 && <div className="muted">Nothing in the next {AGENDA_DAYS} days.</div>}
        {days.map((d) => (
          <div key={keyOf(d)} className="cal-agenda-day">
            <div className={`cal-agenda-date ${keyOf(d) === today ? 'today' : ''}`}>
              {keyOf(d) === today && <span className="cal-today-tag">Today</span>}
              {d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
            </div>
            <div className="cal-agenda-items">
              {(byDay.get(keyOf(d)) ?? []).map((o) => (
                <button key={`${o.id}-${o.occurrenceStart}`} className="cal-agenda-item" onClick={() => open(o)}>
                  <span className="cal-dot" style={{ background: calMap.get(o.calendarId)?.color }} />
                  <span className="cal-agenda-time">{o.allDay ? 'All day' : `${timeLabel(new Date(o.occurrenceStart))} – ${timeLabel(new Date(o.occurrenceEnd))}`}</span>
                  <span className="cal-title">{o.title}</span>
                  {o.location && (
                    <span className="muted cal-loc">
                      <MapPin size={11} /> {o.location}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  } else {
    const days = Array.from({ length: mode === 'week' ? 7 : 1 }, (_, i) => addDays(from, i));
    body = (
      <div className="cal-time-grid" style={{ ['--cols' as string]: days.length }}>
        <div className="cal-tg-head">
          <div />
          {days.map((d) => (
            <button
              key={keyOf(d)}
              className={`cal-tg-day ${keyOf(d) === today ? 'today' : ''}`}
              onClick={() => {
                setCursor(d);
                setMode('day');
              }}
            >
              {d.toLocaleDateString([], { weekday: 'short' })} <b>{d.getDate()}</b>
            </button>
          ))}
          <div className="cal-tg-label muted">All day</div>
          {days.map((d) => (
            <div key={keyOf(d)} data-drop={d.getTime()} className={`cal-tg-allday ${keyOf(d) === today ? 'today' : ''} ${chipDrag?.over === d.getTime() ? 'drop-here' : ''}`}>
              {(byDay.get(keyOf(d)) ?? []).filter((o) => o.allDay).map((o) => chip(o, true))}
            </div>
          ))}
        </div>
        <div className="cal-tg-body">
          <div className="cal-tg-hours">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="cal-tg-hour muted">
                {h ? timeLabel(new Date(2000, 0, 1, h)) : ''}
              </div>
            ))}
          </div>
          {days.map((d) => (
            <DayColumn
              key={keyOf(d)}
              day={d}
              items={(byDay.get(keyOf(d)) ?? []).filter((o) => !o.allDay)}
              color={(id) => calMap.get(id)?.color}
              onNew={(h) => newEvent(d, h)}
              onOpen={open}
              canMove={canMoveOcc}
              onMove={moveEvent}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <section className="pane cal-pane" aria-label="Calendar">
      <div className="cal-page">
        <div className="dialog-head cal-head">
          <button className="icon-btn mobile-only" onClick={onNav} title="Folders">
            <Menu size={18} />
          </button>
          <button className="icon-btn cal-list-toggle" title="Calendars" onClick={() => setShowList((s) => !s)}>
            <CalendarDays size={17} />
          </button>
          <h2 className="cal-range">{title}</h2>
          <button className="btn" onClick={() => setCursor(startOfDay(new Date()))}>
            Today
          </button>
          <button className={`icon-btn ${syncing || evQ.isFetching ? 'spinning' : ''}`} title="Refresh from Google, Outlook and CalDAV" onClick={() => void syncNow()}>
            <RefreshCw size={16} />
          </button>
          <button className="icon-btn" title="Previous" onClick={() => step(-1)}>
            <ChevronLeft size={17} />
          </button>
          <button className="icon-btn" title="Next" onClick={() => step(1)}>
            <ChevronRight size={17} />
          </button>
          <div className="segmented cal-modes">
            {(['month', 'week', 'day', 'agenda'] as Mode[]).map((m) => (
              <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
                {m[0]!.toUpperCase() + m.slice(1)}
              </button>
            ))}
          </div>
          <button className="btn primary" onClick={() => newEvent(mode === 'month' && cursor.getMonth() !== new Date().getMonth() ? cursor : startOfDay(new Date()))} title="New event">
            <Plus size={15} /> <span className="cal-new-label">Event</span>
          </button>
        </div>
        {error && (
          <div className="error-text cal-error" onClick={() => setError(null)}>
            {error}
          </div>
        )}
        <div className="cal-main">
          {list}
          <div className="cal-view">{!cals.data ? <div className="hint">Loading…</div> : body}</div>
        </div>
      </div>
      {moving?.ask && (
        <MoveDialog
          event={moving.o}
          start={moving.start}
          outlook={calMap.get(moving.o.calendarId)?.source === 'microsoft'}
          onSend={() => void saveMove(moving.o, moving.start, true)}
          onQuiet={() => void saveMove(moving.o, moving.start, false)}
          onCancel={() => setMoving(null)}
        />
      )}
      {editing && (
        <EventEditor
          event={editing.event}
          calendars={cals.data ?? []}
          accounts={accounts}
          onClose={() => setEditing(null)}
          onSaved={(warning) => {
            setEditing(null);
            if (warning) setError(warning);
            refreshAfterChange();
          }}
        />
      )}
      {calEditing && (
        <CalendarEditor
          calendar={calEditing === 'new' ? null : calEditing}
          source={calEditing === 'new' ? null : srcs.find((x) => x.id === calEditing.sourceId) ?? null}
          accounts={accounts}
          onClose={() => setCalEditing(null)}
          onSaved={(l) => (setCals(l), setCalEditing(null), void qc.invalidateQueries({ queryKey: ['calendar-sources'] }))}
        />
      )}
      {connecting && (
        <CalDavDialog
          accounts={accounts}
          onClose={() => setConnecting(false)}
          onSaved={(l) => {
            setCals(l);
            setConnecting(false);
            void qc.invalidateQueries({ queryKey: ['calendar-sources'] });
          }}
        />
      )}
    </section>
  );
}

/** One day in the week or day view: hour rows, with overlapping events side by side. */
function DayColumn({
  day,
  items,
  color,
  onNew,
  onOpen,
  canMove,
  onMove,
}: {
  day: Date;
  items: EventOccurrence[];
  color: (calendarId: string) => string | undefined;
  onNew: (hour: number) => void;
  onOpen: (o: EventOccurrence) => void;
  /** Whether an event can be dragged to another time (DreyMail 10.2). */
  canMove?: (o: EventOccurrence) => boolean;
  /** Dropped at a new start (ms). */
  onMove?: (o: EventOccurrence, start: number) => void;
}) {
  const dayStart = day.getTime();
  const dayEnd = addDays(day, 1).getTime();
  // Lanes: each event goes in the first lane that is free at its start.
  const placed = useMemo(() => {
    const lanes: number[] = [];
    const out = items.map((o) => {
      const s = Math.max(Date.parse(o.occurrenceStart), dayStart);
      const e = Math.min(Math.max(Date.parse(o.occurrenceEnd), s + 15 * 60_000), dayEnd);
      let lane = lanes.findIndex((end) => end <= s);
      if (lane < 0) lane = lanes.push(0) - 1;
      lanes[lane] = e;
      return { o, s, e, lane };
    });
    return out.map((p) => ({ ...p, lanes: Math.max(1, ...out.filter((q) => q.s < p.e && q.e > p.s).map((q) => q.lane + 1)) }));
  }, [items, dayStart, dayEnd]);
  // Dragging (DreyMail 10.2): 15-minute steps, to another day of the week view too.
  const [drag, setDrag] = useState<{ key: string; dx: number; dy: number; minutes: number; dayShift: number } | null>(null);
  const col = useRef<HTMLDivElement>(null);
  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, o: EventOccurrence) => {
    if (e.button !== 0 || !canMove?.(o) || !onMove || !col.current) return;
    const key = `${o.id}-${o.occurrenceStart}`;
    const own = col.current.getBoundingClientRect();
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    let last = { dx: 0, dy: 0, minutes: 0, dayShift: 0 };
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      moved = true;
      const minutes = Math.round(((ev.clientY - y0) / own.height) * 1440 / 15) * 15;
      const under = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => el instanceof HTMLElement && el.dataset.day) as HTMLElement | undefined;
      const dayShift = under ? Math.round((Number(under.dataset.day) - dayStart) / DAY) : last.dayShift;
      const dx = under ? under.getBoundingClientRect().left - own.left : last.dx;
      last = { dx, dy: (minutes / 1440) * own.height, minutes, dayShift };
      setDrag({ key, ...last });
    };
    const up = (ev: PointerEvent) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      setDrag(null);
      // Taken over by the browser (a scroll on a touch screen): neither a move nor a click.
      if (ev.type !== 'pointerup') return;
      if (!moved) return onOpen(o);
      if (last.minutes || last.dayShift) {
        const from = new Date(o.occurrenceStart);
        const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + last.dayShift, from.getHours(), from.getMinutes() + last.minutes);
        onMove(o, to.getTime());
      }
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const now = Date.now();
  return (
    <div className={`cal-tg-col ${now >= dayStart && now < dayEnd ? 'today' : ''}`} ref={col} data-day={dayStart}>
      {Array.from({ length: 24 }, (_, h) => (
        <div key={h} className="cal-tg-slot" onClick={() => onNew(h)} />
      ))}
      {now >= dayStart && now < dayEnd && <div className="cal-now" style={{ top: `${((now - dayStart) / DAY) * 100}%` }} />}
      {placed.map(({ o, s, e, lane, lanes }) => {
        const key = `${o.id}-${o.occurrenceStart}`;
        const dragging = drag?.key === key ? drag : null;
        const shownStart = dragging ? new Date(new Date(o.occurrenceStart).getTime() + dragging.minutes * 60_000 + dragging.dayShift * DAY) : new Date(o.occurrenceStart);
        const shownEnd = dragging ? new Date(new Date(o.occurrenceEnd).getTime() + dragging.minutes * 60_000 + dragging.dayShift * DAY) : new Date(o.occurrenceEnd);
        return (
          <button
            key={key}
            className={`cal-block ${e - s < 45 * 60_000 ? 'short' : ''} ${dragging ? 'dragging' : ''} ${canMove?.(o) ? 'movable' : ''} ${o.showAs ? `show-${o.showAs}` : ''}`}
            style={{
              ['--cal' as string]: color(o.calendarId) ?? 'var(--accent)',
              top: `${((s - dayStart) / DAY) * 100}%`,
              height: `${((e - s) / DAY) * 100}%`,
              left: `${(lane / lanes) * 100}%`,
              width: `${100 / lanes}%`,
              ...(dragging ? { transform: `translate(${dragging.dx}px, ${dragging.dy}px)`, zIndex: 5 } : {}),
            }}
            onPointerDown={(ev) => startDrag(ev, o)}
            onClick={(ev) => {
              // Movable blocks open on pointer-up (a drag is not a click).
              if (canMove?.(o) && onMove) ev.preventDefault();
              else onOpen(o);
            }}
            onKeyDown={(ev) => ev.key === 'Enter' && onOpen(o)}
            title={canMove?.(o) ? `${o.title} (drag to move)` : o.title}
          >
            <span className="cal-title">{o.title}</span>
            <span className="cal-time">{e - s < 45 * 60_000 ? timeLabel(shownStart) : `${timeLabel(shownStart)} – ${timeLabel(shownEnd)}`}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---- moving an event with guests (26.12.1) ------------------------------------------------------

/** The people invited (rooms answer by themselves). */
function guestsOf(o: EventOccurrence) {
  return (o.attendees ?? []).filter((a) => !a.resource);
}

function MoveDialog({ event, start, outlook, onSend, onQuiet, onCancel }: { event: EventOccurrence; start: number; outlook: boolean; onSend: () => void; onQuiet: () => void; onCancel: () => void }) {
  const n = guestsOf(event).length;
  const when = new Date(start);
  const time = event.allDay
    ? new Date(`${when.toISOString().slice(0, 10)}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
    : when.toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <div className="overlay" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="dialog move-dialog" role="alertdialog" aria-modal="true" aria-labelledby="move-title" style={{ width: 'min(440px, 100%)' }}>
        <div className="dialog-head">
          <h2 id="move-title">{outlook ? 'Move and update the guests?' : 'Send an update to the guests?'}</h2>
        </div>
        <div className="dialog-body">
          <div>
            <strong>{event.title}</strong> moves to {time}.
          </div>
          <div className="hint">
            {outlook
              ? `Outlook emails the new time to the ${n === 1 ? 'guest' : `${n} guests`} itself; it can't move a meeting without telling them.`
              : `${n === 1 ? 'Your guest gets' : `Your ${n} guests get`} an email with the new time, and it changes in their calendars.`}
          </div>
        </div>
        <div className="dialog-foot">
          <span className="grow" />
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
          {!outlook && (
            <button className="btn" onClick={onQuiet}>
              Don't send
            </button>
          )}
          <button className="btn primary" autoFocus onClick={onSend}>
            {outlook ? 'Move and send update' : 'Send update'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---- the calendar editor ------------------------------------------------------------------------

function CalendarEditor({
  calendar,
  source,
  accounts,
  onClose,
  onSaved,
}: {
  calendar: CalendarView | null;
  source: CalendarSourceView | null;
  accounts: AccountView[];
  onClose: () => void;
  onSaved: (l: CalendarView[]) => void;
}) {
  if (calendar && calendar.source !== 'local') return <ProviderCalendarEditor calendar={calendar} source={source} accounts={accounts} onClose={onClose} onSaved={onSaved} />;
  return <OwnCalendarEditor calendar={calendar} accounts={accounts} onClose={onClose} onSaved={onSaved} />;
}

const PROVIDER_NAMES = { google: 'Google Calendar', microsoft: 'Outlook', caldav: 'CalDAV' } as const;

/** A Google / Outlook / CalDAV calendar: its color here, and disconnecting a CalDAV account. */
function ProviderCalendarEditor({ calendar, source, accounts, onClose, onSaved }: { calendar: CalendarView; source: CalendarSourceView | null; accounts: AccountView[]; onClose: () => void; onSaved: (l: CalendarView[]) => void }) {
  const [color, setColor] = useState(calendar.color);
  const [follows, setFollows] = useState(!!calendar.mailboxColor);
  const [nickname, setNickname] = useState(calendar.nickname ?? '');
  const [error, setError] = useState<string | null>(null);
  const kind = calendar.source as keyof typeof PROVIDER_NAMES;
  const official = calendar.officialName ?? calendar.name;
  const mailbox = accounts.find((a) => a.id === calendar.accountId) ?? null;
  const save = async () => {
    try {
      onSaved(await fetchJson<CalendarView[]>('PUT', `/api/calendars/${encodeURIComponent(calendar.id)}`, { name: official, color, accountId: null, nickname: nickname.trim(), mailboxColor: follows }));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const disconnect = async () => {
    if (!source || !window.confirm(`Disconnect “${source.name}”? Its calendars disappear from DreyMail; nothing is deleted on the server.`)) return;
    try {
      onSaved((await fetchJson<{ calendars: CalendarView[] }>('DELETE', `/api/calendar-sources/${encodeURIComponent(source.id)}`)).calendars);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="overlay" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" style={{ width: 'min(460px, 100%)' }}>
        <div className="dialog-head">
          <h2 title={calendar.officialName}>{calendar.name}</h2>
          <button className="icon-btn" onClick={onClose} title="Close">
            <X size={17} />
          </button>
        </div>
        <div className="dialog-body">
          <div className="muted">
            From {PROVIDER_NAMES[kind]}
            {source ? ` · ${source.name}` : ''}
            {calendar.access === 'view' ? ' · read-only' : ''}. Events are read from there and changes go straight back.
          </div>
          {source?.kind === 'caldav' && source.url && (
            <div className="hint">
              {source.username} at {source.url}
            </div>
          )}
          <div>
            <label className="label" htmlFor="cal-nick">
              Name in DreyMail
            </label>
            <input id="cal-nick" className="input" value={nickname} placeholder={official} maxLength={80} onChange={(e) => setNickname(e.target.value)} />
            <div className="hint">
              Only in DreyMail; at {PROVIDER_NAMES[kind]} it stays “{official}” (shown when you point at the name). Leave empty to use that.
            </div>
          </div>
          <ColorChoice label="Color in DreyMail" color={color} setColor={setColor} mailbox={mailbox} follows={follows} setFollows={setFollows} />
          {error && <div className="error-text">{error}</div>}
        </div>
        <div className="dialog-foot">
          {source?.kind === 'caldav' && (
            <button className="btn" onClick={() => void disconnect()}>
              <Trash2 size={14} /> Disconnect
            </button>
          )}
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => void save()}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

/** Connect a CalDAV account: Nextcloud, iCloud, Fastmail, Radicale, Baïkal… */
function CalDavDialog({ accounts, onClose, onSaved }: { accounts: AccountView[]; onClose: () => void; onSaved: (l: CalendarView[]) => void }) {
  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved((await fetchJson<{ calendars: CalendarView[] }>('POST', '/api/calendar-sources', { url, username, password, name, accountId })).calendars);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="overlay" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" style={{ width: 'min(500px, 100%)' }}>
        <div className="dialog-head">
          <h2>Connect a CalDAV calendar</h2>
          <button className="icon-btn" onClick={onClose} title="Close">
            <X size={17} />
          </button>
        </div>
        <div className="dialog-body">
          <div>
            <label className="label" htmlFor="dav-url">
              Server address
            </label>
            <input id="dav-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://cloud.example.com/remote.php/dav" autoFocus />
            <div className="hint">
              Nextcloud: https://your-cloud/remote.php/dav · iCloud: https://caldav.icloud.com · Fastmail: https://caldav.fastmail.com · Radicale or Baïkal: the server&apos;s address. Use https unless the server is on
              your own network.
            </div>
          </div>
          <div className="cal-when">
            <div>
              <label className="label" htmlFor="dav-user">
                Username
              </label>
              <input id="dav-user" className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
            </div>
            <div>
              <label className="label" htmlFor="dav-pass">
                Password
              </label>
              <input id="dav-pass" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" onKeyDown={(e) => e.key === 'Enter' && void save()} />
            </div>
          </div>
          <div className="hint">iCloud and Fastmail need an app-specific password. It is stored encrypted, like mailbox passwords.</div>
          <div className="cal-when">
            <div>
              <label className="label" htmlFor="dav-name">
                Name (optional)
              </label>
              <input id="dav-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="The server's name" maxLength={80} />
            </div>
            {accounts.length > 0 && (
              <div>
                <label className="label" htmlFor="dav-acct">
                  Show under
                </label>
                <select id="dav-acct" className="select" value={accountId ?? ''} onChange={(e) => setAccountId(e.target.value || null)}>
                  <option value="">Its own name</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          {error && <div className="error-text">{error}</div>}
        </div>
        <div className="dialog-foot">
          <span className="grow muted">{busy ? 'Looking for calendars…' : ''}</span>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !url.trim() || !username.trim() || !password} onClick={() => void save()}>
            Connect
          </button>
        </div>
      </div>
    </div>
  );
}

function OwnCalendarEditor({ calendar, accounts, onClose, onSaved }: { calendar: CalendarView | null; accounts: AccountView[]; onClose: () => void; onSaved: (l: CalendarView[]) => void }) {
  const owner = !calendar || calendar.access === 'owner';
  const [name, setName] = useState(calendar?.name ?? '');
  const [color, setColor] = useState(calendar?.color ?? ACCOUNT_COLORS[1]!);
  const [follows, setFollows] = useState(!!calendar?.mailboxColor);
  const [accountId, setAccountId] = useState<string | null>(calendar?.accountId ?? null);
  const [shares, setShares] = useState(calendar?.shares ?? []);
  const [error, setError] = useState<string | null>(null);
  const people = useQuery({ queryKey: ['calendar-people'], queryFn: calendarsApi.people, enabled: owner && !!calendar });
  const others = (people.data ?? []).filter((p) => !shares.some((s) => s.userId === p.id));

  const save = async () => {
    try {
      const body = { name, color, accountId, mailboxColor: !!accountId && follows };
      let l = calendar
        ? await fetchJson<CalendarView[]>('PUT', `/api/calendars/${encodeURIComponent(calendar.id)}`, body)
        : await fetchJson<CalendarView[]>('POST', '/api/calendars', body);
      if (calendar && JSON.stringify(shares) !== JSON.stringify(calendar.shares))
        l = await fetchJson<CalendarView[]>('PUT', `/api/calendars/${encodeURIComponent(calendar.id)}/shares`, { shares: shares.map((s) => ({ userId: s.userId, canEdit: s.canEdit })) });
      onSaved(l);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const remove = async () => {
    if (!calendar) return;
    const question = owner ? `Delete “${calendar.name}” and all its events? People it is shared with lose it too.` : `Remove “${calendar.name}” from your calendars? ${calendar.ownerName} can share it again.`;
    if (!window.confirm(question)) return;
    try {
      onSaved(await fetchJson<CalendarView[]>('DELETE', `/api/calendars/${encodeURIComponent(calendar.id)}`));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="overlay" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" style={{ width: 'min(480px, 100%)' }}>
        <div className="dialog-head">
          <h2>{!calendar ? 'New calendar' : owner ? 'Calendar' : calendar.name}</h2>
          <button className="icon-btn" onClick={onClose} title="Close">
            <X size={17} />
          </button>
        </div>
        <div className="dialog-body">
          {owner ? (
            <>
              <div>
                <label className="label" htmlFor="cal-name">
                  Name
                </label>
                <input id="cal-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
              </div>
              <ColorChoice label="Color" color={color} setColor={setColor} mailbox={accounts.find((a) => a.id === accountId) ?? null} follows={follows} setFollows={setFollows} />
              {accounts.length > 0 && (
                <div>
                  <label className="label" htmlFor="cal-acct">
                    Show under
                  </label>
                  <select id="cal-acct" className="select" value={accountId ?? ''} onChange={(e) => setAccountId(e.target.value || null)}>
                    <option value="">My calendars</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <div className="hint">Only groups it in the calendar list.</div>
                </div>
              )}
              {calendar && (
                <div>
                  <label className="label">Shared with</label>
                  {shares.length === 0 && <div className="muted">Only you.</div>}
                  <div className="check-list">
                    {shares.map((s) => (
                      <div key={s.userId} className="cal-share">
                        <span className="cal-name">{s.name}</span>
                        <label className="check">
                          <input type="checkbox" checked={s.canEdit} onChange={(e) => setShares((l) => l.map((x) => (x.userId === s.userId ? { ...x, canEdit: e.target.checked } : x)))} /> Can edit
                        </label>
                        <button className="icon-btn" title={`Stop sharing with ${s.name}`} onClick={() => setShares((l) => l.filter((x) => x.userId !== s.userId))}>
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                  {others.length > 0 && (
                    <select
                      className="select"
                      value=""
                      style={{ marginTop: 8 }}
                      onChange={(e) => {
                        const p = others.find((o) => o.id === e.target.value);
                        if (p) setShares((l) => [...l, { userId: p.id, name: p.name, canEdit: false }]);
                      }}
                    >
                      <option value="">Share with…</option>
                      {others.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="hint">Shared calendars appear for others under “Shared with me”. View only, unless you tick “Can edit”.</div>
                </div>
              )}
            </>
          ) : (
            <div>
              Shared with you by {calendar!.ownerName}, {calendar!.access === 'edit' ? 'and you can add and change its events' : 'to view'}.
            </div>
          )}
          {error && <div className="error-text">{error}</div>}
        </div>
        <div className="dialog-foot">
          {calendar && (
            <button className="btn" onClick={() => void remove()}>
              <Trash2 size={14} /> {owner ? 'Delete' : 'Remove'}
            </button>
          )}
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            {owner ? 'Cancel' : 'Close'}
          </button>
          {owner && (
            <button className="btn primary" disabled={!name.trim()} onClick={() => void save()}>
              Save
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A calendar's color (DreyMail 12.4): its mailbox's (and following it when that changes), or any
 * other. Without a mailbox, just the color.
 */
function ColorChoice({ label, color, setColor, mailbox, follows, setFollows }: { label: string; color: string; setColor: (c: string) => void; mailbox: AccountView | null; follows: boolean; setFollows: (on: boolean) => void }) {
  const on = !!mailbox && follows;
  const pick = (c: string) => {
    setFollows(false);
    setColor(c);
  };
  return (
    <div>
      <label className="label">{label}</label>
      <div className="cal-colors">
        {mailbox && (
          <button className={`chip cal-mailbox-color ${on ? 'on' : ''}`} onClick={() => setFollows(true)} title={`Always ${mailbox.name}'s color, also when it changes`}>
            <span className="cal-dot" style={{ background: mailbox.color }} /> {mailbox.name}&apos;s color
          </button>
        )}
        {ACCOUNT_COLORS.map((c) => (
          <button key={c} className={`cal-swatch ${!on && c === color ? 'on' : ''}`} style={{ background: c }} onClick={() => pick(c)} title={c} aria-label={`Color ${c}`} />
        ))}
        <input type="color" value={on && mailbox ? mailbox.color : color} onChange={(e) => pick(e.target.value)} title="Any color" aria-label="Any color" />
      </div>
    </div>
  );
}

