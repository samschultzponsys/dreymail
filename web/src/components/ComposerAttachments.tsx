// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { File as FileIcon, Loader2, Paperclip, X } from 'lucide-react';
import { forwardRef, useEffect, useState } from 'react';
import type { AttachmentView, MessageRef } from '../../../shared/types';
import { api } from '../api';
import type { AttachmentSizeCheck } from '../attachmentSize';
import { formatSize } from '../util';

interface Props {
  files: File[];
  fwd: AttachmentView[];
  /** The message the carried-over attachments come from (forwarded mail, or the saved draft). */
  fwdSource: MessageRef | null;
  sizeCheck: AttachmentSizeCheck;
  /** Upload progress while sending or saving (0-100), else null. */
  uploadPct: number | null;
  onRemoveFile: (f: File) => void;
  onRemoveFwd: (a: AttachmentView) => void;
}

const isPicture = (type: string) => /^image\/(png|jpe?g|gif|webp|avif|bmp)$/i.test(type);

/** Object URLs for the picked pictures, made once per file and released when it goes. */
function usePreviewUrls(files: File[]): Map<File, string> {
  const [urls, setUrls] = useState(() => new Map<File, string>());
  useEffect(() => {
    setUrls((old) => {
      const next = new Map<File, string>();
      for (const f of files) if (isPicture(f.type)) next.set(f, old.get(f) ?? URL.createObjectURL(f));
      for (const [f, u] of old) if (!next.has(f)) URL.revokeObjectURL(u);
      return next;
    });
  }, [files]);
  useEffect(() => () => setUrls((old) => (old.forEach((u) => URL.revokeObjectURL(u)), old)), []);
  return urls;
}

/** A picture, shown as a thumbnail: a spinner until it has loaded, a plain chip if it can't be shown. */
function Thumb({ src, name, size, onRemove }: { src: string; name: string; size: number; onRemove: () => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  if (state === 'failed') return <Chip name={name} size={size} onRemove={onRemove} />;
  return (
    <span className={`att-thumb ${state}`} title={`${name} · ${formatSize(size)}`}>
      <img src={src} alt={name} onLoad={() => setState('ready')} onError={() => setState('failed')} />
      {state === 'loading' && (
        <span className="att-thumb-wait">
          <Loader2 size={18} className="spin" />
        </span>
      )}
      <span className="att-thumb-cap">
        <span className="fname">{name}</span>
        <span className="fsize">{formatSize(size)}</span>
      </span>
      <button type="button" className="att-thumb-remove" title="Remove" aria-label={`Remove ${name}`} onClick={onRemove}>
        <X size={14} />
      </button>
    </span>
  );
}

function Chip({ name, size, onRemove, icon }: { name: string; size: number; onRemove: () => void; icon?: 'clip' }) {
  return (
    <span className="attachment">
      {icon === 'clip' ? <Paperclip size={13} /> : <FileIcon size={13} />}
      <span className="fname">{name}</span>
      <span className="fsize">{formatSize(size)}</span>
      <button type="button" className="remove" title="Remove" aria-label={`Remove ${name}`} onClick={onRemove}>
        <X size={13} />
      </button>
    </span>
  );
}

/**
 * The composer's attachments, under the message so they scroll with it and stay in view while
 * typing: pictures as thumbnails, other files as chips, then the total size (or upload progress).
 */
export const ComposerAttachments = forwardRef<HTMLDivElement, Props>(function ComposerAttachments(
  { files, fwd, fwdSource, sizeCheck, uploadPct, onRemoveFile, onRemoveFwd },
  ref,
) {
  const urls = usePreviewUrls(files);
  if (files.length === 0 && fwd.length === 0) return null;
  const count = files.length + fwd.length;
  return (
    <div className="composer-attachments" ref={ref} contentEditable={false}>
      <div className="att-head">
        <Paperclip size={13} /> {count === 1 ? '1 attachment' : `${count} attachments`}
      </div>
      <div className="att-list">
        {fwd.map((a) =>
          fwdSource && isPicture(a.mimeType) ? (
            <Thumb key={`f${a.index}`} src={api.attachmentUrl(fwdSource, a.index)} name={a.filename} size={a.size} onRemove={() => onRemoveFwd(a)} />
          ) : (
            <Chip key={`f${a.index}`} name={a.filename} size={a.size} icon="clip" onRemove={() => onRemoveFwd(a)} />
          ),
        )}
        {files.map((f, i) => {
          const src = urls.get(f);
          return src ? (
            <Thumb key={`u${i}-${f.name}`} src={src} name={f.name} size={f.size} onRemove={() => onRemoveFile(f)} />
          ) : isPicture(f.type) ? (
            <span key={`u${i}-${f.name}`} className="att-thumb loading">
              <span className="att-thumb-wait">
                <Loader2 size={18} className="spin" />
              </span>
            </span>
          ) : (
            <Chip key={`u${i}-${f.name}`} name={f.name} size={f.size} onRemove={() => onRemoveFile(f)} />
          );
        })}
      </div>
      {uploadPct !== null && files.length > 0 ? (
        <div className="attach-total uploading">
          <span className="att-bar">
            <span style={{ width: `${uploadPct}%` }} />
          </span>
          Uploading… {uploadPct}%
        </div>
      ) : (
        <div className={`attach-total ${sizeCheck.level}`}>{sizeCheck.text}</div>
      )}
    </div>
  );
});
