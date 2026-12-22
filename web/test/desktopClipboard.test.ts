// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The desktop app's reader of files copied in the file manager (26.12.44).

import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Clip = {
  read(f: string): string;
  readBuffer(f: string): Buffer;
  readText(): string;
};
const cf = createRequire(import.meta.url)(
  "../../desktop/clipboardFiles.cjs",
) as {
  pathsFromText(text: string): string[];
  clipboardPaths(c: Clip): string[];
  readFiles(paths: string[]): { name: string; type: string; data: Buffer }[];
};

describe("desktop clipboard files", () => {
  it("reads paths from the file managers’ formats", () => {
    expect(cf.pathsFromText("copy\nfile:///home/me/a%20b.png\n")).toEqual([
      "/home/me/a b.png",
    ]);
    expect(
      cf.pathsFromText("# comment\r\nfile:///tmp/x.pdf\r\n/tmp/y.txt"),
    ).toEqual(["/tmp/x.pdf", "/tmp/y.txt"]);
    expect(cf.pathsFromText("hello world")).toEqual([]);
    expect(cf.pathsFromText("https://example.com/a.png")).toEqual([]);
  });
  it("takes the first format the clipboard has", () => {
    const clip: Clip = {
      read: (f) => (f === "text/uri-list" ? "file:///tmp/one.txt" : ""),
      readBuffer: () => Buffer.alloc(0),
      readText: () => "not a path",
    };
    expect(cf.clipboardPaths(clip)).toEqual(["/tmp/one.txt"]);
    const win: Clip = {
      read: () => {
        throw new Error("no");
      },
      readBuffer: () => Buffer.from("C:\\x.txt\0", "utf16le"),
      readText: () => "",
    };
    expect(cf.clipboardPaths(win).length).toBe(
      process.platform === "win32" ? 1 : 0,
    );
  });
  it("reads only regular files", () => {
    const dir = mkdtempSync(join(tmpdir(), "dm-clip-"));
    writeFileSync(join(dir, "note.pdf"), "pdf!");
    mkdirSync(join(dir, "folder"));
    const got = cf.readFiles([
      join(dir, "note.pdf"),
      join(dir, "folder"),
      join(dir, "missing.txt"),
    ]);
    expect(got.map((f) => [f.name, f.type, f.data.toString()])).toEqual([
      ["note.pdf", "application/pdf", "pdf!"],
    ]);
  });
});
