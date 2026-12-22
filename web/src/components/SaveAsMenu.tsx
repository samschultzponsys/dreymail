// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Saving a message as a PDF, a Word document or a picture (26.12.45): the reader toolbar's "Save"
// menu, and the buttons beside a message's Dark/Paper and HTML/Text switches (26.12.46).

import { Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MessageDetail } from '../../../shared/types';
import { EXPORT_FORMATS, type ExportFormat } from '../exportFormats';

/** Saves a message in a format, with what is being made and how it went. */
export function useSaveAs(detail: MessageDetail | undefined) {
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  useEffect(() => setNote(null), [detail]);
  const save = async (format: ExportFormat): Promise<boolean> => {
    if (!detail || busy) return false;
    setBusy(format);
    setNote(null);
    try {
      const { exportMessage } = await import('../exportMessage');
      const name = await exportMessage(detail, format);
      setNote({ text: `Saved ${name}` });
      return true;
    } catch (err) {
      setNote({ text: (err as Error).message || "Couldn't save it", error: true });
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, note, save, clear: () => setNote(null) };
}

const making = (f: ExportFormat) => (f === 'docx' ? 'document' : f === 'pdf' ? 'PDF' : 'picture');

export function SaveAsMenu({ detail, iconSize = 17 }: { detail: MessageDetail | undefined; iconSize?: number }) {
  const [open, setOpen] = useState(false);
  const { busy, note, save } = useSaveAs(detail);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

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
            <button
              key={f.format}
              role="menuitem"
              disabled={busy !== null}
              onClick={() => void save(f.format).then((ok) => ok && window.setTimeout(() => setOpen(false), 1500))}
            >
              {busy === f.format ? `Making the ${making(f.format)}…` : f.label}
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

/** Short names for the buttons beside a message. */
const SHORT: Record<ExportFormat, string> = { pdf: 'PDF', docx: 'Word', png: 'PNG', jpg: 'JPG', jxl: 'JXL' };

/** "Save as" buttons, one per format, beside a message's view switches (26.12.46). */
export function SaveAsButtons({ detail }: { detail: MessageDetail }) {
  const { busy, note, save, clear } = useSaveAs(detail);
  useEffect(() => {
    if (!note || note.error) return;
    const t = window.setTimeout(clear, 4000);
    return () => window.clearTimeout(t);
  }, [note]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="save-as-row">
      {note && (
        <span className={`save-as-note ${note.error ? 'error-text' : 'muted'}`} role="status" title={note.text}>
          {note.text}
        </span>
      )}
      <div className="segmented" role="group" aria-label="Save this message as">
        <span className="segmented-label">
          <Download size={12} /> Save as
        </span>
        {EXPORT_FORMATS.map((f) => (
          <button key={f.format} title={`Save as ${f.label}`} disabled={busy !== null} className={busy === f.format ? 'on' : ''} onClick={() => void save(f.format)}>
            {busy === f.format ? '…' : SHORT[f.format]}
          </button>
        ))}
      </div>
    </div>
  );
}
