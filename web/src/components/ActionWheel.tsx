// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The action wheel (26.12.21): a floating dot beside an open message. Hold it and the chosen actions
// fan out around it; slide onto one and let go to do it. A tap opens it instead, to tap an action.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { spotAt, wheelSpots, type WheelAction } from '../actionWheel';

export interface WheelItem {
  action: WheelAction;
  label: string;
  icon: ReactNode;
  run: () => void;
  /** Shown as on (a flagged message's Flag). */
  active?: boolean;
}

interface Props {
  items: WheelItem[];
  side: 'right' | 'left';
}

/** How far the finger may move, and for how long, for a press to count as a tap. */
const TAP_MOVE = 10;
const TAP_MS = 350;

export function ActionWheel({ items, side }: Props) {
  // closed; held (finger down, slide to choose); open (tapped: tap an action).
  const [mode, setMode] = useState<'closed' | 'held' | 'open'>('closed');
  const [hot, setHot] = useState(-1);
  const dot = useRef<HTMLButtonElement>(null);
  const press = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);
  const spots = wheelSpots(items.length, side);
  const hotRef = useRef(-1);

  const center = () => {
    const r = dot.current!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const choose = (i: number) => {
    if (i !== hotRef.current && i >= 0) navigator.vibrate?.(8);
    hotRef.current = i;
    setHot(i);
  };
  const close = () => {
    setMode('closed');
    choose(-1);
    press.current = null;
  };
  const run = (i: number) => {
    const item = items[i];
    close();
    item?.run();
  };

  // Escape, or the message changing underneath, closes it.
  useEffect(() => {
    if (mode === 'closed') return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items.length) return null;

  // Inside the reader pane, not on the page body: on phones the pane stays laid out (hidden) while
  // the list shows, and the wheel hides with it.
  return (
    <>
      {mode !== 'closed' && <div className="wheel-backdrop" onPointerDown={close} />}
      <div className={`wheel ${side} ${mode}`} role="toolbar" aria-label="Action wheel" style={{ ['--wr' as string]: `${items.length > 4 ? 168 : 100}px` } as React.CSSProperties}>
        {items.map((it, i) => (
          <button
            key={it.action}
            className={`wheel-item ${hot === i ? 'hot' : ''} ${it.active ? 'active' : ''}`}
            style={{ ['--wx' as string]: `${spots[i]!.x}px`, ['--wy' as string]: `${spots[i]!.y}px`, ['--wi' as string]: i } as React.CSSProperties}
            tabIndex={mode === 'open' ? 0 : -1}
            aria-label={it.label}
            title={it.label}
            onClick={() => run(i)}
          >
            {it.icon}
          </button>
        ))}
        {mode !== 'closed' && hot >= 0 && <div className="wheel-label">{items[hot]!.label}</div>}
        <button
          ref={dot}
          className="wheel-dot"
          aria-label="Actions"
          aria-expanded={mode !== 'closed'}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            dot.current?.setPointerCapture(e.pointerId);
            press.current = { x: e.clientX, y: e.clientY, at: Date.now(), moved: false };
            if (mode === 'open') return;
            setMode('held');
            choose(-1);
            navigator.vibrate?.(12);
          }}
          onPointerMove={(e) => {
            const p = press.current;
            if (!p) return;
            if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_MOVE) p.moved = true;
            if (mode === 'open' && !p.moved) return;
            if (mode === 'open') setMode('held');
            const c = center();
            choose(spotAt(spots, e.clientX - c.x, e.clientY - c.y));
          }}
          onPointerUp={() => {
            const p = press.current;
            press.current = null;
            if (!p) return;
            if (hotRef.current >= 0) return run(hotRef.current);
            const tap = !p.moved && Date.now() - p.at < TAP_MS;
            // A tap opens it to tap an action (a second tap on the dot closes it); anything else closes.
            if (tap && mode !== 'open') setMode('open');
            else close();
          }}
          onPointerCancel={close}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setMode(mode === 'open' ? 'closed' : 'open');
            }
          }}
        >
          <span className="wheel-dot-core" />
        </button>
      </div>
    </>
  );
}
