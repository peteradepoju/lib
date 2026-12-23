import { addPaperBook, finishedThisYear, progressOf, updateBook } from "./actions";
import type { Book } from "./model";
import { markFinished } from "./reading";
import { all, get, put, settings } from "./store";

/**
 * Life OS, from lib.
 *
 * Life OS keeps a Library section of its own: courses, books and links you
 * mean to get to. lib is where the books actually are. Until now neither
 * knew what the other held, so the same book could be open here and still
 * listed as untouched there.
 *
 * While lib is open it says what you are reading, how far in you are, and
 * how the year's reading is going; and it takes away anything Life OS has
 * been asked to pass on — a book to add, one to mark finished, a note to
 * keep. Every one of them runs through lib's own actions, so a finished
 * book lands on the Finished shelf exactly as it does when you reach the
 * last page.
 *
 * The token comes from Life OS → Your apps, and goes in the Office.
 */

const ENDPOINT = "https://peter-life-os.vercel.app/api/bridge";

export interface Ask { id: string; what: string; detail: Record<string, unknown>; says: string | null }
export interface Did { id: string; ok: boolean; result?: unknown }
export interface Summary {
  headline: string;
  counts: Record<string, number>;
  things: { id: string; title: string; when?: string; status?: string }[];
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const pct = (b: Book) => Math.round(progressOf(b) * 100);

// ── What lib says about itself ─────────────────────────────────────────────

export function summarise(books: Book[], finished: number, goal: number): Summary {
  const live = books.filter(b => !b.deleted);
  const open = live.filter(b => b.shelf === "active" && (b.lastReadAt || b.page > 1));
  const unread = live.filter(b => b.shelf === "active" && !b.lastReadAt && b.page <= 1);

  const nearest = [...open].sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0));

  const headline = nearest.length
    ? `reading ${nearest[0].title}${nearest[0].pages ? ` (${pct(nearest[0])}%)` : ""}`
    : live.length
      ? "nothing open"
      : "no books yet";

  return {
    headline,
    counts: {
      reading: open.length,
      "not started": unread.length,
      "finished this year": finished,
      "the year's goal": goal,
      "books in all": live.length,
    },
    things: nearest.slice(0, 20).map(b => ({
      id: b.id,
      title: b.author ? `${b.title} — ${b.author}` : b.title,
      status: b.pages ? `${pct(b)}% in` : undefined,
    })),
  };
}

// ── What a request means ───────────────────────────────────────────────────

/** An id first, then an unambiguous title. A book is never guessed at. */
export function findBook(detail: Record<string, unknown>, books: Book[]): Book | { refused: string } {
  const id = str(detail.id);
  if (id) {
    const hit = books.find(b => b.id === id && !b.deleted);
    if (hit) return hit;
  }
  const title = str(detail.title).toLowerCase();
  if (title) {
    const hits = books.filter(b => !b.deleted && b.title.toLowerCase() === title);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return { refused: `There are ${hits.length} books called "${str(detail.title)}".` };
    const loose = books.filter(b => !b.deleted && b.title.toLowerCase().includes(title));
    if (loose.length === 1) return loose[0];
    if (loose.length > 1) return { refused: `"${str(detail.title)}" matches ${loose.length} books here.` };
  }
  return { refused: id ? `Nothing here with the id ${id}.` : "Which book? Neither an id nor a title matched." };
}

async function carryOut(ask: Ask): Promise<Did> {
  const books = all("books");
  const refused = (why: string): Did => ({ id: ask.id, ok: false, result: { why } });

  switch (ask.what) {
    case "close": {
      const found = findBook(ask.detail, books);
      if ("refused" in found) return refused(found.refused);
      if (found.shelf === "finished") return { id: ask.id, ok: true, result: { already: true, book: found.title } };
      markFinished(found.id);
      return { id: ask.id, ok: true, result: { finished: found.title } };
    }

    case "add": {
      const title = str(ask.detail.title);
      if (!title) return refused("A book needs a title.");
      const already = books.find(b => !b.deleted && b.title.toLowerCase() === title.toLowerCase());
      if (already) return { id: ask.id, ok: true, result: { already: true, book: already.id } };
      // A book added from outside is a paper record: lib will not fetch a
      // file from anywhere, and a catalogue entry is the honest result.
      const made = addPaperBook({
        title,
        author: str(ask.detail.author) || undefined,
        pages: typeof ask.detail.pages === "number" ? ask.detail.pages : undefined,
      });
      return { id: ask.id, ok: true, result: { added: made.id, as: "a paper book" } };
    }

    case "update": {
      const found = findBook(ask.detail, books);
      if ("refused" in found) return refused(found.refused);
      const patch: Partial<Book> = {};
      const rating = typeof ask.detail.rating === "number" ? Math.round(ask.detail.rating) : null;
      if (rating && rating >= 1 && rating <= 5) patch.rating = rating;
      const shelf = str(ask.detail.shelf);
      if (shelf === "active" || shelf === "reserve") patch.shelf = shelf;
      if (!Object.keys(patch).length) return refused("Nothing in that request lib can change. A page number belongs to the reader, not to Life OS.");
      updateBook(found.id, patch);
      return { id: ask.id, ok: true, result: { updated: found.title, ...patch } };
    }

    case "note": {
      const found = findBook(ask.detail, books);
      const note = str(ask.detail.notes) || str(ask.says);
      if ("refused" in found) return refused(found.refused);
      if (!note) return refused("A note needs something to say.");
      const was = get("books", found.id)?.review ?? "";
      put("books", found.id, { review: was ? `${was}\n\n${note}` : note });
      return { id: ask.id, ok: true, result: { noted: found.title } };
    }

    default:
      return refused(`lib does not know how to "${ask.what}".`);
  }
}

// ── The conversation ───────────────────────────────────────────────────────

export const lifeOsToken = (): string => str(settings().lifeosToken);

const state = () => summarise(all("books"), finishedThisYear(), settings().yearGoal);

async function say(token: string, body: unknown): Promise<{ requests?: Ask[] }> {
  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Life OS said ${r.status}`);
  return await r.json() as { requests?: Ask[] };
}

export async function talkToLifeOs(): Promise<{ said: boolean; carried: number }> {
  const token = lifeOsToken();
  if (!token || !navigator.onLine) return { said: false, carried: 0 };

  const first = await say(token, { state: state() });
  const asks = first.requests ?? [];
  if (!asks.length) return { said: true, carried: 0 };

  const done: Did[] = [];
  for (const ask of asks) {
    try { done.push(await carryOut(ask)); }
    catch (e) { done.push({ id: ask.id, ok: false, result: { why: (e as Error).message } }); }
  }
  await say(token, { state: state(), done });
  return { said: true, carried: done.length };
}

let started = false;
let last = 0;

/** On opening, on coming back to the front, and every five minutes in front of you. */
export function startLifeOs() {
  if (started) return;
  started = true;
  const go = () => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - last < 60_000) return;
    last = Date.now();
    void talkToLifeOs().catch(() => { /* Life OS being down is not lib's problem */ });
  };
  document.addEventListener("visibilitychange", go);
  window.addEventListener("online", go);
  setInterval(go, 5 * 60_000);
  go();
}
