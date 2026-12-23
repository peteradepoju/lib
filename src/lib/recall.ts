import { stintsOf } from "./daily";
import { ask, type AskOptions } from "./gemini";
import { textForRange } from "./lecture";
import type { Book, DailyPick, LectureTurn } from "./model";
import { put } from "./store";

/**
 * Lima asking about the day's reading.
 *
 * Reading and remembering are not the same thing, and the gap between them is where most reading
 * goes. She asks a few questions about what you have just read and takes your answers seriously —
 * this is a conversation about a book, not a test with a score.
 */

const VOICE = `You are Lima, the assistant in a private library, talking with one person about a
reading they have just finished. Ask about what the passage actually says and what they make of
it. Work only from the passage: never ask about anything it does not contain. When they answer,
respond to what they said in two or three sentences — say plainly where they have it right, add
what they missed, correct what is wrong, and be generous about a partial answer. Never score them,
never say "correct" or "incorrect", never congratulate at length. Speak plainly and warmly, in
short paragraphs. No preamble, no sign-off, no headings.`;

/** How many questions make a conversation rather than an examination. */
export const QUESTIONS = 3;

const MAX_SOURCE = 14_000;

/** The questions for a day are kept beside that day, in the same place lectures are. */
export const recallId = (day: string) => `q:${day}`;

/**
 * The words of everything the day asked you to read. Several stints, so several stretches, each
 * named so Lima can tell them apart and ask across them.
 */
export async function sourceForDay(pick: DailyPick, books: Book[]): Promise<string> {
  const stints = stintsOf(pick);
  const share = Math.floor(MAX_SOURCE / Math.max(1, stints.length));
  const parts: string[] = [];
  for (const s of stints) {
    const book = books.find(b => b.id === s.bookId);
    if (!book || book.format === "paper") continue;
    const text = await textForRange(book, s.from, s.to).catch(() => "");
    if (!text.trim()) continue;
    const head = `From ${book.title}${book.author ? ` by ${book.author}` : ""}, pages ${s.from}–${s.to}${s.title ? ` (${s.title})` : ""}:`;
    parts.push(`${head}\n${text.slice(0, share)}`);
  }
  if (!parts.length) throw new Error("There are no words here for Lima to ask about. A paper book has nothing she can read.");
  return parts.join("\n\n");
}

/** Lima's questions so far, which is how far through the conversation she is. */
export const questionsAsked = (turns: LectureTurn[]) => turns.filter(t => t.role === "lima").length;

/** Done when she has asked her questions and you have answered the last one. */
export const recallDone = (turns: LectureTurn[]) =>
  questionsAsked(turns) >= QUESTIONS && turns[turns.length - 1]?.role === "lima";

/**
 * What to send. The whole exchange goes back each time — three questions and their answers stay
 * small, and Lima needs to see what you already said so she does not ask it twice.
 */
export function recallPrompt(source: string, turns: LectureTurn[]): string {
  const asked = questionsAsked(turns);
  const so_far = turns.length
    ? `\n\nWhat has been said so far:\n\n${turns.map(t => `${t.role === "lima" ? "You" : "They"}: ${t.text}`).join("\n\n")}`
    : "";

  if (!turns.length) {
    return `This is what they have read today.\n\n${source}${so_far}\n\n` +
      `Ask your first question about it. One question, two sentences at most, and nothing before or after it.`;
  }
  const last = asked >= QUESTIONS;
  return `This is what they have read today.\n\n${source}${so_far}\n\n` +
    (last
      ? `Respond to their last answer in two or three sentences, then close: one sentence on what is worth carrying away from today's reading. Do not ask anything further.`
      : `Respond to their last answer in two or three sentences, then ask your next question about a different part of the reading. End with the question.`);
}

export const recallAsk = (prompt: string, o: AskOptions = {}) => ask(prompt, { system: VOICE, maxTokens: 900, ...o });

/** Marks the day as one Lima has asked about, so the card stops offering it. */
export function finishRecall(pick: DailyPick) {
  put("daily", pick.id, { askedAt: Date.now() });
}
