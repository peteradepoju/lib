/**
 * When the page you are looking at is older than the lib that is published.
 *
 * Most of lib arrives in pieces that are only fetched when first needed — the PDF machinery, the
 * spreadsheet engine, qpdf. The pieces are named after their contents, so a new build gives them
 * new names and the old names stop existing. A tab left open across a publish therefore works
 * perfectly until it reaches for a piece it has not loaded yet, and then fails with a browser
 * message about a dynamically imported module, which tells the reader nothing at all.
 *
 * There is only one cure — load the page again — so the job here is to recognise the situation and
 * say so in words, rather than hand someone a stack trace and let them think their file is broken.
 */

let stale = false;
const listeners = new Set<() => void>();

/** Does this error mean the page has been left behind by a new build? */
export function looksStale(e: unknown): boolean {
  const text = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|dynamically imported module/i
    .test(text);
}

export const isStale = () => stale;

export function markStale() {
  if (stale) return;
  stale = true;
  // Ask the service worker to go and look now, so that reloading lands on the new build rather
  // than on the same old one out of the cache.
  if ("serviceWorker" in navigator) {
    void navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {});
  }
  for (const f of [...listeners]) f();
}

export function onStale(f: () => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** The sentence to show in place of the browser's own. */
export const STALE_MESSAGE =
  "lib was updated while this page was open, so part of it is no longer where this page expects. "
  + "Load the page again and it will work — your books and your place are safe.";
