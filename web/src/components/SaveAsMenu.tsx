// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Saving a message as a PDF, a Word document or a picture (26.12.45): the reader toolbar's "Save"
// menu, and the buttons beside a message's Dark/Paper and HTML/Text switches (26.12.46): a row of
// formats where there's room, a single Save as button that opens the list on Android and in narrow
// windows (26.12.47).

import { ChevronDown, Download } from 'lucide-react';
import { inAndroidApp } from '../download';
import { useEffect, useRef, useState, type ReactNode } from 'react';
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

type SaveAs = ReturnType<typeof useSaveAs>;

/** A button that opens the list of formats; picking one saves the message in it. */
function SaveAsDropdown({ saver, className, trigger, disabled }: { saver: SaveAs; className?: string; trigger: ReactNode; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const { busy, note, save } = saver;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div className={`menu-wrap${className ? ` ${className}` : ''}`} ref={ref}>
      <button className={className ? 'save-as-toggle' : 'icon-btn'} title="Save as a PDF, Word document or picture" disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {trigger}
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

export function SaveAsMenu({ detail, iconSize = 17 }: { detail: MessageDetail | undefined; iconSize?: number }) {
  const saver = useSaveAs(detail);
  return (
    <SaveAsDropdown
      saver={saver}
      disabled={!detail}
      trigger={
        <>
          <Download size={iconSize} />
          <span className="tb-label">Save</span>
        </>
      }
    />
  );
}

/** Short names for the buttons beside a message. */
const SHORT: Record<ExportFormat, string> = { pdf: 'PDF', docx: 'Word', png: 'PNG', jpg: 'JPG', jxl: 'JXL' };

/**
 * "Save as" beside a message's view switches: a button per format (26.12.46), or, in the Android
 * app and in narrow windows, one Save as button that opens the list (26.12.47).
 */
export function SaveAsButtons({ detail, compact = inAndroidApp() }: { detail: MessageDetail; compact?: boolean }) {
  const saver = useSaveAs(detail);
  const { busy, note, save, clear } = saver;
  useEffect(() => {
    if (!note || note.error) return;
    const t = window.setTimeout(clear, 4000);
    return () => window.clearTimeout(t);
  }, [note]); // eslint-disable-line react-hooks/exhaustive-deps
  const dropdown = (
    <SaveAsDropdown
      saver={saver}
      className="save-as-compact"
      trigger={
        <>
          <Download size={13} /> {busy ? 'Saving…' : 'Save as'} <ChevronDown size={13} />
        </>
      }
    />
  );
  if (compact) return <div className="save-as-row compact">{dropdown}</div>;
  return (
    <div className="save-as-row">
      {note && (
        <span className={`save-as-note ${note.error ? 'error-text' : 'muted'}`} role="status" title={note.text}>
          {note.text}
        </span>
      )}
      {dropdown}
      <div className="segmented save-as-wide" role="group" aria-label="Save this message as">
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
