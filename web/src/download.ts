// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-17: pictures fetched for the image viewer.
// Modified by samschultzponsys, 2026-12-03: the Android app saves into Downloads (not a lost blob: link); a saved file opens with a tap.
// Modified by samschultzponsys, 2026-12-22: tells whether the page runs in the Android app.

import { ApiError } from './api';

/** How far along an attachment download is: shown on its chip while it runs. */
export type DownloadState =
  | { status: 'idle' }
  /** Waiting for the server, which fetches the message from the mail server first. */
  | { status: 'preparing' }
  | { status: 'receiving'; received: number; total: number | null }
  /** Saved; `open` opens it (the Android app's saved file, or a browser tab for safe types) (26.12.9). */
  | { status: 'done'; open?: () => boolean }
  | { status: 'error'; message: string };

/** 0–100, or null while there is nothing to measure yet. */
export function downloadPercent(s: DownloadState): number | null {
  if (s.status !== 'receiving' || !s.total) return null;
  return Math.min(100, Math.round((s.received / s.total) * 100));
}

/** Short text for the chip, e.g. "Preparing…", "42%", "Saved". */
export function downloadLabel(s: DownloadState): string | null {
  switch (s.status) {
    case 'preparing':
      return 'Preparing…';
    case 'receiving': {
      const pct = downloadPercent(s);
      return pct === null ? 'Downloading…' : `${pct}%`;
    }
    case 'done':
      return s.open ? 'Open' : 'Saved';
    case 'error':
      return 'Failed';
    default:
      return null;
  }
}

/** Hands the finished file to the browser's downloads (default: a click on a blob link). */
export type SaveFile = (blob: Blob, filename: string) => void;

export const saveWithLink: SaveFile = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before the URL goes away.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

/** What the Android app offers for downloads (26.12.9), on window.DreyMailAndroid. */
export interface AndroidDownloads {
  download(url: string, filename: string, mimeType: string): number;
  downloadStatus(id: number): string;
  openDownload(id: number): boolean;
}
export function androidDownloads(): AndroidDownloads | null {
  if (typeof window === 'undefined') return null;
  const b = (window as { DreyMailAndroid?: Partial<AndroidDownloads> }).DreyMailAndroid;
  return b && typeof b.download === 'function' && typeof b.downloadStatus === 'function' && typeof b.openDownload === 'function' ? (b as AndroidDownloads) : null;
}
const isAndroidApp = () => typeof navigator !== 'undefined' && navigator.userAgent.includes('DreyMailAndroid');
/** Running in the Android app (26.12.46). */
export const inAndroidApp = isAndroidApp;

/** Lets the Android app download the file into Downloads, following its progress. */
async function downloadOnAndroid(android: AndroidDownloads, url: string, filename: string, mimeType: string, onState: (s: DownloadState) => void, signal?: AbortSignal): Promise<void> {
  onState({ status: 'preparing' });
  const absolute = typeof location === 'undefined' ? url : new URL(url, location.href).href;
  const id = Number(android.download(absolute, filename, mimeType));
  if (!(id >= 0)) return onState({ status: 'error', message: "The phone couldn't start the download" });
  for (let i = 0; i < 7200; i++) {
    if (signal?.aborted) return onState({ status: 'idle' });
    await new Promise((r) => setTimeout(r, 400));
    let st: { status?: string; received?: number; total?: number };
    try {
      st = JSON.parse(android.downloadStatus(id)) as typeof st;
    } catch {
      st = {};
    }
    if (st.status === 'done') return onState({ status: 'done', open: () => android.openDownload(id) });
    if (st.status === 'failed' || st.status === 'gone') return onState({ status: 'error', message: st.status === 'gone' ? 'The download was cancelled' : 'The download failed' });
    if (st.received) onState({ status: 'receiving', received: st.received, total: st.total && st.total > 0 ? st.total : null });
  }
  onState({ status: 'error', message: 'The download is taking too long' });
}

