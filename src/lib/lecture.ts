import { bookDoc } from "./actions";
import { epubPages } from "./books/epub";
import { openPdf, pageText } from "./books/pdf";
import { ask, type AskOptions } from "./gemini";
import { pageAtWord } from "./lima";
import { newId, type Book, type DailyPick, type LectureTurn } from "./model";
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
  const range = pick.from === pick.to ? `page ${pick.from}` : `pages ${pick.from} to ${pick.to}`;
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

  return `Today's reading is ${range} of ${book.title}${book.author ? ` by ${book.author}` : ""}.\n\n` +
    `The reading itself:\n\n${source}${so_far}\n\n${what}`;
}

export const lectureAsk = (prompt: string, o: AskOptions = {}) => ask(prompt, { system: VOICE, maxTokens: 1100, ...o });

/**
 * Closing the lecture: the day's reading counts as read, because it was. Your place moves to the
 * end of it, so tomorrow's pages carry on from there.
 */
export function finishLecture(pick: DailyPick, book: Book) {
  put("daily", pick.id, { lecturedAt: Date.now() });
  const pages = pick.to - pick.from + 1;
  logReading(book.id, 0, pages);
  if (book.pages) saveProgress(book.id, Math.min(book.pages, pick.to + 1));
  else saveProgress(book.id, pick.to + 1);
}
