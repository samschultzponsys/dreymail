// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// What a paste or a drop into the composer brings (26.12.44): files to attach (copied in a file
// manager, a copied picture, files dragged in), the address of a picture on a web page (fetched by
// the server and attached), only the location of a local file (the browser gives no file: the
// desktop app reads what was copied), or ordinary text for the editor.

export type TransferKind = "files" | "remote-images" | "local-paths" | "text";

export interface TransferInfo {
  fileCount: number;
  text: string;
  html: string;
  uriList: string;
}

/** A file manager's copy as text: file:// addresses or absolute paths, one per line. */
export function looksLikePaths(text: string): boolean {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  // GNOME's copied-files format starts with "copy" or "cut".
  if (lines[0] === "copy" || lines[0] === "cut") lines.shift();
  if (!lines.length) return false;
  return lines.every(
    (l) =>
      /^file:\/\//i.test(l) ||
      // /home/me/photo.png, ~/x/y, C:\Users\me\x.pdf, \\server\share\x
      (/^(\/|~\/)[^/]+\/./.test(l) && !/\s{2,}/.test(l)) ||
      /^[a-z]:\\./i.test(l) ||
      /^\\\\[^\\]+\\./.test(l),
  );
}

/** The addresses of the pictures a bit of HTML is made of, when it is nothing but pictures. */
export function onlyImageUrls(html: string): string[] {
  if (!html.trim()) return [];
  const clean = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1>/gi, "");
  const text = clean
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .trim();
  if (text) return [];
  const urls: string[] = [];
  for (const m of clean.matchAll(
    /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
  )) {
    const src = (m[1] ?? m[2] ?? m[3] ?? "").replace(/&amp;/g, "&").trim();
    if (/^https?:\/\//i.test(src)) urls.push(src);
  }
  return urls;
}

export function classifyTransfer(t: TransferInfo): TransferKind {
  const text = t.text.trim();
  if (t.fileCount > 0) {
    // A copied picture comes with its <img> as HTML and no text; copied files with their paths
    // (or nothing) as text. Text with a picture (part of a page) stays text.
    if (!text || looksLikePaths(text)) return "files";
    return "text";
  }
  if (onlyImageUrls(t.html).length) return "remote-images";
  const uris = t.uriList
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  if (
    (text && looksLikePaths(text)) ||
    (uris.length > 0 && uris.every((u) => /^file:\/\//i.test(u)))
  )
    return "local-paths";
  return "text";
}

export function transferInfo(dt: DataTransfer): TransferInfo {
  return {
    fileCount: transferFiles(dt).length,
    text: dt.getData("text/plain") || "",
    html: dt.getData("text/html") || "",
    uriList: dt.getData("text/uri-list") || "",
  };
}

/** The files of a paste or drop: `files`, else the file items (some browsers list only those). */
export function transferFiles(dt: DataTransfer): File[] {
  const files = Array.from(dt.files ?? []);
  if (files.length) return files.map(namePasted);
  return Array.from(dt.items ?? [])
    .filter((i) => i.kind === "file")
    .map((i) => i.getAsFile())
    .filter((f): f is File => !!f)
    .map(namePasted);
}

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "image/bmp": "bmp",
  "image/jxl": "jxl",
};

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
}

/** A pasted picture has no name of its own ("image.png"): it gets a dated one. */
export function namePasted(f: File): File {
  if (f.name && !/^image\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name)) return f;
  const ext = EXT[f.type] ?? (f.name.split(".").pop() || "bin");
  return new File([f], `Pasted image ${stamp()}.${ext}`, {
    type: f.type,
    lastModified: f.lastModified,
  });
}

/** A picture fetched from the web, named after the last part of its address. */
export function fileFromUrl(url: string, blob: Blob): File {
  let name = "";
  try {
    name = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    /* unnamed */
  }
  name = name.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120);
  const ext = EXT[blob.type];
  if (!name) name = `Image ${stamp()}${ext ? `.${ext}` : ""}`;
  else if (ext && !/\.[a-z0-9]{2,5}$/i.test(name)) name += `.${ext}`;
  return new File([blob], name, {
    type: blob.type || "application/octet-stream",
  });
}

/** The desktop app's reader of files copied in the file manager (the browser only sees their paths). */
interface DesktopClipboardFile {
  name: string;
  type: string;
  data: Uint8Array;
}
export async function desktopClipboardFiles(): Promise<File[] | null> {
  const read = (
    window as unknown as {
      dreymailDesktop?: {
        clipboardFiles?: () => Promise<DesktopClipboardFile[]>;
      };
    }
  ).dreymailDesktop?.clipboardFiles;
  if (!read) return null;
  const list = await read();
  return list.map(
    (f) =>
      new File([f.data as BlobPart], f.name, {
        type: f.type || "application/octet-stream",
      }),
  );
}
