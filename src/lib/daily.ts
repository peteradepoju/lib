import { localDay, type Book, type BookPart, type DailyPick, type Stint } from "./model";
import { MINUTES_PER_PAGE } from "./parts";

// Today's reading: a few pages from your library, chosen once a day. Pure, so the card, the
// Lecture Room and the tests all work from the same rules.

/** How long to read in a day. A budget to fill with whole parts, not a target to hit exactly. */
export const MINUTE_CHOICES = [15, 30, 45, 60];

/** Where a day falls back to when a book has no parts: the same length of time, counted in pages. */
export const pagesForMinutes = (minutes: number) => Math.max(1, Math.round(minutes / MINUTES_PER_PAGE));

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

// ── A day built out of content rather than page counts ─────────────────────

/**
 * How much over the day's budget one more part may push it.
 *
 * A part is never split, so the budget can only ever be approximated. Stopping short of it leaves
 * the day too thin; going far past it makes the day something you put off. A quarter over is the
 * most a part may overshoot by once something has already been taken.
 */
const OVERSHOOT = 1.25;

/** Parts of a book that still lie ahead, in order. A part you are inside counts as ahead. */
export function partsAhead(parts: BookPart[], bookId: string, page: number): BookPart[] {
  return parts
    .filter(p => p.bookId === bookId && p.to >= page)
    .sort((a, b) => a.n - b.n);
}

/**
 * Today's reading, built from the places the books themselves stop.
 *
 * Whole parts are taken, never halves, until the day holds about `minutes` of reading. It starts
 * in the book the day rotates to and carries on into the next book when that one runs out of
 * parts, because there is no reason a day should hold only one book. A part longer than the whole
 * budget still becomes the day on its own: splitting it is exactly what this is here to avoid.
 *
 * Returns nothing when no candidate book has parts, and the page-count plan stands in instead.
 */
export function planDay(books: Book[], parts: BookPart[], day: string, minutes: number, skip: string[] = []): Stint[] {
  const list = candidates(books).filter(b => !skip.includes(b.id));
  if (!list.length) return [];

  // Start where the day's rotation points, then carry on round the shelf from there.
  const start = dayNumber(day) % list.length;
  const order = [...list.slice(start), ...list.slice(0, start)];

  const stints: Stint[] = [];
  let left = Math.max(1, minutes);

  for (const book of order) {
    const at = Math.max(1, Math.min(book.page || 1, book.pages!));
    for (const part of partsAhead(parts, book.id, at)) {
      // The part you are already inside is joined where you are, not at its beginning.
      const begin = part.from <= at && at <= part.to ? at : part.from;
      const cost = (part.to - begin + 1) * MINUTES_PER_PAGE;
      if (stints.length && cost > left * OVERSHOOT) return stints;
      stints.push({ bookId: book.id, from: begin, to: part.to, title: part.title });
      left -= cost;
      if (left <= 0) return stints;
    }
  }
  return stints;
}

/** The whole of a day's reading, whether it was planned from parts or from a page count. */
export const stintsOf = (pick: DailyPick): Stint[] =>
  pick.stints?.length ? pick.stints : [{ bookId: pick.bookId, from: pick.from, to: pick.to }];

/** A day made of parts, ready to store. The first stint is mirrored so one-book code still works. */
export function pickFromStints(day: string, stints: Stint[], books: Book[]): DailyPick | null {
  if (!stints.length) return null;
  const first = stints[0];
  const book = books.find(b => b.id === first.bookId);
  return {
    id: day,
    bookId: first.bookId,
    from: first.from,
    to: first.to,
    stints,
    kind: book && book.shelf === "active" && (book.page > 1 || !!book.lastReadAt) ? "continue" : "start",
  };
}

/** Every page a day asks for, across all of its stints. */
export const dayPages = (pick: DailyPick) =>
  stintsOf(pick).reduce((n, s) => n + (s.to - s.from + 1), 0);

/** About how long a whole day's reading takes. */
export const dayMinutes = (pick: DailyPick) => Math.max(2, dayPages(pick) * MINUTES_PER_PAGE);

/** The books a day touches, in the order it reads them. */
export const dayBooks = (pick: DailyPick): string[] => [...new Set(stintsOf(pick).map(s => s.bookId))];

/**
 * The stint to carry on with: the first one you have not finished. A stint counts as finished when
 * your place in that book has passed its last page.
 */
export function nextStint(pick: DailyPick, books: Book[]): Stint | undefined {
  return stintsOf(pick).find(s => {
    const b = books.find(x => x.id === s.bookId);
    return !b || (b.page || 1) <= s.to;
  });
}

/** Done for the day: every stint read to its end. */
export function dayDone(pick: DailyPick, books: Book[]): boolean {
  return stintsOf(pick).every(s => {
    const b = books.find(x => x.id === s.bookId);
    return !!b && (b.page || 1) > s.to;
  });
}
