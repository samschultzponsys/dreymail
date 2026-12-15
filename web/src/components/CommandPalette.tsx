// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The command palette (26.12.24): Ctrl+K (⌘K on a Mac) and type: any folder of any mailbox, the
// pages, Compose, Settings, the assistant and asking your mail. ↑ ↓ to choose, Enter to go.

import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

export interface Command {
  id: string;
  label: string;
  /** Shown after the label, smaller (the mailbox of a folder, a group). */
  hint?: string;
  run: () => void;
}

/** Commands whose label and hint hold every typed word (any order, case ignored); those starting with the first word first. */
export function matchCommands(list: Command[], text: string, limit = 50): Command[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list.slice(0, limit);
  const hits = list.filter((c) => {
    const hay = `${c.label} ${c.hint ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const first = words[0]!;
  return hits
    .map((c, i) => ({ c, i, rank: c.label.toLowerCase().startsWith(first) ? 0 : c.label.toLowerCase().includes(first) ? 1 : 2 }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.c);
}

export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [text, setText] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useMemo(() => matchCommands(commands, text), [commands, text]);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => setSel(0), [text]);
  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };
  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Go to or do" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={16} />
          <input
            ref={input}
            value={text}
            placeholder="Go to a folder or page, or do something…"
            aria-label="Command"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((n) => Math.min(n + 1, list.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((n) => Math.max(n - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(list[sel]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          />
        </div>
        <ul className="palette-list" role="listbox">
          {list.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === sel} className={i === sel ? 'on' : ''} onMouseEnter={() => setSel(i)} onClick={() => run(c)}>
              <span>{c.label}</span>
              {c.hint && <span className="muted palette-hint">{c.hint}</span>}
            </li>
          ))}
          {!list.length && <li className="muted">Nothing matches.</li>}
        </ul>
      </div>
    </div>
  );
}
