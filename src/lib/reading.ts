import { localDay, type Book, type Highlight } from "./model";
import { all, create, DEVICE, flush, get, put, remove } from "./store";
import { newId } from "./model";

// Where you are in a book, what you marked in it, and how much you have read.

/** Saves your place. Also starts the clock on a book the first time you open it. */
export function saveProgress(bookId: string, page: number) {
  const b = get("books", bookId);
  if (!b || page === b.page) return;
  put("books", bookId, {
    page,
    lastReadAt: Date.now(),
    ...(b.startedAt ? {} : { startedAt: Date.now() }),
  });
  // Written now rather than on the usual short delay: closing the tab is exactly when this
  // matters, and a quarter of a second is long enough to lose your place.
  void flush();
}

/**
 * Adds reading time for today. Each device keeps its own record for the day, so two devices
 * reading the same book cannot overwrite each other's total; they are added up when read back.
 */
export function logReading(bookId: string, seconds: number, pages: number) {
  if (seconds <= 0 && pages <= 0) return;
  const day = localDay();
  const id = `${bookId}:${day}:${DEVICE}`;
  const existing = get("readingLog", id);
  if (existing) {
    put("readingLog", id, { seconds: existing.seconds + Math.round(seconds), pages: existing.pages + Math.max(0, pages) });
  } else {
    create("readingLog", { id, bookId, day, seconds: Math.round(seconds), pages: Math.max(0, pages) });
  }
  // Written to the device now rather than on the usual short delay: this is often the last thing
  // that happens before a tab is closed, and a quarter of a second is long enough to lose it.
  void flush();
}

/** Time and pages per day, with every device's records added together. */
export function dailyActivity(): Map<string, { seconds: number; pages: number }> {
  const out = new Map<string, { seconds: number; pages: number }>();
  for (const r of all("readingLog")) {
    const cur = out.get(r.day) ?? { seconds: 0, pages: 0 };
    out.set(r.day, { seconds: cur.seconds + r.seconds, pages: cur.pages + r.pages });
  }
  return out;
}

/** Seconds read per day, for the heatmap and the weekly totals. */
export function secondsByDay(): Map<string, number> {
  const out = new Map<string, number>();
  for (const [day, a] of dailyActivity()) out.set(day, a.seconds);
  return out;
}

/**
 * The days you read on. Pages count as well as time: turning a few pages quickly can add up to
 * less than the fifteen seconds the clock ticks in, and that is still a day you read.
 */
export function readDays(): Set<string> {
  const out = new Set<string>();
  for (const [day, a] of dailyActivity()) if (a.seconds > 0 || a.pages > 0) out.add(day);
  return out;
}

/** Days in a row up to today. A day you haven't read yet doesn't break the streak until tomorrow. */
export function readingStreak(days: Set<string> = readDays(), today = localDay()): number {
  const d = new Date(`${today}T12:00:00`);
  if (!days.has(localDay(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(localDay(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/** How long, said the way a person would say it. */
export function duration(seconds: number): string {
  if (seconds <= 0) return "none";
  if (seconds < 60) return "under a minute";
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

// ── Highlights ─────────────────────────────────────────────────────────────

export const highlightsFor = (bookId: string): Highlight[] =>
  all("highlights").filter(h => h.bookId === bookId).sort((a, b) => a.page - b.page || a.at - b.at);

/** A highlight on a PDF page: boxes measured as fractions of the page, so zoom doesn't move them. */
export function addPdfHighlight(bookId: string, page: number, rects: [number, number, number, number][], text: string, color: string, note?: string): Highlight {
  const h: Highlight = { id: newId(), bookId, page, rects, text, color, at: Date.now(), ...(note ? { note } : {}) };
  create("highlights", h);
  return h;
}

/**
 * A highlight in a reflowable book: a range of characters inside one paragraph. Stored this way
 * rather than as boxes because the text reflows at every width and font size, and a box would
 * end up over the wrong words.
 */
export function addTextHighlight(bookId: string, page: number, ch: number, p: number, from: number, to: number, text: string, color: string, note?: string): Highlight {
  const h: Highlight = { id: newId(), bookId, page, ch, p, from, to, text, color, at: Date.now(), ...(note ? { note } : {}) };
  create("highlights", h);
  return h;
}

export const setHighlightColor = (id: string, color: string) => put("highlights", id, { color });
/** "" rather than undefined, so removing a note actually clears it: see put(). */
export const setHighlightNote = (id: string, note: string) => put("highlights", id, { note: note.trim() });
export const removeHighlight = (id: string) => remove("highlights", id);

// ── Bookmarks ──────────────────────────────────────────────────────────────

export function toggleBookmark(bookId: string, page: number): boolean {
  const b = get("books", bookId);
  if (!b) return false;
  const has = b.bookmarks.includes(page);
  put("books", bookId, { bookmarks: has ? b.bookmarks.filter(p => p !== page) : [...b.bookmarks, page].sort((x, y) => x - y) });
  return !has;
}

/** Reaching the last page offers to finish the book; this is what accepting does. */
export function markFinished(bookId: string) {
  put("books", bookId, { shelf: "finished", finishedAt: Date.now() });
}

export const isFinished = (b: Book) => b.shelf === "finished";

// ── Keeping the record small ───────────────────────────────────────────────

/** How long each kind of record is worth keeping. */
const KEEP_DAILY_DAYS = 60;
const KEEP_LOG_DAYS = 400;
const KEEP_LECTURE_DAYS = 60;

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDay(d);
};

/**
 * Drops records that have nothing left to say. Every device downloads every other device's copy
 * of all this, so a day's pick kept for ever is a file that only ever grows. The reading log is
 * kept far longer, because the heatmap and the year's totals are drawn from it.
 *
 * Returns how many records went, which is only of interest to the tests.
 */
export function pruneOldRecords(): number {
  const dailyCutoff = daysAgo(KEEP_DAILY_DAYS);
  const logCutoff = daysAgo(KEEP_LOG_DAYS);
  const lectureCutoff = Date.now() - KEEP_LECTURE_DAYS * 86400_000;
  let gone = 0;

  for (const pick of all("daily")) {
    if (pick.id < dailyCutoff) { remove("daily", pick.id); gone++; }
  }
  for (const row of all("readingLog")) {
    if (row.day < logCutoff) { remove("readingLog", row.id); gone++; }
  }
  for (const turn of all("lectures")) {
    if (turn.at < lectureCutoff) { remove("lectures", turn.id); gone++; }
  }
  if (gone) void flush();
  return gone;
}
