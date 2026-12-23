import { bookDoc } from "./actions";
import { epubPages } from "./books/epub";
import { openPdf, pageText } from "./books/pdf";
import { ask, type AskOptions } from "./gemini";
import { pageAtWord } from "./lima";
import { newId, type Book, type DailyPick, type LectureTurn } from "./model";
import { stintsOf } from "./daily";
import { logReading, saveProgress } from "./reading";
import { all, create, put } from "./store";
import { bookFile } from "./sync";

// The Lecture Room. When you could not read the day's pages — the book is heavy going, or the day
// got away from you — Lima takes you through them instead, a part at a time, and you can stop her
// to ask anything.

const VOICE = `You are Lima, the assistant in a private library, teaching one person through a
reading they did not manage themselves. Teach only from the passage given; never bring in anything
it does not contain, and never invent a quotation or a page. Speak plainly and warmly, as a good
tutor does, in short paragraphs. No preamble, no sign-off, no headings. End each part with one
short question that invites them to think — never a quiz, and never more than one.`;

const MAX_SOURCE = 14_000;

/** The words of a stretch of a book, for a lecture or anything else that needs the text itself. */
export async function textForRange(book: Book, from: number, to: number): Promise<string> {
  if (book.format === "paper") throw new Error("This is a paper book, so there is nothing here to read from.");

  if (book.format === "epub") {
    const doc = await bookDoc(book.id);
    if (!doc) throw new Error("This book's text isn't on this device yet. Open it once and try again.");
    const count = (s: string) => s.match(/\S+/g)?.length ?? 0;
    const totalWords = doc.chapters.reduce((n, c) => n + c.paras.reduce((m, p) => m + count(p), 0), 0);
    const totalPages = book.pages ?? epubPages(totalWords);
    const out: string[] = [];
    let before = 0;
    for (const ch of doc.chapters) {
      for (const p of ch.paras) {
        const page = pageAtWord(before, totalWords, totalPages);
        if (page >= from && page <= to) out.push(p);
        before += count(p);
        if (page > to) break;
      }
    }
    return out.join("\n\n").slice(0, MAX_SOURCE);
  }

  const blob = await bookFile(book.id);
  if (!blob) throw new Error("This book's file isn't on this device, and Drive isn't reachable.");
  const { pdf, close } = await openPdf(await blob.arrayBuffer());
  try {
    const parts: string[] = [];
    let length = 0;
    for (let n = Math.max(1, from); n <= Math.min(to, pdf.numPages); n++) {
      const t = (await pageText(pdf, n)).replace(/\s+/g, " ").trim();
      if (!t) continue;
      const piece = `[page ${n}]\n${t}`;
      parts.push(piece);
      length += piece.length + 2;
      if (length > MAX_SOURCE) break;
    }
    return parts.join("\n\n").slice(0, MAX_SOURCE);
  } finally { void close(); }
}

/** How many parts a reading of this size deserves. Short enough to follow, long enough to be worth it. */
export function partsFor(text: string): number {
  const words = text.match(/\S+/g)?.length ?? 0;
  return Math.max(2, Math.min(8, Math.round(words / 450)));
}

export const turnsFor = (pickId: string): LectureTurn[] =>
  all("lectures").filter(t => t.pickId === pickId).sort((a, b) => a.at - b.at);

export function addTurn(pickId: string, bookId: string, role: "lima" | "me", text: string, answer = false): LectureTurn {
  const turn: LectureTurn = { id: newId(), pickId, bookId, role, text, at: Date.now(), ...(answer ? { answer: true } : {}) };
  create("lectures", turn);
  return turn;
}

/**
 * How many parts of the reading Lima has actually taught, which is what tells her where she is.
 * Answering a question is not teaching a part: otherwise asking three things would walk the
 * lecture to its end with most of the reading still untouched.
 */
export const partsGiven = (turns: LectureTurn[]) => turns.filter(t => t.role === "lima" && !t.answer).length;

/**
 * How much of the lecture goes back to Lima each time. The opening is always kept, because it is
 * where she said what the reading covers; after that, the most recent exchanges. Sending the whole
 * thing would grow without end — a lecture with a dozen questions in it would eventually be more
 * transcript than reading.
 */
