import { useSyncExternalStore } from "react";
import { type DataSet, slimTombstones } from "./crdt";
import { createFile, createFileProgress, download, downloadWithProgress, ensureFolder, findFiles, trashFile, updateFile } from "./drive";
import { AuthNeeded, googleState, hasToken, isConnected, resumeOnNextTap } from "./google";
import { idb } from "./idb";
import { all, applyRemote, DEVICE, flush, onLocalChange, put, snapshot } from "./store";

// Drive sync. Each device keeps its own file in Library/sync/ ("device-<id>.json") with everything it
// knows, and reads the other devices' files. Only one device ever writes a given file, so two devices
// can't overwrite each other; merging is field by field (crdt.ts), so no edit is lost.
// Files of devices not seen for 60 days are removed once their contents are in this device's file.
//
// Book files are separate: they are uploaded once, then read from the device. The catalogue is small;
// the books are not, so they never travel through the sync file.

export type SyncStatus = "off" | "syncing" | "synced" | "paused" | "offline" | "error";
interface SyncState { status: SyncStatus; at: number | null; error: string | null; folder: string | null; detail: string }
let st: SyncState = { status: "off", at: null, error: null, folder: null, detail: "" };
const subs = new Set<() => void>();
const set = (p: Partial<SyncState>) => { st = { ...st, ...p }; subs.forEach(f => f()); };
export const useSync = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => st);
export const syncState = () => st;

interface Meta { account: string; root?: string; syncDir?: string; books?: string; docs?: string; workshop?: string; mine?: string; seen: Record<string, string>; uploadedAt?: number }
const metaKey = "lib:sync:meta";
function loadMeta(): Meta {
  const email = googleState().account?.email ?? "";
  try { const m = JSON.parse(localStorage.getItem(metaKey) ?? "null") as Meta | null; if (m && m.account === email) return m; } catch {}
  return { account: email, seen: {} };
}
const saveMeta = (m: Meta) => { try { localStorage.setItem(metaKey, JSON.stringify(m)); } catch {} };
export function forgetSyncMeta() { try { localStorage.removeItem(metaKey); } catch {} }

let dirty = (() => { try { return localStorage.getItem("lib:sync:dirty") !== "0"; } catch { return true; } })();
const setDirty = (v: boolean) => { dirty = v; try { localStorage.setItem("lib:sync:dirty", v ? "1" : "0"); } catch {} };

const STALE_MS = 60 * 86400_000;

/** The Drive folders, made on first use. Also used by the Workshop and the Study. */
export async function folders(): Promise<{ root: string; books: string; docs: string; workshop: string }> {
  const m = loadMeta();
  if (!m.root) m.root = await ensureFolder("Library", null, "root");
  if (!m.books) m.books = await ensureFolder("Books", m.root, "books");
  if (!m.docs) m.docs = await ensureFolder("Documents", m.root, "docs");
  if (!m.workshop) m.workshop = await ensureFolder("Workshop", m.root, "workshop");
  saveMeta(m);
  return { root: m.root, books: m.books, docs: m.docs, workshop: m.workshop };
}

async function driveSync() {
  const m = loadMeta();
  if (!m.root) m.root = await ensureFolder("Library", null, "root");
  if (!m.syncDir) m.syncDir = await ensureFolder("sync", m.root, "sync");
  set({ folder: m.root });
  const files = await findFiles(`'${m.syncDir}' in parents and trashed=false`);
  const myName = `device-${DEVICE}.json`;
  const mine = files.find(f => f.name === myName);
  m.mine = mine?.id;

  let pulled = 0;
  for (const f of files) {
    if (f.name === myName || !f.name.startsWith("device-")) continue;
    if (m.seen[f.id] === f.modifiedTime) continue;
    try {
      const j = (await (await download(f.id)).json()) as { data?: DataSet };
      if (j?.data) pulled += applyRemote(j.data);
      m.seen[f.id] = f.modifiedTime;
    } catch (e) { if (e instanceof AuthNeeded) throw e; /* a broken file shouldn't stop the rest */ }
  }
  for (const id of Object.keys(m.seen)) if (!files.some(f => f.id === id)) delete m.seen[id];

  const needUpload = dirty || !m.mine || (pulled > 0 && (!m.uploadedAt || Date.now() - m.uploadedAt > 86400_000));
  if (needUpload) {
    const v = localVersion;
    const body = new Blob([JSON.stringify({ app: "lib", v: 1, device: DEVICE, at: new Date().toISOString(), data: slimTombstones(snapshot(), 30 * 86400_000) })], { type: "application/json" });
    if (m.mine) await updateFile(m.mine, body);
    else m.mine = (await createFile(myName, m.syncDir, body, { lib: "device", device: DEVICE })).id;
    m.uploadedAt = Date.now();
    if (v === localVersion) setDirty(false);
    // This device's file now holds everything, so long-unused devices' files can go.
    for (const f of files) {
      if (f.id === m.mine || !f.name.startsWith("device-")) continue;
      if (Date.now() - Date.parse(f.modifiedTime) > STALE_MS && m.seen[f.id] === f.modifiedTime) {
        await trashFile(f.id).catch(() => {});
        delete m.seen[f.id];
      }
    }
  }
  saveMeta(m);
  await uploadPendingBooks();
}

