// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// Parts of the app not needed to show your mail (Settings, Calendar, the composer…) are separate
// files (DreyMail 14.4), so starting downloads and runs less. They are fetched in the background
// once the app is idle, so opening one is still instant.
//
// Once a part's file is in, it is drawn directly, not through React's lazy/Suspense (26.12): even
// with the file already downloaded, the first opening of a lazy part suspended once, and React
// holds a suspended part back for up to 300 ms, so the first Reply after starting took about
// 0.4 s longer than the next.

import { createElement, lazy, useState, type ComponentType } from 'react';

const loaders: (() => Promise<unknown>)[] = [];
const RELOADED_KEY = 'dreymail.partReload';

/** A lazily loaded component, exported as `name` by the module `load` imports. */
export function lazyPart<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each part keeps its own props (the cast below)
  let ready: ComponentType<any> | null = null;
  let pending: Promise<M> | null = null;
  const fetchPart = () => {
    pending ??= load().then(
      (m) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ready = m[name] as ComponentType<any>;
        return m;
      },
      (err: unknown) => {
        pending = null; // a later try may work (a network blip)
        throw err;
      },
    );
    return pending;
  };
  loaders.push(fetchPart);
  const Lazy = lazy(async () => {
    try {
      await fetchPart();
      sessionStorage.removeItem(RELOADED_KEY);
      return { default: ready! };
    } catch (err) {
      // The server has a newer version whose files are named differently: start again (once).
      if (!sessionStorage.getItem(RELOADED_KEY)) {
        sessionStorage.setItem(RELOADED_KEY, '1');
        window.location.reload();
        return new Promise<never>(() => {});
      }
      throw err;
    }
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function Part(props: any) {
    // Chosen once per opening: switching from Lazy to the loaded component while open would remount
    // it and lose what was typed.
    const [component] = useState(() => ready ?? Lazy);
    return createElement(component, props);
  }
  return Part as unknown as M[K];
}

/** Fetch every part in the background, one after another, when the browser has nothing else to do. */
export function preloadParts() {
  const idle = (fn: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 3000 }) : window.setTimeout(fn, 1000));
  idle(() => {
    void loaders.reduce<Promise<unknown>>((prev, load) => prev.then(() => load().catch(() => undefined)), Promise.resolve());
  });
}
