import { idb } from "./idb";
import { localDay, newId, type Book, type Format, type Section, type Shelf } from "./model";
import { all, create, get, put, remove } from "./store";
import { addBookFile, safeName } from "./sync";
import { trashFile, renameFile } from "./drive";
import { hasToken } from "./google";
import { epubPages, EpubError, parseEpub, type Chapter, type BookLook } from "./books/epub";
import { openPdf, readMeta, renderCover } from "./books/pdf";

// Adding, arranging and removing what is on the shelves.

const MAX_FILE = 200 * 1024 * 1024;

/** An EPUB's text, kept beside the catalogue so the reader and Lima never re-parse the file. */
export interface BookDoc { id: string; chapters: Chapter[]; look: BookLook }
export const bookDoc = (id: string) => idb.get<BookDoc>(`doc:${id}`);

export class ImportError extends Error {}

/** A small JPEG data URL from a cover image inside the book. */
async function shrinkCover(img: Blob, height = 320): Promise<string | undefined> {
  try {
    const bmp = await createImageBitmap(img);
    const w = Math.max(1, Math.round((bmp.width / bmp.height) * height));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = height;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, height);
    bmp.close();
    return canvas.toDataURL("image/jpeg", 0.78);
  } catch { return undefined; }
}

/** A new book goes to the front of its shelf. */
const frontPosition = () => Math.min(0, ...all("books").map(b => b.position)) - 1;

export interface ImportStep { (label: string, progress?: number): void }

/**
 * Adds a PDF or EPUB. The file is on the device before anything else happens, so a book added
 * on a train is readable at once and reaches Drive when there is a connection.
 */
export async function importBook(file: File, sectionId: string | undefined, step: ImportStep = () => {}): Promise<Book> {
  const name = file.name;
  const ext = name.toLowerCase().split(".").pop();
  const format: Format | null = ext === "pdf" ? "pdf" : ext === "epub" ? "epub" : null;
  if (!format) throw new ImportError("lib reads PDF and EPUB files. The Workshop will convert others.");
  if (file.size > MAX_FILE) throw new ImportError(`That file is ${(file.size / 1048576).toFixed(0)} MB. The limit is ${MAX_FILE / 1048576} MB.`);

  step("Reading the book…");
  const buf = await file.arrayBuffer();
  const id = newId();
  let title = "", author = "", pages: number | undefined, cover: string | undefined, look: BookLook | undefined;
  let doc: BookDoc | undefined;

  if (format === "pdf") {
    let opened;
    try { opened = await openPdf(buf); }
    catch { throw new ImportError("lib couldn't open this PDF. It may be damaged, or protected with a password."); }
    try {
      const meta = await readMeta(opened.pdf, name);
      title = meta.title; author = meta.author; pages = meta.pages;
      step("Drawing the cover…");
      cover = await renderCover(opened.pdf);
    } finally { void opened.close(); }
  } else {
    let parsed;
    try { parsed = parseEpub(buf); }
    catch (e) {
      throw new ImportError(e instanceof EpubError && e.message === "no_text"
        ? "lib couldn't find the text in this EPUB. It may be protected (DRM)."
        : "lib couldn't open this EPUB. It may be damaged or protected (DRM).");
    }
    title = parsed.title; author = parsed.author;
    pages = epubPages(parsed.words);
    look = parsed.look;
    doc = { id, chapters: parsed.chapters, look: parsed.look };
    if (parsed.cover) { step("Drawing the cover…"); cover = await shrinkCover(parsed.cover); }
  }

  if (!title) title = name.replace(/\.(pdf|epub)$/i, "").replace(/[_-]+/g, " ").trim() || "Untitled";

  step(hasToken() ? "Saving to your Drive…" : "Saving on this device…");
  if (doc) await idb.set(`doc:${id}`, doc);
  let driveId: string | undefined;
  try {
    driveId = await addBookFile(id, file, title, format, f => step("Saving to your Drive…", f));
  } catch (e) {
    // The file is already on the device at this point. With no book to go with it, it would sit
    // there taking up room and never be shown, so it goes back out.
    await idb.delBlob(`file:${id}`).catch(() => {});
    await idb.del(`doc:${id}`).catch(() => {});
    throw new ImportError(`"${title}" couldn't be saved to your Drive. ${(e as Error).message ?? ""}`.trim());
  }

  const book: Book = {
    id, title, author, format,
    ...(driveId ? { driveId } : {}),
    size: file.size,
    ...(pages ? { pages } : {}),
    ...(cover ? { cover } : {}),
    ...(sectionId ? { sectionId } : {}),
    ...(look && (look.bg || look.fg) ? { look } : {}),
    shelf: "active" as Shelf,
    position: frontPosition(),
    page: 1,
    bookmarks: [],
    tags: [],
    addedAt: Date.now(),
  };
  create("books", book);
  return book;
}