/** A book added while offline, or before Drive was connected, goes up on the next sync. */
async function uploadPendingBooks() {
  const { books: booksDir, docs } = await folders();
  for (const b of all("books")) {
    if (b.driveId || b.format === "paper") continue;
    const blob = await idb.getBlob(`file:${b.id}`).catch(() => undefined);
    if (!blob) continue;
    const dir = b.format === "pdf" || b.format === "epub" ? booksDir : docs;
    const made = await createFile(`${safeName(b.title)}.${ext(b.format)}`, dir, blob, { lib: "book", bookId: b.id });
    put("books", b.id, { driveId: made.id, size: blob.size });
  }
}

const ext = (f: string) => (f === "scan" ? "pdf" : f);
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|\n\r\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Untitled";

/**
 * The book's file: from this device if it is here, otherwise from Drive, keeping a copy for next time.
 * This is what the reader opens, so it is also what makes a book readable offline.
 */
export async function bookFile(id: string, onProgress?: (f: number) => void): Promise<Blob | null> {
  const local = await idb.getBlob(`file:${id}`).catch(() => undefined);
  if (local) return local;
  const meta = all("books").find(b => b.id === id);
  if (!meta?.driveId || !hasToken()) return null;
  const blob = await downloadWithProgress(meta.driveId, onProgress);
  await idb.setBlob(`file:${id}`, blob).catch(() => {});
  if (meta.evicted) put("books", id, { evicted: false });
  return blob;
}

/** Adds a file to the library: kept on the device at once, sent to Drive when there is a connection. */
export async function addBookFile(id: string, blob: Blob, title: string, format: string, onProgress?: (f: number) => void): Promise<string | undefined> {
  await idb.setBlob(`file:${id}`, blob);
  if (!hasToken()) return undefined;
  try {
    const { books: booksDir, docs } = await folders();
    const dir = format === "pdf" || format === "epub" ? booksDir : docs;
    const made = await createFileProgress(`${safeName(title)}.${ext(format)}`, dir, blob, { lib: "book", bookId: id }, onProgress ?? (() => {}));
    return made.id;
  } catch (e) {
    if (e instanceof AuthNeeded) return undefined;
    throw e;
  }
}

/**
 * Reserve Storage: drops a book's file from this device but leaves it in your Drive, so the shelf
 * still shows it and opening it fetches it again. Nothing is lost.
 */
export async function evictBook(id: string): Promise<boolean> {
  const b = all("books").find(x => x.id === id);
  if (!b?.driveId) return false; // never evict a file that exists nowhere else
  await idb.delBlob(`file:${id}`).catch(() => {});
  put("books", id, { evicted: true });
  return true;
}

/** Which books are on this device right now, and how much room each takes. */
export async function onDeviceBooks(): Promise<Map<string, number>> {
  const keys = await idb.blobKeys().catch(() => [] as IDBValidKey[]);
  const out = new Map<string, number>();
  for (const k of keys) {
    if (typeof k !== "string" || !k.startsWith("file:")) continue;
    const blob = await idb.getBlob(k).catch(() => undefined);
    if (blob) out.set(k.slice(5), blob.size);
  }
  return out;
}

/**
 * Brings a book back from Reserve Storage without opening it, so a shelf can be made ready for a
 * journey. Returns false when there is nothing to fetch it from.
 */
export async function restoreBook(id: string, onProgress?: (f: number) => void): Promise<boolean> {
  const blob = await bookFile(id, onProgress);
  return !!blob;
}

let localVersion = 0;
onLocalChange(() => { localVersion++; setDirty(true); });
let running: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    do { again = false; await runOnce(); } while (again);
  })().finally(() => { running = null; });
  return running;
}

async function runOnce() {
  if (!isConnected()) { set({ status: "off" }); return; }
  if (!navigator.onLine) { set({ status: "offline" }); return; }
  if (!hasToken()) { set({ status: "paused" }); if (autoResume()) resumeOnNextTap(() => void syncNow()); return; }
  set({ status: "syncing", error: null });
  try {
    await flush();
    set({ detail: "Drive" });
    await driveSync();
    set({ status: "synced", at: Date.now(), detail: "" });
  } catch (e) {
    if (e instanceof AuthNeeded) { set({ status: "paused", detail: "" }); if (autoResume()) resumeOnNextTap(() => void syncNow()); return; }
    if (!navigator.onLine) { set({ status: "offline", detail: "" }); return; }
    console.error(e);
    set({ status: "error", error: (e as Error).message?.slice(0, 300) ?? "Sync failed", detail: "" });
  }
}

export const autoResume = () => { try { return localStorage.getItem("lib:autoResume") !== "0"; } catch { return true; } };
export const setAutoResume = (v: boolean) => { try { localStorage.setItem("lib:autoResume", v ? "1" : "0"); } catch {} };

let started = false;
export function startSync() {
  if (started) return;
  started = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  onLocalChange(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), 2500);
  });
  window.addEventListener("online", () => void syncNow());
  window.addEventListener("offline", () => set({ status: "offline" }));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void syncNow(); });
  setInterval(() => { if (document.visibilityState === "visible") void syncNow(); }, 60_000);
  void syncNow();
}
