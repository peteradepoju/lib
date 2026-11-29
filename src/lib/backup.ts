import { mergeData, type DataSet } from "./crdt";
import { download } from "./download";
import { idb } from "./idb";
import { colorName, type Book, type Highlight } from "./model";
import { all, applyRemote, flush, snapshot } from "./store";

// Taking the library out, and putting one back in.
//
// A backup is the catalogue, not the books: what you have, where you are in each, everything you
// marked, and what you have set. The books themselves live in your Drive, which is the backup of
// those. A catalogue is small enough to keep anywhere; forty books are not.

export const BACKUP_VERSION = 1;

export interface Backup {
  app: "lib";
  v: number;
  at: string;
  counts: Record<string, number>;
  data: DataSet;
}

export function makeBackup(): Backup {
  const data = snapshot();
  const counts: Record<string, number> = {};
  for (const [name, records] of Object.entries(data)) {
    counts[name] = Object.values(records).filter(r => !r.f.deleted).length;
  }
  return { app: "lib", v: BACKUP_VERSION, at: new Date().toISOString(), counts, data };
}

export class BackupError extends Error {}

/** Checks a file really is one of ours before anything is let in. */
export function readBackup(text: string): Backup {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new BackupError("That file isn't a backup lib can read."); }
  const b = parsed as Partial<Backup>;
  if (!b || b.app !== "lib" || typeof b.data !== "object" || !b.data) {
    throw new BackupError("That file isn't a lib backup. It should be one this Office wrote.");
  }
  if (typeof b.v !== "number" || b.v > BACKUP_VERSION) {
    throw new BackupError("That backup was written by a newer lib than this one. Update first, then bring it in.");
  }
  return { app: "lib", v: b.v, at: b.at ?? "", counts: b.counts ?? {}, data: b.data };
}

/**
 * Brings a backup in. It is merged rather than dropped on top: every field carries the time it was
 * written, so bringing in an older copy restores what is missing without undoing anything newer.
 * Nothing you have is lost by importing.
 */
export async function restoreBackup(backup: Backup): Promise<number> {
  const changed = applyRemote(backup.data);
  await flush();
  return changed;
}

export const backupName = () => `lib backup ${new Date().toISOString().slice(0, 10)}.json`;

export function exportBackup() {
  const b = makeBackup();
  download(new Blob([JSON.stringify(b, null, 2)], { type: "application/json" }), backupName());
  return b;
}

/** Everything you have marked, as something you could read or keep: one book after another. */
export function highlightsAsMarkdown(books: Book[], highlights: Highlight[]): string {
  const byBook = new Map<string, Highlight[]>();
  for (const h of highlights) byBook.set(h.bookId, [...(byBook.get(h.bookId) ?? []), h]);
  const lines = [`# My highlights`, "", `_${highlights.length} from ${byBook.size} book${byBook.size === 1 ? "" : "s"}, taken out of lib on ${new Date().toLocaleDateString()}_`, ""];

  for (const book of books) {
    const mine = byBook.get(book.id);
    if (!mine?.length) continue;
    lines.push(`## ${book.title}${book.author ? ` — ${book.author}` : ""}`, "");
    for (const h of [...mine].sort((a, b) => a.page - b.page || a.at - b.at)) {
      lines.push(`> ${h.text.replace(/\n+/g, " ").trim()}`, "");
      if (h.note) lines.push(`**Note:** ${h.note}`, "");
      lines.push(`— page ${h.page} · ${colorName(h.color).toLowerCase()}`, "");
    }
  }
  return lines.join("\n");
}

export function exportHighlights(books: Book[], highlights: Highlight[]) {
  const md = highlightsAsMarkdown(books, highlights);
  download(new Blob([md], { type: "text/markdown" }), `lib highlights ${new Date().toISOString().slice(0, 10)}.md`);
}

/** The catalogue as a table, for a spreadsheet. */
export function booksAsCsv(books: Book[]): string {
  const cell = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const date = (n?: number) => (n ? new Date(n).toISOString().slice(0, 10) : "");
  const head = ["Title", "Author", "Format", "Shelf", "Pages", "On page", "Rating", "Tags", "Added", "Started", "Finished", "Review"];
  const rows = books.map(b => [
    b.title, b.author, b.format, b.shelf, b.pages ?? "", b.page, b.rating ?? "",
    b.tags.join("; "), date(b.addedAt), date(b.startedAt), date(b.finishedAt), b.review ?? "",
  ]);
  return [head, ...rows].map(r => r.map(cell).join(",")).join("\n");
}

export function exportCatalogue(books: Book[]) {
  download(new Blob([booksAsCsv(books)], { type: "text/csv" }), `lib catalogue ${new Date().toISOString().slice(0, 10)}.csv`);
}

/** What this device is holding, so the Office can say what clearing it would free. */
export async function whatIsHere(): Promise<{ books: number; files: number; indexes: number; bytes: number }> {
  const keys = await idb.keys().catch(() => [] as IDBValidKey[]);
  const blobs = await idb.blobKeys().catch(() => [] as IDBValidKey[]);
  let bytes = 0;
  for (const k of blobs) {
    if (typeof k !== "string") continue;
    const b = await idb.getBlob(k).catch(() => undefined);
    if (b) bytes += b.size;
  }
  return {
    books: all("books").length,
    files: blobs.length,
    indexes: keys.filter(k => typeof k === "string" && k.startsWith("idx:")).length,
    bytes,
  };
}

/**
 * Clears this device and nothing else. What is in your Drive stays there, so signing in again
 * brings the library back — which is the whole point of it living there.
 */
export async function forgetThisDevice() {
  await idb.clear();
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("lib:")) localStorage.removeItem(k);
  } catch { /* no storage */ }
}

/** Merging two data sets, used by the tests to show a restore never takes anything away. */
export const mergeForTest = mergeData;
