import { bookDoc } from "./actions";
import { epubPages } from "./books/epub";
import { openPdf, pageText } from "./books/pdf";
import { ask, type AskOptions } from "./gemini";
import type { Book } from "./model";
import {
  allIndexes, buildIndex, isIndexed, saveIndex, searchIndexes, snippet,
  type Hit, type Passage,
} from "./search-index";
import { bookFile } from "./sync";

// Lima, the library assistant. What she is asked, and what she is given to answer from.

const VOICE = `You are Lima, the assistant in a private library of one person's own books.
Answer from the passages you are given, not from general knowledge, and say so plainly when they
do not contain the answer. Quote sparingly and always say which book and page a quotation came
from. Write in clear British English, in short paragraphs, with no preamble and no sign-off. Never
invent a page number, a quotation or a book that was not given to you.`;

const reference = (b: Pick<Book, "title" | "author">) => `${b.title}${b.author ? ` by ${b.author}` : ""}`;

// ── Building what Lima reads from ──────────────────────────────────────────

/** How much of a book goes in one passage. Long enough to hold an argument, short enough to aim at. */
const PDF_PAGES_PER_PASSAGE = 1;
const TEXT_WORDS_PER_PASSAGE = 320;

const countWords = (s: string) => s.match(/\S+/g)?.length ?? 0;

/**
 * The page a word offset falls on, worked out exactly as the reader works it out. A reflowable
 * book has no pages of its own, so both have to agree on the same invented ones — otherwise Lima
 * cites page 8 and the link opens page 9, drifting further the deeper into the book you go.
 */
export const pageAtWord = (wordsBefore: number, totalWords: number, totalPages: number) =>
  Math.max(1, Math.min(totalPages, Math.round((wordsBefore / Math.max(1, totalWords)) * totalPages) + 1));

/**
 * Breaks a reflowable book into passages, keeping the chapter each came from and giving each the
 * page the reader would show for it.
 */
export function passagesFromChapters(chapters: { title: string; paras: string[] }[], wordsPer = TEXT_WORDS_PER_PASSAGE): Passage[] {
  const totalWords = chapters.reduce((n, c) => n + c.paras.reduce((m, p) => m + countWords(p), 0), 0);
  const totalPages = epubPages(totalWords);
  const out: Passage[] = [];
  let before = 0;

  for (const ch of chapters) {
    let buf: string[] = [], words = 0, startedAt = before;
    const flush = () => {
      if (!buf.length) return;
      out.push({ page: pageAtWord(startedAt, totalWords, totalPages), text: buf.join(" "), label: ch.title });
      before = startedAt + words;
      startedAt = before;
      buf = []; words = 0;
    };
    for (const p of ch.paras) {
      buf.push(p);
      words += countWords(p);
      if (words >= wordsPer) flush();
    }
    flush();
  }
  return out;
}

export type IndexProgress = (done: number, total: number) => void;

/**
 * Reads a book once and remembers what is in it. A PDF is read a page at a time; a reflowable
 * book is already text, so it only has to be cut up. Nothing leaves the device here.
 */
export async function indexBook(book: Book, onProgress?: IndexProgress): Promise<number> {
  if (book.format === "paper") return 0;

  let passages: Passage[] = [];
  if (book.format === "epub") {
    const doc = await bookDoc(book.id);
    if (!doc) throw new Error("This book's text isn't on this device yet. Open it once and try again.");
    passages = passagesFromChapters(doc.chapters);
    onProgress?.(1, 1);
  } else {
    const blob = await bookFile(book.id);
    if (!blob) throw new Error("This book's file isn't on this device, and Drive isn't reachable.");
    const { pdf, close } = await openPdf(await blob.arrayBuffer());
    try {
      const n = pdf.numPages;
      for (let i = 1; i <= n; i += PDF_PAGES_PER_PASSAGE) {
        const text = await pageText(pdf, i);
        if (text.trim().length > 40) passages.push({ page: i, text: text.replace(/\s+/g, " ").trim() });
        onProgress?.(i, n);
      }
    } finally { void close(); }
  }

  if (!passages.length) throw new Error("There are no words in this book to remember. It may be pictures of pages, which Scanning will handle.");
  await saveIndex(buildIndex(book.id, passages));
  return passages.length;
}

export { isIndexed };

/** Which books Lima has read, and which she has not. */
export async function indexState(books: Book[]): Promise<{ indexed: string[]; missing: Book[] }> {
  const indexed: string[] = [];
  const missing: Book[] = [];
  for (const b of books) {
    if (b.format === "paper") continue;
    if (await isIndexed(b.id)) indexed.push(b.id);
    else missing.push(b);
  }
  return { indexed, missing };
}

// ── Asking ─────────────────────────────────────────────────────────────────

export interface Source { bookId: string; title: string; page: number; label?: string; snippet: string }