/** A book you own on paper: no file, tracked by page number. */
export function addPaperBook(input: { title: string; author?: string; pages?: number; sectionId?: string }): Book {
  const book: Book = {
    id: newId(),
    title: input.title.trim(),
    author: (input.author ?? "").trim(),
    format: "paper",
    ...(input.pages ? { pages: input.pages } : {}),
    ...(input.sectionId ? { sectionId: input.sectionId } : {}),
    shelf: "active",
    position: frontPosition(),
    page: 1,
    bookmarks: [],
    tags: [],
    addedAt: Date.now(),
  };
  create("books", book);
  return book;
}

export function updateBook(id: string, patch: Partial<Book>) {
  const before = get("books", id);
  if (!before) return;
  const next = { ...patch };
  // Moving to Finished records when, and moving back clears it. 0 rather than undefined: see put().
  if (patch.shelf === "finished" && before.shelf !== "finished") next.finishedAt = Date.now();
  if (patch.shelf && patch.shelf !== "finished" && before.shelf === "finished") next.finishedAt = 0;
  put("books", id, next);
}

export function moveToShelf(id: string, shelf: Shelf) { updateBook(id, { shelf }); }

/** Removes a book from the library. The file in Drive goes too, unless you keep it. */
export async function removeBook(id: string, alsoTrashFile: boolean) {
  const b = get("books", id);
  if (!b) return;
  await idb.delBlob(`file:${id}`).catch(() => {});
  await idb.del(`doc:${id}`).catch(() => {});
  if (alsoTrashFile && b.driveId && hasToken()) await trashFile(b.driveId).catch(() => {});
  remove("books", id);
}

/** Renaming a book renames its file in Drive too, so the folder stays readable by hand. */
export async function renameBook(id: string, title: string) {
  const b = get("books", id);
  const clean = title.trim();
  if (!b || !clean || clean === b.title) return;
  put("books", id, { title: clean });
  if (b.driveId && b.format !== "paper" && hasToken()) {
    await renameFile(b.driveId, `${safeName(clean)}.${b.format === "scan" ? "pdf" : b.format}`).catch(() => {});
  }
}

// ── Sections ───────────────────────────────────────────────────────────────

export function addSection(name: string, parentId?: string): Section | null {
  const clean = name.trim().slice(0, 80);
  if (!clean) return null;
  const siblings = all("sections").filter(s => s.parentId === parentId);
  const section: Section = {
    id: newId(), name: clean,
    ...(parentId ? { parentId } : {}),
    position: Math.max(0, ...siblings.map(s => s.position)) + 1,
  };
  create("sections", section);
  return section;
}

export function renameSection(id: string, name: string) {
  const clean = name.trim().slice(0, 80);
  if (clean) put("sections", id, { name: clean });
}

/** Deleting a section keeps its books: they move up to its parent, or become unshelved. */
export function removeSection(id: string) {
  const s = get("sections", id);
  if (!s) return;
  // "" rather than undefined, so the move actually travels between devices: see put().
  for (const child of all("sections")) if (child.parentId === id) put("sections", child.id, { parentId: s.parentId ?? "" });
  for (const b of all("books")) if (b.sectionId === id) put("books", b.id, { sectionId: s.parentId ?? "" });
  remove("sections", id);
}

/** A section's own id plus every section inside it, so a shelf can show everything below it. */
export function sectionTree(id: string): Set<string> {
  const out = new Set([id]);
  const sections = all("sections");
  for (let added = true; added;) {
    added = false;
    for (const s of sections) if (s.parentId && out.has(s.parentId) && !out.has(s.id)) { out.add(s.id); added = true; }
  }
  return out;
}

/** Sections as a flat list in display order, each with how deep it sits. */
export function sectionsInOrder(): { section: Section; depth: number }[] {
  const byParent = new Map<string | undefined, Section[]>();
  for (const s of all("sections")) {
    const k = s.parentId || undefined; // a cleared parent is "", which means top level
    byParent.set(k, [...(byParent.get(k) ?? []), s]);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const out: { section: Section; depth: number }[] = [];
  const walk = (parentId: string | undefined, depth: number) => {
    for (const s of byParent.get(parentId) ?? []) {
      if (out.some(x => x.section.id === s.id)) continue; // a cycle from a bad merge can't hang the page
      out.push({ section: s, depth });
      if (depth < 6) walk(s.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/** How far through a book you are, 0 to 1. */
export const progressOf = (b: Book) => (b.pages && (b.lastReadAt || b.page > 1) ? Math.min(1, Math.max(0, b.page / b.pages)) : 0);

/** Books finished this calendar year, against the Office's goal. */
export function finishedThisYear(): number {
  const year = new Date().getFullYear();
  return all("books").filter(b => b.finishedAt && new Date(b.finishedAt).getFullYear() === year).length;
}

export { localDay };