export function transcriptForPrompt(turns: LectureTurn[], keep = 6): LectureTurn[] {
  if (turns.length <= keep + 1) return turns;
  const opening = turns.find(t => t.role === "lima" && !t.answer);
  const recent = turns.slice(-keep);
  return opening && !recent.includes(opening) ? [opening, ...recent] : recent;
}

/**
 * The next thing Lima says: the opening, the next part, or an answer to something you asked.
 * The lecture so far goes with it, so she carries on rather than starting again.
 */
export function lecturePrompt(book: Book, pick: DailyPick, source: string, turns: LectureTurn[], question?: string): string {
  const given = partsGiven(turns);
  const total = partsFor(source);
  const range = describeDay(pick);
  const shown = transcriptForPrompt(turns);
  const so_far = shown.length
    ? `\n\nThe lecture so far${shown.length < turns.length ? " (the opening, and where you are now)" : ""}:\n\n`
      + shown.map(t => `${t.role === "lima" ? "You" : "They"}: ${t.text}`).join("\n\n")
    : "";

  const what = question
    ? `They have stopped you to ask: ${question}\n\nAnswer it from the reading, briefly, then offer to carry on.`
    : given === 0
      ? `Begin. Say in a sentence what this reading covers, then teach the first part of about ${total}.`
      : given + 1 >= total
        ? `Give the last part, then draw the reading together in a few sentences. Say plainly that this is the end of today's reading, and ask nothing further.`
        : `Teach part ${given + 1} of about ${total}, carrying straight on from where you stopped.`;

  return `Today's reading is ${range}${dayBooks(pick).length > 1 ? "" : ` of ${book.title}${book.author ? ` by ${book.author}` : ""}`}.\n\n` +
    `The reading itself:\n\n${source}${so_far}\n\n${what}`;
}

export const lectureAsk = (prompt: string, o: AskOptions = {}) => ask(prompt, { system: VOICE, maxTokens: 1100, ...o });

/**
 * How to name a day in a sentence: its parts by name where it has them, its pages where it has not.
 * A lecture that announces "pages 1 to 24" when the day is two named chapters is describing the
 * old kind of day.
 */
export function describeDay(pick: DailyPick): string {
  const stints = stintsOf(pick);
  const named = stints.filter(s => s.title).map(s => `“${s.title}” (pages ${s.from} to ${s.to})`);
  if (named.length === stints.length && named.length) {
    return named.length === 1 ? named[0] : `${named.slice(0, -1).join(", ")} and then ${named[named.length - 1]}`;
  }
  const first = stints[0], last = stints[stints.length - 1];
  return first.from === last.to ? `page ${first.from}` : `pages ${first.from} to ${last.to}`;
}

/** Every book a day touches, first one first. */
const dayBooks = (pick: DailyPick) => [...new Set(stintsOf(pick).map(s => s.bookId))];

/**
 * The words of everything the day asked for, not just its first stretch. A day can hold several
 * parts, of more than one book; a lecture that taught only the first of them would quietly leave
 * out most of what you came in to be taught.
 */
export async function textForDay(pick: DailyPick, books: Book[]): Promise<string> {
  const stints = stintsOf(pick);
  const share = Math.floor(MAX_SOURCE / Math.max(1, stints.length));
  const out: string[] = [];
  for (const st of stints) {
    const b = books.find(x => x.id === st.bookId);
    if (!b) continue;
    const text = await textForRange(b, st.from, st.to);
    if (!text.trim()) continue;
    const head = stints.length > 1
      ? `${st.title ? `${st.title} — ` : ""}${b.title}, pages ${st.from}–${st.to}:\n`
      : "";
    out.push(head + text.slice(0, share));
  }
  return out.join("\n\n");
}

/**
 * Closing the lecture: the day's reading counts as read, because it was. Your place moves to the
 * end of each book it covered, so tomorrow's reading carries on from there.
 */
export function finishLecture(pick: DailyPick, books: Book[] | Book) {
  put("daily", pick.id, { lecturedAt: Date.now() });
  const list = Array.isArray(books) ? books : [books];
  for (const st of stintsOf(pick)) {
    const book = list.find(b => b.id === st.bookId);
    if (!book) continue;
    logReading(book.id, 0, st.to - st.from + 1);
    saveProgress(book.id, book.pages ? Math.min(book.pages, st.to + 1) : st.to + 1);
  }
}
