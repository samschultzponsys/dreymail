// Part of DreyMail, a modified version of Ratatoskr (https://github.com/magnuspihl/Ratatoskr),
// Copyright (C) Magnus Pihl and contributors. Licensed under the GNU AGPL v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-13: tablet/foldable two-pane layout; interface size.
// Modified by samschultzponsys, 2026-11-15: Outlook accounts; This device settings.
// Modified by samschultzponsys, 2026-11-15: Sign in with Google for Gmail.
// Modified by samschultzponsys, 2026-11-15: message after connecting single sign-on.
// Modified by samschultzponsys, 2026-11-16: links to other sites never replace the app.
// Modified by samschultzponsys, 2026-12-04: requests never wait for the device to report being online.
// Modified by samschultzponsys, 2026-12-14: mail kept on this device is read at the start and kept up to date.
// Modified by samschultzponsys, 2026-12-15: the Android app is marked on the page (it keeps clear of the phone's bars itself).

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { guardLinks } from './linkGuard';
import { loadDeviceMail, noteQuery } from './listSnapshot';
import { PENDING_MAILTO_KEY, takeMailtoParam } from './mailto';
import { applyUiScale } from './uiScale';
import './styles.css';

// Apply the system theme before the first render to avoid a flash.
document.documentElement.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
// Interface size for this device (Settings → General).
applyUiScale();
// In the Android app the app keeps the page clear of the status and navigation bars: the page
// mustn't leave room for them again (styles.css, --safe-*).
if ((globalThis as { DreyMailAndroid?: unknown }).DreyMailAndroid) document.documentElement.classList.add('android-app');
// Links to other sites open in a new window, never in place of the app.
guardLinks();

// Opened for a mailto: link (?mailto=…): keep the link for this tab, so it survives a sign-in
// round trip, and drop it from the URL so a reload doesn't open the composer again.
const opened = takeMailtoParam(window.location.search);
if (opened) {
  if (opened.mailto) sessionStorage.setItem(PENDING_MAILTO_KEY, opened.mailto);
  window.history.replaceState(window.history.state, '', window.location.pathname + opened.search + window.location.hash);
}

// Back from "Sign in with Microsoft" (?outlook=added|error): remember the outcome for the app to
// announce, and clean the URL.
{
  const q = new URLSearchParams(window.location.search);
  const outcome = q.get('outlook');
  if (outcome) {
    sessionStorage.setItem(
      'dreymail.outlook',
      JSON.stringify({ ok: outcome === 'added', message: q.get('message') ?? '', account: q.get('account') ?? '', provider: q.get('provider') ?? 'microsoft' }),
    );
    for (const k of ['outlook', 'message', 'account', 'provider']) q.delete(k);
    const rest = q.toString();
    window.history.replaceState(window.history.state, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
  }
}

// Back from connecting single sign-on (?sso=connected|error): the same, for the app to announce.
{
  const q = new URLSearchParams(window.location.search);
  const sso = q.get('sso');
  if (sso) {
    sessionStorage.setItem('dreymail.sso', JSON.stringify({ ok: sso === 'connected', message: q.get('message') ?? '' }));
    for (const k of ['sso', 'message']) q.delete(k);
    const rest = q.toString();
    window.history.replaceState(window.history.state, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
  }
}

const queryClient = new QueryClient({
  // networkMode 'always' (26.12): a phone's "offline" signal (a Wi-Fi, mobile data or VPN switch) held
  // every new request until an "online" signal that didn't always come, so an opened message stayed
  // blank. Now requests always go out, and a real lack of connection shows as an error instead.
  defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 1, networkMode: 'always' }, mutations: { networkMode: 'always' } },
});

// Mail kept on this device (Settings → This device, 26.12.11): read now, while the server is asked
// who you are; kept up to date as the app's cache changes.
void loadDeviceMail();
queryClient.getQueryCache().subscribe((e) => {
  if (e.type === 'updated' || e.type === 'added') noteQuery(e.query);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
