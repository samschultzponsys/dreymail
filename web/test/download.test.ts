// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-17: pictures for the image viewer.
// Modified by samschultzponsys, 2026-12-03: the Android app's downloads; opening a saved file.

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AttachmentView } from '../../shared/types';
import { AttachmentChip } from '../src/components/Reader';
import { downloadFile, downloadLabel, fetchAttachmentBlob, isViewableImage, type AndroidDownloads, type DownloadState } from '../src/download';

/** A response whose body arrives in the given chunks. */
function streamed(chunks: string[], headers: Record<string, string> = {}): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers });
}

async function run(res: Response | Error) {
  const states: DownloadState[] = [];
  const saved: { blob: Blob; filename: string }[] = [];
  await downloadFile('/api/attachment?x', 'report.pdf', (s) => states.push(s), {
    fetch: async () => {
      if (res instanceof Error) throw res;
      return res;
    },
    save: (blob, filename) => saved.push({ blob, filename }),
  });
  return { states, saved };
}

describe('downloading an attachment', () => {
  it('shows that it is working straight away, before the server answers', async () => {
    const { states } = await run(streamed(['abc']));
    expect(states[0]).toEqual({ status: 'preparing' });
    expect(downloadLabel(states[0]!)).toBe('Preparing…');
  });

  it('reports progress as the file arrives and saves it under its own name', async () => {
    const { states, saved } = await run(streamed(['hello ', 'world'], { 'content-length': '11' }));
    const progress = states.filter((s) => s.status === 'receiving').map(downloadLabel);
    expect(progress).toEqual(['0%', '55%', '100%']);
    expect(states.at(-1)).toEqual({ status: 'done' });
    expect(saved).toHaveLength(1);
    expect(saved[0]!.filename).toBe('report.pdf');
    expect(await saved[0]!.blob.text()).toBe('hello world');
  });

  it('says "Downloading…" when the size is unknown', async () => {
    const { states } = await run(streamed(['abc']));
    expect(downloadLabel(states.find((s) => s.status === 'receiving')!)).toBe('Downloading…');
  });

  it('shows the server’s error instead of saving an error page as the file', async () => {
    const res = new Response(JSON.stringify({ error: 'Attachment not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
    const { states, saved } = await run(res);
    expect(saved).toHaveLength(0);
    expect(states.at(-1)).toEqual({ status: 'error', message: 'Attachment not found' });
    expect(downloadLabel(states.at(-1)!)).toBe('Failed');
  });

  it('reports a lost connection as a failure', async () => {
    const { states, saved } = await run(new TypeError('Failed to fetch'));
    expect(saved).toHaveLength(0);
    expect(states.at(-1)).toEqual({ status: 'error', message: 'Failed to fetch' });
  });

  it('goes quietly back to normal when cancelled', async () => {
    const { states } = await run(new DOMException('aborted', 'AbortError'));
    expect(states.at(-1)).toEqual({ status: 'idle' });
  });
});

describe('the attachment chip', () => {
  const att: AttachmentView = { index: 0, filename: 'report.pdf', mimeType: 'application/pdf', size: 2048, inline: false, contentId: null };
  const chip = (state?: DownloadState) => renderToStaticMarkup(createElement(AttachmentChip, { url: '/api/attachment?i=0', attachment: att, initialState: state }));

  it('shows the file size when nothing is happening', () => {
    const html = chip();
    expect(html).toContain('report.pdf');
    expect(html).toContain('2 KB');
    expect(html).not.toContain('downloading');
  });

  it('shows a spinner and "Preparing…" while the server fetches the message', () => {
    const html = chip({ status: 'preparing' });
    expect(html).toContain('class="attachment downloading');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('Preparing…');
    expect(html).toContain('spin');
  });

  it('fills a progress bar as the file arrives', () => {
    const html = chip({ status: 'receiving', received: 512, total: 2048 });
    expect(html).toContain('25%');
    expect(html).toContain('width:25%');
  });

  it('confirms when the file was saved', () => {
    const html = chip({ status: 'done' });
    expect(html).toContain('saved');
    expect(html).toContain('Saved');
  });

  it('marks a failed download and explains why on hover', () => {
    const html = chip({ status: 'error', message: 'Mail server unavailable' });
    expect(html).toContain('failed');
    expect(html).toContain('Couldn&#x27;t download report.pdf: Mail server unavailable');
  });
});

describe('attached pictures (image viewer)', () => {
  it('shows raster pictures, never SVG (it can carry scripts)', () => {
    for (const t of ['image/png', 'image/jpeg', 'IMAGE/JPEG', 'image/gif', 'image/webp', 'image/png; name=a.png']) expect(isViewableImage(t)).toBe(true);
    for (const t of ['image/svg+xml', 'application/pdf', 'text/html', 'application/octet-stream']) expect(isViewableImage(t)).toBe(false);
  });

  it('fetches the picture as a Blob of its own type (the server sends octet-stream)', async () => {
    const fetchStub = (async () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'application/octet-stream' } })) as typeof fetch;
    const states: string[] = [];
    const blob = await fetchAttachmentBlob('/api/attachment?x', 'image/png', (s) => states.push(s.status), { fetch: fetchStub });
    expect(blob?.type).toBe('image/png');
    expect(blob?.size).toBe(4);
    expect(states.at(-1)).toBe('done');
  });

  it('gives null when the download fails', async () => {
    const fetchStub = (async () => new Response(JSON.stringify({ error: 'Message gone' }), { status: 404 })) as typeof fetch;
    expect(await fetchAttachmentBlob('/x', 'image/png', () => {}, { fetch: fetchStub })).toBeNull();
  });
});

