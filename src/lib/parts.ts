import { ask, type AskOptions } from "./gemini";
import type { Book, BookPart } from "./model";
import { allIndexes, type Passage } from "./search-index";
import { all, create, getAny, put, remove } from "./store";

/**
 * Where a book divides.
 *
 * A day's reading used to be a page count, which is the one thing a book knows nothing about: ten
 * pages can stop in the middle of a sentence, and the next day starts there. These are the places
 * the book itself stops — a chapter, a section, one movement of an argument — found once per book
 * and then used offline, so the day's reading can end somewhere worth ending.
 */

/** About how long a page takes, which is all the arithmetic a reading plan needs. */
export const MINUTES_PER_PAGE = 2;

export const partMinutes = (p: Pick<BookPart, "from" | "to">) => (p.to - p.from + 1) * MINUTES_PER_PAGE;

/** A part shorter than this is not worth stopping for, so it is folded into the one before it. */
const MIN_PAGES = 2;

export class PartsError extends Error {}

/**
 * The parts of a reflowable book, taken from its own chapter names — no asking required, because
 * the book already said where it divides.
 *
 * Returns nothing when the book has no usable chapter names, or only one: a single part spanning a
 * whole book is the same as having no parts at all, and worse, because it looks like an answer.
 */
export function partsFromLabels(bookId: string, passages: Passage[], lastPage: number): BookPart[] {
  const runs: { title: string; from: number; to: number }[] = [];
  for (const p of passages) {
    const title = p.label?.trim();
    if (!title) return [];
    const last = runs[runs.length - 1];
    if (last && last.title === title) last.to = Math.max(last.to, p.page);
    else runs.push({ title, from: p.page, to: p.page });
  }
  if (runs.length < 2) return [];
  return tidy(bookId, close(runs, lastPage));
}

/**
 * Gives each run the pages up to the start of the next one, and the last run the rest of the book.
 *
 * The last run is the one that matters. A passage only knows the page it starts on, so without
 * this the final chapter would end on its own first page — one page long, short enough for `tidy`
 * to fold it into the chapter before, and the end of every book would quietly disappear.
 */
function close(runs: { title: string; from: number; to: number }[], lastPage: number) {
  for (let i = 0; i < runs.length - 1; i++) runs[i].to = Math.max(runs[i].from, runs[i + 1].from - 1);
  const end = runs[runs.length - 1];
  end.to = Math.max(end.to, lastPage);
  return runs;
}

/**
 * Folds away the slivers — a two-page front-matter "chapter", a stray heading — and numbers what
 * is left. A part that is too short to read on its own belongs to the part before it.
 */
function tidy(bookId: string, runs: { title: string; from: number; to: number }[]): BookPart[] {
  const kept: { title: string; from: number; to: number }[] = [];
  let carry = 0;
  for (const r of runs) {
    const last = kept[kept.length - 1];
    if (r.to - r.from + 1 < MIN_PAGES) {
      // A sliver belongs to its neighbour: the one before it where there is one, and otherwise the
      // one after — which is what front matter is, a title page with nothing yet to join.
      if (last) { last.to = r.to; continue; }
      carry = r.from;
      continue;
    }
    kept.push({ ...r, from: carry || r.from });
    carry = 0;
  }
  return kept.map((r, n) => ({ id: `${bookId}:${n}`, bookId, n, from: r.from, to: r.to, title: r.title }));
}

/**
 * The lines Lima sends back, as "page — title". Parsed forgivingly: a model asked for a list will
 * sometimes number it, bullet it, or wrap it in a sentence, and none of that is worth failing over.
 */
