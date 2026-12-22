// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The reader's "Save as" menu (26.12.45): the message as a PDF, a Word document or a picture.

import { Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MessageDetail } from '../../../shared/types';
import { EXPORT_FORMATS, type ExportFormat } from '../exportFormats';

export function SaveAsMenu({ detail, iconSize = 17 }: { detail: MessageDetail | undefined; iconSize?: number }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useEffect(() => setNote(null), [detail]);

  const save = async (format: ExportFormat) => {
    if (!detail || busy) return;
    setBusy(format);
    setNote(null);
    try {
      const { exportMessage } = await import('../exportMessage');
      const name = await exportMessage(detail, format);
      setNote({ text: `Saved ${name}` });
      window.setTimeout(() => setOpen(false), 1500);
    } catch (err) {
      setNote({ text: (err as Error).message || "Couldn't save it", error: true });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="menu-wrap" ref={ref}>
      <button className="icon-btn" title="Save as a PDF, Word document or picture" disabled={!detail} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Download size={iconSize} />
        <span className="tb-label">Save</span>
      </button>
      {open && (
        <div className="menu save-as-menu" role="menu">
          <div className="menu-label">Save this message as</div>
          {EXPORT_FORMATS.map((f) => (
            <button key={f.format} role="menuitem" disabled={busy !== null} onClick={() => void save(f.format)}>
              {busy === f.format ? `Making the ${f.format === 'docx' ? 'document' : f.format === 'pdf' ? 'PDF' : 'picture'}…` : f.label}
            </button>
          ))}
          {note && (
            <div className={`menu-note ${note.error ? 'error-text' : 'muted'}`} role="status">
              {note.text}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