describe('downloading in the Android app (26.12.9)', () => {
  const phone = (statuses: object[]) => {
    const calls: unknown[][] = [];
    let i = 0;
    const android: AndroidDownloads = {
      download: (...a: unknown[]) => (calls.push(a), 7),
      downloadStatus: () => JSON.stringify(statuses[Math.min(i++, statuses.length - 1)]),
      openDownload: vi.fn(() => true),
    };
    return { android, calls };
  };

  it('has the phone download it into Downloads, shows its progress, then opens it with a tap', async () => {
    vi.useFakeTimers();
    try {
      const { android, calls } = phone([{ status: 'running', received: 0, total: -1 }, { status: 'running', received: 50, total: 100 }, { status: 'done', received: 100, total: 100 }]);
      const states: DownloadState[] = [];
      const done = downloadFile('https://mail.example.com/api/attachment?x', 'report.pdf', (s) => states.push(s), { android, mimeType: 'application/pdf' });
      await vi.runAllTimersAsync();
      await done;
      expect(calls).toEqual([['https://mail.example.com/api/attachment?x', 'report.pdf', 'application/pdf']]);
      expect(states.map((s) => s.status)).toEqual(['preparing', 'receiving', 'done']);
      expect(downloadLabel(states[1]!)).toBe('50%');
      const last = states.at(-1)!;
      expect(downloadLabel(last)).toBe('Open');
      expect(last.status === 'done' && last.open?.()).toBe(true);
      expect(android.openDownload).toHaveBeenCalledWith(7);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says so when the phone refuses or the download fails', async () => {
    vi.useFakeTimers();
    try {
      const refused: DownloadState[] = [];
      await downloadFile('https://elsewhere.example/x', 'x.pdf', (s) => refused.push(s), { android: { download: () => -1, downloadStatus: () => '{}', openDownload: () => false } });
      expect(refused.at(-1)).toMatchObject({ status: 'error' });
      const { android } = phone([{ status: 'failed' }]);
      const failed: DownloadState[] = [];
      const p = downloadFile('https://mail.example.com/api/attachment?x', 'x.pdf', (s) => failed.push(s), { android });
      await vi.runAllTimersAsync();
      await p;
      expect(failed.at(-1)).toEqual({ status: 'error', message: 'The download failed' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the browser way (fetch, then save) outside the app', async () => {
    const states: DownloadState[] = [];
    const saved: string[] = [];
    await downloadFile('/api/attachment?x', 'a.txt', (s) => states.push(s), { android: null, fetch: async () => streamed(['hi']), save: (_b, f) => saved.push(f) });
    expect(saved).toEqual(['a.txt']);
    expect(states.at(-1)).toEqual({ status: 'done' });
  });
});
