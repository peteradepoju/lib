import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { flush, loadStore } from "./lib/store";
import { pruneOldRecords } from "./lib/reading";
import { startSync } from "./lib/sync";
import { startLifeOs } from "./lib/lifeos";
import { applyTheme } from "./lib/theme";
import { markStale } from "./lib/stale";

// GitHub Pages serves 404.html for deep links; it stashes the path, and this puts it back.
try {
  const p = sessionStorage.getItem("lib:redirect");
  if (p) { sessionStorage.removeItem("lib:redirect"); history.replaceState(null, "", p); }
} catch {}

applyTheme();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme());

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

void loadStore().then(() => {
  // Old days' picks and reading records go before the first sync, so they are not uploaded again.
  pruneOldRecords();
  startSync();
  startLifeOs();
});
addEventListener("pagehide", () => { void flush(); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void flush(); });

// Vite tells us when a piece of the app could not be fetched. That nearly always means a new lib
// was published while this page was open; `stale.ts` explains the rest.
addEventListener("vite:preloadError", () => { markStale(); });

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js", { scope: import.meta.env.BASE_URL }).catch(() => {});
}