export function parsePartLines(bookId: string, text: string, lastPage: number): BookPart[] {
  const runs: { title: string; from: number; to: number }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
    const m = /^(?:p(?:age)?\.?\s*)?(\d{1,5})\s*(?:[—–\-:|]|\s)\s*(.+)$/i.exec(line);
    if (!m) continue;
    const from = Number(m[1]);
    const title = m[2].replace(/\s+/g, " ").replace(/^["“']|["”']$/g, "").trim();
    if (!Number.isFinite(from) || from < 1 || from > lastPage || !title) continue;
    // Pages must climb. A repeat or a step backwards is a mis-read line, not a new part.
    if (runs.length && from <= runs[runs.length - 1].from) continue;
    runs.push({ title, from, to: lastPage });
  }
  if (runs.length < 2) return [];
  return tidy(bookId, close(runs, lastPage));
}

/** How many parts to ask for: enough that one is a sitting, few enough to stay a map. */
const wantParts = (pages: number) => Math.max(4, Math.min(60, Math.round(pages / 12)));

/**
 * Asks Lima where a book divides. She is given the openings of passages taken right through it —
 * the same sampling the contents list uses — and answers with a page and a title per part.
 */
export async function findPartsWithLima(book: Book, passages: Passage[], o: AskOptions = {}): Promise<BookPart[]> {
  const lastPage = book.pages || passages[passages.length - 1]?.page || 0;
  if (!lastPage) throw new PartsError("This book has no pages to divide.");
  const want = wantParts(lastPage);
  const step = Math.max(1, Math.floor(passages.length / Math.min(passages.length, want * 3)));
  const sample = passages.filter((_, i) => i % step === 0).slice(0, want * 3);
  const context = sample
    .map(p => `Page ${p.page}${p.label ? ` (${p.label})` : ""}: ${p.text.slice(0, 400)}`)
    .join("\n\n");

  const text = await ask(
    `These are openings of passages taken in order through "${book.title}"${book.author ? ` by ${book.author}` : ""}, ` +
    `which runs to page ${lastPage}.\n\n${context}\n\n` +
    `Divide the book into the stretches a reader would want to stop at: a chapter, a section, one ` +
    `complete step of the argument or one episode of the story. A reader stopping at the end of a ` +
    `part should feel something has been finished, not interrupted.\n\n` +
    `Give about ${want} parts, in order. One per line, as:\n` +
    `<page the part starts on> — <what it covers, at most eight words>\n\n` +
    `Only pages between 1 and ${lastPage}. Each page must be larger than the one before. ` +
    `No preamble, no numbering, no blank lines, nothing but those lines.`,
    { system: "You map books into readable parts. You answer only in the exact line format asked for.", maxTokens: 1600, ...o },
  );

  const parts = parsePartLines(book.id, text, lastPage);
  if (!parts.length) throw new PartsError("Lima couldn't make sense of how this book divides. You can still read it by page count.");
  return parts;
}

/**
 * The parts of a book: its own chapter names where it has them, Lima's reading of it where it does
 * not. Needs the book to have been indexed first — that is where the text comes from.
 */
export async function findParts(book: Book, o: AskOptions = {}): Promise<BookPart[]> {
  if (book.format === "paper") throw new PartsError("A paper book has no text here to divide. Read it by page count.");
  const index = (await allIndexes([book.id]))[0];
  if (!index) throw new PartsError("Lima hasn't read this book yet. Let her read it first, then she can map it.");

  const own = partsFromLabels(book.id, index.passages, book.pages ?? 0);
  // Chapters that are each a long sitting are a map already; one enormous chapter is not.
  if (own.length >= 3 && own.every(p => partMinutes(p) <= 120)) return own;
  return findPartsWithLima(book, index.passages, o);
}

/**
 * Finds a book's parts and keeps them.
 *
 * Ids are `${bookId}:${n}`, so mapping a book again writes over its old parts rather than laying a
 * second set beside them. Any left over from a longer previous map are deleted, not abandoned — a
 * stale part twenty chapters past the end of the new map would otherwise sit in the plan for ever.
 */
export async function mapBook(book: Book, o: AskOptions = {}): Promise<BookPart[]> {
  const found = await findParts(book, o);
  const had = all("parts").filter(p => p.bookId === book.id);
  for (const p of found) {
    if (getAny("parts", p.id)) put("parts", p.id, { ...p, deleted: false });
    else create("parts", p);
  }
  for (const old of had) if (old.n >= found.length) remove("parts", old.id);
  return found;
}

/** Whether a book has been mapped, and into how many parts. */
export const partCountOf = (parts: BookPart[], bookId: string) => parts.filter(p => p.bookId === bookId).length;
