import { idb } from "./idb";

// Lima's memory of what is in your books.
//
// Every book is broken into passages and turned into an index kept on this device: a list, for
// each word, of the passages it appears in. Asking a question finds the passages worth reading
// and hands only those to Gemini, so a question can be asked of a whole shelf without sending a
// whole shelf to Google — and the finding works with no connection at all.
//
// Words rather than embeddings on purpose: an index can be built offline, costs nothing, and
// never has to be rebuilt because a model changed.

/** Words so common they say nothing about which passage you want. */
const STOP = new Set(`a about above after again against all am an and any are aren as at be because been
before being below between both but by can cannot could couldn did didn do does doesn doing don down during
each few for from further had hadn has hasn have haven having he her here hers herself him himself his how
i if in into is isn it its itself just let me more most mustn my myself no nor not of off on once only or
other ought our ours ourselves out over own same shan she should shouldn so some such than that the their
theirs them themselves then there these they this those through to too under until up very was wasn we were
weren what when where which while who whom why with won would wouldn you your yours yourself yourselves`
  .split(/\s+/).filter(Boolean));

/** Words, lowercased, with the noise taken out. */
export function tokenise(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}']+/u)) {
    const w = raw.replace(/^'+|'+$/g, "");
    if (w.length < 2 || w.length > 40) continue;
    if (STOP.has(w)) continue;
    if (/^\d+$/.test(w) && w.length < 3) continue; // page numbers and stray digits
    out.push(w);
  }
  return out;
}

/** One stretch of a book: where it is, and what it says. */
export interface Passage { page: number; text: string; label?: string }

export interface BookIndex {
  bookId: string;
  /** Rebuilt when this changes, so an index never silently belongs to an older version. */
  version: number;
  builtAt: number;
  passages: Passage[];
  /** word to the passages it appears in. */
  terms: Record<string, number[]>;
}

export const INDEX_VERSION = 1;

/** Builds the index for one book from its passages. */
export function buildIndex(bookId: string, passages: Passage[]): BookIndex {
  const terms: Record<string, number[]> = {};
  passages.forEach((p, i) => {
    for (const w of new Set(tokenise(p.text))) {
      (terms[w] ??= []).push(i);
    }
  });
  return { bookId, version: INDEX_VERSION, builtAt: Date.now(), passages, terms };
}

export interface Hit { bookId: string; passage: Passage; score: number; matched: string[] }

/**
 * The passages worth reading for a question, best first.
 *
 * A word found in nearly every passage of a book counts for little; one found in two counts for a
 * lot. That is what stops "what does he say about grace" from simply returning the longest book.
 *
 * `perBook` keeps one book from filling the whole answer. Asked where you read about something, a
 * spread across the shelves is more use than eight consecutive pages of whichever book happens to
 * say it most often. It is a preference rather than a hard limit: once every book has had its
 * share, any room left over is filled from the best of what remains, because showing four
 * passages when six were asked for helps nobody.
 */
export function searchIndexes(indexes: BookIndex[], query: string, limit = 8, perBook = 3): Hit[] {
  const words = [...new Set(tokenise(query))];
  if (!words.length) return [];
  const hits: Hit[] = [];

  for (const index of indexes) {
    const total = index.passages.length || 1;
    const scores = new Map<number, { score: number; matched: string[] }>();
    for (const w of words) {
      const where = index.terms[w];
      if (!where?.length) continue;
      // How much this word is worth: rarer in this book means more.
      const weight = Math.log(1 + total / where.length);
      for (const i of where) {
        const cur = scores.get(i) ?? { score: 0, matched: [] };
        cur.score += weight;
        cur.matched.push(w);
        scores.set(i, cur);
      }
    }
    for (const [i, { score, matched }] of scores) {
      // Passages that answer more of the question come first.
      hits.push({ bookId: index.bookId, passage: index.passages[i], score: score * (1 + 0.6 * (matched.length - 1)), matched });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.passage.page - b.passage.page);

  const kept: Hit[] = [], taken = new Map<string, number>();
  for (const h of hits) {
    const n = taken.get(h.bookId) ?? 0;
    if (n >= perBook) continue;
    taken.set(h.bookId, n + 1);
    kept.push(h);
    if (kept.length >= limit) break;
  }
  // If one book was all there was, fill the rest from it rather than returning less than asked.
  if (kept.length < limit) {
    for (const h of hits) {
      if (kept.includes(h)) continue;
      kept.push(h);
      if (kept.length >= limit) break;
    }
  }
  return kept;
}

/** A short piece of a passage around the first thing that matched, for showing in a list. */
export function snippet(text: string, words: string[], span = 220): string {
  const hay = text.toLowerCase();
  let at = -1;
  for (const w of words) {
    const i = hay.indexOf(w);
    if (i !== -1 && (at === -1 || i < at)) at = i;
  }
  if (at === -1) return text.slice(0, span).trim() + (text.length > span ? "…" : "");
  const start = Math.max(0, at - Math.floor(span / 3));
  const end = Math.min(text.length, start + span);
  return (start > 0 ? "…" : "") + text.slice(start, end).trim() + (end < text.length ? "…" : "");
}

// ── Where indexes are kept ─────────────────────────────────────────────────

const key = (bookId: string) => `idx:${bookId}`;

export const loadIndex = (bookId: string) => idb.get<BookIndex>(key(bookId));
export const saveIndex = (index: BookIndex) => idb.set(key(index.bookId), index);
export const dropIndex = (bookId: string) => idb.del(key(bookId));

/** Whether a book's index is there and still the right shape. */
export async function isIndexed(bookId: string): Promise<boolean> {
  const i = await loadIndex(bookId).catch(() => undefined);
  return !!i && i.version === INDEX_VERSION && i.passages.length > 0;
}

/** Every index on this device, for asking a question of the whole catalogue. */
export async function allIndexes(bookIds: string[]): Promise<BookIndex[]> {
  const out: BookIndex[] = [];
  for (const id of bookIds) {
    const i = await loadIndex(id).catch(() => undefined);
    if (i && i.version === INDEX_VERSION) out.push(i);
  }
  return out;
}

/** Roughly how much room an index takes, for the Office's storage page. */
export const indexSize = (index: BookIndex) =>
  index.passages.reduce((n, p) => n + p.text.length, 0) + Object.keys(index.terms).length * 24;