/** Finds what to read before answering, and turns it into something to show and something to send. */
export async function gather(books: Book[], question: string, limit = 8): Promise<{ hits: Hit[]; sources: Source[]; context: string }> {
  const indexes = await allIndexes(books.filter(b => b.format !== "paper").map(b => b.id));
  const hits = searchIndexes(indexes, question, limit);
  const byId = new Map(books.map(b => [b.id, b]));
  const words = hits.flatMap(h => h.matched);
  const sources: Source[] = hits.map(h => {
    const b = byId.get(h.bookId);
    return {
      bookId: h.bookId,
      title: b?.title ?? "A book",
      page: h.passage.page,
      label: h.passage.label,
      snippet: snippet(h.passage.text, words),
    };
  });
  const context = hits.map((h, i) => {
    const b = byId.get(h.bookId);
    return `[${i + 1}] ${b ? reference(b) : "A book"}, page ${h.passage.page}${h.passage.label ? ` (${h.passage.label})` : ""}:\n${h.passage.text}`;
  }).join("\n\n");
  return { hits, sources, context };
}

const opts = (o: AskOptions): AskOptions => ({ system: VOICE, ...o });

/** "Where did I read about…" — answered from every book on this device, with each source named. */
export async function askCatalogue(books: Book[], question: string, o: AskOptions = {}): Promise<{ answer: string; sources: Source[] }> {
  const { sources, context } = await gather(books, question);
  if (!context) {
    return { answer: "", sources: [] };
  }
  const answer = await ask(
    `Here are passages from this person's own books.\n\n${context}\n\n` +
    `Their question: ${question}\n\n` +
    `Answer it from these passages. Name the book and page for anything you draw on. If the passages do not answer it, say which of them come closest and what is missing.`,
    opts(o),
  );
  return { answer, sources };
}

/** What is on this page, in a few sentences. */
export const summarisePage = (book: Book, page: number, text: string, o: AskOptions = {}) =>
  ask(`From ${reference(book)}, page ${page}:\n\n${text.slice(0, 12_000)}\n\nSum up what this page says, in two or three sentences.`, opts(o));

/** A question about the page in front of you. */
export const askPage = (book: Book, page: number, text: string, question: string, o: AskOptions = {}) =>
  ask(`From ${reference(book)}, page ${page}:\n\n${text.slice(0, 12_000)}\n\nThe reader asks: ${question}\n\nAnswer from this page. If the page does not say, say so.`, opts(o));

/** Plain words for a passage the reader selected. */
export const explain = (book: Book, page: number, selection: string, o: AskOptions = {}) =>
  ask(`From ${reference(book)}, page ${page}, the reader has selected:\n\n“${selection.slice(0, 6000)}”\n\nExplain it plainly: what it means, and anything a reader would need to know to follow it.`, opts(o));

/** The shape of a whole book, from what Lima remembers of it. */
export async function summariseBook(book: Book, o: AskOptions = {}): Promise<string> {
  const indexes = await allIndexes([book.id]);
  const index = indexes[0];
  if (!index) throw new Error("Lima hasn't read this book yet.");
  // Spread the sample across the book rather than taking the opening, which is often front matter.
  const want = Math.min(14, index.passages.length);
  const step = Math.max(1, Math.floor(index.passages.length / want));
  const sample = index.passages.filter((_, i) => i % step === 0).slice(0, want);
  const context = sample.map(p => `Page ${p.page}${p.label ? ` (${p.label})` : ""}:\n${p.text}`).join("\n\n");
  return ask(
    `These are passages taken evenly through ${reference(book)}.\n\n${context}\n\n` +
    `Describe the book: what it is about, how it is arranged, and what its argument or story seems to be. ` +
    `Be clear that you are working from samples, and do not invent anything not in them.`,
    opts({ maxTokens: 1800, ...o }),
  );
}

/** A contents list for a book that has none of its own. */
export async function buildContents(book: Book, o: AskOptions = {}): Promise<string> {
  const index = (await allIndexes([book.id]))[0];
  if (!index) throw new Error("Lima hasn't read this book yet.");
  const want = Math.min(30, index.passages.length);
  const step = Math.max(1, Math.floor(index.passages.length / want));
  const sample = index.passages.filter((_, i) => i % step === 0).slice(0, want);
  const context = sample.map(p => `Page ${p.page}: ${p.text.slice(0, 500)}`).join("\n\n");
  return ask(
    `These are the openings of passages taken through ${reference(book)}, which has no contents page.\n\n${context}\n\n` +
    `Draw up a contents list: a line per section, each with the page it seems to start on and a short title. ` +
    `Only use the pages given. Say at the end that the pages are approximate.`,
    opts({ maxTokens: 1400, ...o }),
  );
}

/** What to read next, from these shelves. */
export function suggestNext(books: Book[], o: AskOptions = {}): Promise<string> {
  const lines = books.map(b => {
    const where = b.shelf === "finished" ? "finished" : b.shelf === "reserve" ? "in reserve" : "being read";
    const progress = b.pages && b.page > 1 ? `, on page ${b.page} of ${b.pages}` : "";
    const rating = b.rating ? `, rated ${b.rating}/5` : "";
    return `- ${reference(b)} (${where}${progress}${rating})${b.tags.length ? ` [${b.tags.join(", ")}]` : ""}`;
  }).join("\n");
  return ask(
    `This is everything on one person's shelves.\n\n${lines}\n\n` +
    `Suggest what they might read next from these books, and why — two or three of them, briefly. ` +
    `Take notice of what they have part-read and what they rated well. Then, separately and clearly marked, ` +
    `name two or three books they do not have that would sit well beside these.`,
    opts({ maxTokens: 1200, ...o }),
  );
}