/** Types a browser tab shows safely from a blob: link (no HTML or SVG, which could run scripts). */
const OPENS_IN_TAB = /^(application\/pdf|text\/plain|image\/(png|jpe?g|gif|webp|avif|bmp)|audio\/[\w.+-]+|video\/[\w.+-]+)$/i;
/** Saves like saveWithLink and, for a type a tab shows safely, returns how to open it again. */
function saveWithLinkAndOpen(mimeType: string): SaveFile {
  return ((blob: Blob, filename: string) => {
    saveWithLink(blob, filename);
    const type = mimeType.toLowerCase().split(';')[0]!.trim();
    if (!OPENS_IN_TAB.test(type)) return undefined;
    const url = URL.createObjectURL(new Blob([blob], { type }));
    setTimeout(() => URL.revokeObjectURL(url), 30 * 60_000);
    return () => {
      const w = window.open(url, '_blank');
      if (w) w.opener = null;
      return !!w;
    };
  }) as unknown as SaveFile;
}

/**
 * Fetch an attachment and save it, reporting progress on the way, so a click gives immediate
 * feedback instead of the file silently appearing in the downloads folder much later.
 */
export async function downloadFile(
  url: string,
  filename: string,
  onState: (s: DownloadState) => void,
  opts: { fetch?: typeof fetch; save?: SaveFile; signal?: AbortSignal; mimeType?: string; android?: AndroidDownloads | null } = {},
): Promise<void> {
  // The Android app (26.12.9): a blob: link can't be saved there (Android's download manager
  // only fetches web addresses), so the app downloads the file itself, into Downloads.
  if (!opts.save) {
    const android = opts.android === undefined ? androidDownloads() : opts.android;
    if (android) return downloadOnAndroid(android, url, filename, opts.mimeType ?? 'application/octet-stream', onState, opts.signal);
    if (opts.android === undefined && isAndroidApp()) {
      // An app from before 26.12.9: a plain link to the file, which its download handler saves.
      const a = document.createElement('a');
      a.href = url;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      onState({ status: 'done' });
      return;
    }
  }
  const doFetch = opts.fetch ?? fetch;
  const save = opts.save ?? (opts.mimeType ? saveWithLinkAndOpen(opts.mimeType) : saveWithLink);
  let opener: (() => boolean) | undefined;
  onState({ status: 'preparing' });
  try {
    const res = await doFetch(url, { credentials: 'same-origin', signal: opts.signal });
    if (!res.ok) {
      let msg = res.statusText || `HTTP ${res.status}`;
      try {
        msg = ((await res.json()) as { error?: string }).error ?? msg;
      } catch {
        /* not JSON */
      }
      throw new ApiError(msg, res.status);
    }
    const header = Number(res.headers.get('content-length'));
    const total = Number.isFinite(header) && header > 0 ? header : null;
    let received = 0;
    onState({ status: 'receiving', received, total });
    const chunks: BlobPart[] = [];
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        onState({ status: 'receiving', received, total });
      }
    } else {
      chunks.push(await res.arrayBuffer());
    }
    const saved = save(new Blob(chunks, { type: res.headers.get('content-type') ?? 'application/octet-stream' }), filename) as unknown;
    if (typeof saved === 'function') opener = saved as () => boolean;
    onState(opener ? { status: 'done', open: opener } : { status: 'done' });
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      onState({ status: 'idle' });
      return;
    }
    onState({ status: 'error', message: (err as Error).message || 'Download failed' });
  }
}

/**
 * Picture types shown in DreyMail's image viewer (DreyMail). SVG is left out on purpose: it can
 * carry scripts, so it is only ever downloaded.
 */
const VIEWABLE = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp']);

export function isViewableImage(mimeType: string): boolean {
  return VIEWABLE.has(mimeType.toLowerCase().split(';')[0]!.trim());
}

/** Fetch an attachment as a Blob of its own type (the server always sends octet-stream), with progress. */
export function fetchAttachmentBlob(url: string, mimeType: string, onState: (s: DownloadState) => void, opts: { fetch?: typeof fetch; signal?: AbortSignal } = {}): Promise<Blob | null> {
  return new Promise((resolve) => {
    let blob: Blob | null = null;
    void downloadFile(
      url,
      '',
      (s) => {
        onState(s);
        if (s.status === 'done') resolve(blob);
        if (s.status === 'error' || (s.status === 'idle' && opts.signal?.aborted)) resolve(null);
      },
      { ...opts, save: (b) => (blob = new Blob([b], { type: mimeType })) },
    );
  });
}
