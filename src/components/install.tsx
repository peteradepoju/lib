import { Download, RefreshCw, WifiOff, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Card, cn } from "./ui";
import { isStale, onStale } from "../lib/stale";

// Living on a device rather than in a tab: installing, updating, and saying so when the
// connection goes.

interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    listeners.forEach(f => f());
  });
  window.addEventListener("appinstalled", () => { deferred = null; listeners.forEach(f => f()); });
}

const installed = () => {
  try { return matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true; }
  catch { return false; }
};

/** Offered in the Office, where a person goes looking for it, rather than thrown up at them. */
export function Install() {
  const [, bump] = useState(0);
  const [done, setDone] = useState(installed());
  useEffect(() => {
    const f = () => bump(n => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);

  if (done || installed()) {
    return <p className="text-[13px] text-muted">lib is installed on this device. It opens in its own window and works with no connection.</p>;
  }
  if (!deferred) {
    return (
      <p className="text-[13px] text-muted">
        lib can be installed as an app. Your browser decides when to offer it — in most, it is
        under the address bar or the share menu, as "Install" or "Add to Home Screen". It then
        opens in its own window and works with no connection.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="min-w-0 flex-1 text-[13px] text-muted">
        Install lib on this device and it opens in its own window, with no address bar, and works
        with no connection.
      </p>
      <Button variant="primary" onClick={() => {
        void deferred?.prompt().then(() => deferred?.userChoice).then(() => { deferred = null; setDone(installed()); });
      }}>
        <Download size={14} /> Install
      </Button>
    </div>
  );
}

/**
 * A new lib has been published and is waiting. The page is not reloaded from under you: a book
 * open and a lecture half-heard both deserve better than that.
 */
export function UpdateReady() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [stuck, setStuck] = useState(isStale());

  // A page that has already failed to fetch part of itself is no longer being offered a choice:
  // it cannot do what was asked until it is loaded again, so it says so and cannot be waved away.
  useEffect(() => onStale(() => setStuck(true)), []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let stop = false;
    void navigator.serviceWorker.getRegistration().then(reg => {
      if (!reg || stop) return;
      if (reg.waiting) setWaiting(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const next = reg.installing;
        next?.addEventListener("statechange", () => {
          if (next.state === "installed" && navigator.serviceWorker.controller) setWaiting(next);
        });
      });
      void reg.update().catch(() => {});
    });
    return () => { stop = true; };
  }, []);

  if (!stuck && (!waiting || dismissed)) return null;
  const use = () => {
    waiting?.postMessage({ type: "skip-waiting" });
    waiting?.addEventListener("statechange", () => { if (waiting.state === "activated") location.reload(); });
    setTimeout(() => location.reload(), waiting ? 1200 : 0);
  };
  return (
    <div className="safe-bottom fixed inset-x-0 bottom-0 z-50 flex justify-center p-4 lg:bottom-4">
      <Card className="fade-up flex max-w-md items-center gap-3 p-3 shadow-float">
        <RefreshCw size={16} className={cn("shrink-0", stuck ? "text-danger" : "text-accent")} />
        <p className="min-w-0 flex-1 text-[13px]">
          {stuck ? "lib was updated while this page was open. Load it again to carry on." : "A newer lib is ready."}
        </p>
        <Button size="sm" variant="primary" onClick={use}>{stuck ? "Load it" : "Use it"}</Button>
        {!stuck && (
          <button onClick={() => setDismissed(true)} aria-label="Not now" className="shrink-0 text-faint hover:text-fg"><X size={14} /></button>
        )}
      </Card>
    </div>
  );
}

/** Says when the connection has gone, because a library that works offline should still say so. */
export function Offline() {
  const [off, setOff] = useState(typeof navigator !== "undefined" && !navigator.onLine);
  useEffect(() => {
    const on = () => setOff(false), down = () => setOff(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", down); };
  }, []);
  if (!off) return null;
  return (
    <div className={cn("safe-top pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center p-2")}>
      <span className="fade-up flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-[12px] text-muted shadow-soft">
        <WifiOff size={12} /> No connection. Your books and your place are here; syncing waits.
      </span>
    </div>
  );
}
