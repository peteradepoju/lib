import { localDay, type Book, type DailyPick } from "./model";

// Today's reading: a few pages from your library, chosen once a day. Pure, so the card, the
// Lecture Room and the tests all work from the same rules.

export const PAGE_CHOICES = [3, 5, 10, 20];

/**
 * A book can give you today's pages if it has a length and you are not at the end of it.
 *
 * Deliberately not "has a file in Drive": a book added before Drive was connected lives on this
 * device only, and is perfectly readable. Requiring a Drive id meant today's reading never
 * appeared at all until you signed in.
 */
const readable = (b: Book) => !!b.pages && b.pages > 0 && b.page < b.pages;

/** The day as a number, so the same day picks the same book on every device. */
const dayNumber = (day: string) => Math.floor(Date.parse(`${day}T12:00:00Z`) / 864e5);

/**
 * The books today's reading can come from, oldest first so the order is the same everywhere.
 * What you are reading comes first; only if there is none does it reach into Reserve.
 */
export function candidates(books: Book[]): Book[] {
  const byAge = (a: Book, b: Book) => a.addedAt - b.addedAt || a.id.localeCompare(b.id);
  const reading = books.filter(b => b.shelf === "active" && readable(b)).sort(byAge);
  if (reading.length) return reading;
  return books.filter(b => b.shelf === "reserve" && readable(b)).sort(byAge);
}

/**
 * Today's pages. With several books on the go it takes turns, a different one each day; with one,
 * you simply carry on in it. `skip` passes over books, for "pick another".
 */
export function pickReading(books: Book[], day: string, pagesPerDay: number, skip: string[] = []): DailyPick | null {
  const list = candidates(books);
  if (!list.length) return null;
  const pool = list.filter(b => !skip.includes(b.id));
  const from = pool.length ? pool : list;
  const book = from[dayNumber(day) % from.length];
  const start = Math.max(1, Math.min(book.page || 1, book.pages!));
  return {
    id: day,
    bookId: book.id,
    from: start,
    to: Math.min(book.pages!, start + Math.max(1, pagesPerDay) - 1),
    kind: book.shelf === "active" && (book.page > 1 || !!book.lastReadAt) ? "continue" : "start",
  };
}

/**
 * Keeps today's pages in step with where you actually are. Until you have read today, if your
 * place has moved — you read on another device, or jumped somewhere — today's pages start again
 * from where you now are. Once you have read today they stay put, so your progress still shows.
 * Returns null when nothing needs to change.
 */
export function alignReading(pick: DailyPick, book: Book | undefined, readToday: boolean, pagesPerDay: number): DailyPick | null {
  if (readToday || !book?.pages) return null;
  const at = Math.max(1, Math.min(book.page || 1, book.pages));
  if (at === pick.from) return null;
  return {
    ...pick,
    from: at,
    to: Math.min(book.pages, at + Math.max(1, pagesPerDay) - 1),
    kind: at > 1 ? "continue" : pick.kind,
  };
}

/** The page "Continue" opens: where you are, if that is inside today's pages; else their first. */
export const resumePage = (pick: Pick<DailyPick, "from" | "to">, book: Book) =>
  book.page >= pick.from && book.page <= pick.to ? book.page : pick.from;

/** How many pages today asks for. */
export const pageCount = (pick: Pick<DailyPick, "from" | "to">) => pick.to - pick.from + 1;

/** About two minutes a page, which is close enough to be useful and not so precise as to nag. */
export const minutesFor = (pick: Pick<DailyPick, "from" | "to">) => Math.max(2, pageCount(pick) * 2);

/** Done for today: you reached the last of today's pages, or read that many pages today. */
export function readingDone(pick: DailyPick, book: Book | undefined, pagesReadToday: number): boolean {
  const moved = !!book && book.page > pick.from && book.page >= pick.to;
  return moved || pagesReadToday >= pageCount(pick);
}

/** Today, as the rest of the app writes it. */
export const today = () => localDay();
