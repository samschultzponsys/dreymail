// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Saving a draft (26.12.44): answers once the new draft is stored (the old one is deleted after),
// with the new draft's attachments, kept decoded so the next save needn't download it.

import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { ComposeService } from "../src/mail/send.js";
import { Keyring } from "../src/crypto.js";
import { Store } from "../src/db.js";
import { parseRaw } from "../src/mail/parse.js";

function setup() {
  const store = new Store(
    ":memory:",
    new Keyring(crypto.randomBytes(48).toString("base64")).credentialKey,
  );
  const user = store.upsertUser("local", "sam", "", "Sam", "sam");
  const acc = store.createAccount(user.id, {
    name: "Work",
    displayName: "Sam",
    email: "sam@example.com",
    color: "#22d3ee",
    imap: {
      host: "imap.example.com",
      port: 993,
      tls: "tls",
      user: "sam",
      password: "pw",
    },
    smtp: {
      host: "smtp.example.com",
      port: 465,
      tls: "tls",
      user: "sam",
      password: "pw",
    },
    appendSent: true,
  } as never);
  const events: string[] = [];
  const remembered: Buffer[] = [];
  let releaseDelete = () => undefined as void;
  const mail = {
    specialFolder: async () => "Drafts",
    append: async (_u: string, _a: string, folder: string) => (
      events.push(`append ${folder}`),
      { uid: 42, uidValidity: 7n }
    ),
    deleteDraft: (_u: string, ref: { uid: number }) =>
      new Promise<void>((resolve) => {
        events.push(`delete ${ref.uid} started`);
        releaseDelete = () => (
          events.push(`delete ${ref.uid} done`),
          resolve()
        );
      }),
    rememberStored: async (_u: string, _ref: unknown, raw: Buffer) => (
      remembered.push(raw),
      parseRaw(raw)
    ),
  };
  const compose = new ComposeService(store, mail as never, {
    maxMessageBytes: 1e7,
    blockPrivateHosts: false,
  });
  const payload = {
    accountId: acc.id,
    to: "",
    cc: "",
    bcc: "",
    subject: "Plan",
    html: "<p>Draft</p>",
    inReplyTo: null,
    references: [],
    forwardFrom: null,
    replaceDraft: null,
    answering: null,
  };
  return {
    compose,
    user,
    acc,
    events,
    remembered,
    payload,
    releaseDelete: () => releaseDelete(),
  };
}

describe("saving a draft", () => {
  it("answers without waiting for the old draft to be deleted", async () => {
    const s = setup();
    const res = await s.compose.saveDraft(
      s.user.id,
      {
        ...s.payload,
        replaceDraft: {
          accountId: s.acc.id,
          folder: "Drafts",
          uid: 41,
          uidValidity: "7",
        },
      },
      [],
    );
    expect(res.draft).toEqual({
      accountId: s.acc.id,
      folder: "Drafts",
      uid: 42,
      uidValidity: "7",
    });
    expect(s.events).toEqual(["append Drafts", "delete 41 started"]);
    s.releaseDelete();
    expect(s.events.at(-1)).toBe("delete 41 done");
  });

  it("returns the new draft's attachments and keeps it decoded", async () => {
    const s = setup();
    const res = await s.compose.saveDraft(s.user.id, s.payload, [
      {
        filename: "notes.txt",
        contentType: "text/plain",
        content: Buffer.from("hello"),
      },
      {
        filename: "cat.png",
        contentType: "image/png",
        content: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      },
    ]);
    expect(
      res.attachments?.map((a) => [
        a.index,
        a.filename,
        a.mimeType,
        a.size,
        a.inline,
      ]),
    ).toEqual([
      [0, "notes.txt", "text/plain", 5, false],
      [1, "cat.png", "image/png", 4, false],
    ]);
    expect(s.remembered).toHaveLength(1);
  });
});

describe("composer endpoints over HTTP", () => {
  it("fetches a picture from the web to attach, and refuses to discard what is not a draft", async () => {
    const { buildApp } = await import("../src/app.js");
    const { loadConfig } = await import("../src/config.js");
    const secret = crypto.randomBytes(48).toString("base64");
    const config = loadConfig({ DREYMAIL_SECRET_KEY: secret });
    const asked: string[] = [];
    const ctx = await buildApp(config, {
      store: new Store(":memory:", new Keyring(secret).credentialKey),
      logger: false,
      fetchImage: async (url) => (
        asked.push(url),
        {
          contentType: "image/png",
          body: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        }
      ),
    });
    try {
      const reg = await ctx.app.inject({
        method: "POST",
        url: "/auth/password/register",
        payload: { username: "sam", password: "a long password" },
        headers: { "x-dreymail": "1" },
      });
      const cookie = `dm_session=${reg.cookies.find((c) => c.name === "dm_session")!.value}`;
      const img = await ctx.app.inject({
        method: "POST",
        url: "/api/compose/remote-image",
        headers: { cookie, "x-dreymail": "1" },
        payload: { url: "https://example.com/cat.png" },
      });
      expect(img.statusCode).toBe(200);
      expect(img.headers["content-type"]).toBe("image/png");
      expect(img.rawPayload.length).toBe(4);
      expect(asked).toEqual(["https://example.com/cat.png"]);
      const bad = await ctx.app.inject({
        method: "POST",
        url: "/api/compose/remote-image",
        headers: { cookie, "x-dreymail": "1" },
        payload: { url: "not a url" },
      });
      expect(bad.statusCode).toBe(400);
      const anon = await ctx.app.inject({
        method: "POST",
        url: "/api/compose/remote-image",
        headers: { "x-dreymail": "1" },
        payload: { url: "https://example.com/cat.png" },
      });
      expect(anon.statusCode).toBe(401);
      // Someone else's (or no) mailbox: not found.
      const discard = await ctx.app.inject({
        method: "POST",
        url: "/api/drafts/discard",
        headers: { cookie, "x-dreymail": "1" },
        payload: {
          ref: { accountId: "nope", folder: "INBOX", uid: 1, uidValidity: "1" },
        },
      });
      expect(discard.statusCode).toBe(404);
    } finally {
      await ctx.app.close();
    }
  });
});
