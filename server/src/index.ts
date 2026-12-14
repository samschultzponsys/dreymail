// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-12-14: runs inside the desktop app too (says when it's ready, stops when the app asks or goes away).

import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const { app } = await buildApp(config);

let closing = false;
const shutdown = async (signal: string) => {
  if (closing) return;
  closing = true;
  app.log.info(`${signal} received, shutting down`);
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
// Started by the desktop app ("Run on this computer"): it asks over the IPC channel to stop (a signal
// on Windows would end the process without closing the databases), and the server never outlives it.
if (process.send) {
  process.on('message', (m) => {
    if ((m as { stop?: boolean } | null)?.stop) void shutdown('stop');
  });
  process.on('disconnect', () => void shutdown('disconnect'));
}

await app.listen({ host: config.host, port: config.port });
process.send?.({ ready: true });
