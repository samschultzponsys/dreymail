// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Pasting and dropping into the composer (26.12.44): what is attached, fetched or left as text.

import { describe, expect, it } from "vitest";
import {
  classifyTransfer,
  fileFromUrl,
  looksLikePaths,
  namePasted,
  onlyImageUrls,
} from "../src/composerFiles";

const t = (
  o: Partial<{
    fileCount: number;
    text: string;
    html: string;
    uriList: string;
  }>,
) => ({ fileCount: 0, text: "", html: "", uriList: "", ...o });

describe("looksLikePaths", () => {
  it("knows file managers’ copies", () => {
    expect(looksLikePaths("file:///home/me/Pictures/cat.png")).toBe(true);
    expect(
      looksLikePaths("copy\nfile:///home/me/a.pdf\nfile:///home/me/b.pdf"),
    ).toBe(true);
    expect(looksLikePaths("/home/me/My Documents/report.docx")).toBe(true);
    expect(looksLikePaths("C:\\Users\\me\\Desktop\\x.xlsx")).toBe(true);
    expect(looksLikePaths("\\\\nas\\share\\x.zip")).toBe(true);
  });
  it("leaves ordinary text alone", () => {
    expect(looksLikePaths("Hello there")).toBe(false);
    expect(looksLikePaths("/shrug")).toBe(false);
    expect(looksLikePaths("see /home/me/a.png please")).toBe(false);
    expect(looksLikePaths("")).toBe(false);
  });
});

describe("onlyImageUrls", () => {
  it("finds a copied web picture", () => {
    expect(
      onlyImageUrls(
        '<meta charset="utf-8"><img src="https://example.com/a.png?x=1&amp;y=2" alt="A">',
      ),
    ).toEqual(["https://example.com/a.png?x=1&y=2"]);
    expect(
      onlyImageUrls(
        "<html><body><!--StartFragment--><img src='http://e.com/b.jpg'><!--EndFragment--></body></html>",
      ),
    ).toEqual(["http://e.com/b.jpg"]);
  });
  it("is empty for text with pictures, or pictures that are not on the web", () => {
    expect(
      onlyImageUrls('<p>Look <img src="https://e.com/a.png"></p>'),
    ).toEqual([]);
    expect(onlyImageUrls('<img src="data:image/png;base64,AAAA">')).toEqual([]);
    expect(onlyImageUrls("")).toEqual([]);
  });
});

describe("classifyTransfer", () => {
  it("attaches files: copied pictures, copied files, dragged files", () => {
    expect(
      classifyTransfer(
        t({ fileCount: 1, html: '<img src="https://e.com/a.png">' }),
      ),
    ).toBe("files");
    expect(
      classifyTransfer(
        t({ fileCount: 2, text: "file:///a/b.pdf\nfile:///a/c.pdf" }),
      ),
    ).toBe("files");
    expect(classifyTransfer(t({ fileCount: 1 }))).toBe("files");
  });
  it("fetches a web picture that came without its file", () => {
    expect(
      classifyTransfer(
        t({
          html: '<img src="https://e.com/a.png">',
          uriList: "https://e.com/a.png",
        }),
      ),
    ).toBe("remote-images");
  });
  it("knows when only the location of a local file came", () => {
    expect(classifyTransfer(t({ text: "/home/me/x/photo.jpg" }))).toBe(
      "local-paths",
    );
    expect(
      classifyTransfer(t({ uriList: "file:///home/me/x/photo.jpg" })),
    ).toBe("local-paths");
  });
  it("leaves text as text", () => {
    expect(classifyTransfer(t({ text: "Hello", html: "<b>Hello</b>" }))).toBe(
      "text",
    );
    expect(
      classifyTransfer(
        t({
          fileCount: 1,
          text: "A paragraph with a picture",
          html: '<p>A paragraph</p><img src="x.png">',
        }),
      ),
    ).toBe("text");
    expect(
      classifyTransfer(
        t({
          uriList: "https://example.com/page",
          text: "https://example.com/page",
        }),
      ),
    ).toBe("text");
  });
});

describe("names", () => {
  it("gives a pasted picture a dated name", () => {
    const f = namePasted(
      new File([new Uint8Array([1])], "image.png", { type: "image/png" }),
    );
    expect(f.name).toMatch(
      /^Pasted image \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/,
    );
    expect(
      namePasted(
        new File([new Uint8Array([1])], "holiday.png", { type: "image/png" }),
      ).name,
    ).toBe("holiday.png");
  });
  it("names a fetched picture after its address", () => {
    expect(
      fileFromUrl(
        "https://e.com/img/cat%20pic.jpg?w=200",
        new Blob([new Uint8Array([1])], { type: "image/jpeg" }),
      ).name,
    ).toBe("cat pic.jpg");
    expect(
      fileFromUrl(
        "https://e.com/render?id=5",
        new Blob([new Uint8Array([1])], { type: "image/png" }),
      ).name,
    ).toBe("render.png");
    expect(
      fileFromUrl(
        "https://e.com/",
        new Blob([new Uint8Array([1])], { type: "image/webp" }),
      ).name,
    ).toMatch(/^Image .*\.webp$/);
  });
});
