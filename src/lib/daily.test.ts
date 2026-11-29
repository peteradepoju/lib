import { describe, expect, it } from "vitest";
import { alignReading, candidates, minutesFor, pageCount, pickReading, readingDone, resumePage } from "./daily";
import type { Book, DailyPick } from "./model";

const book = (id: string, over: Partial<Book> = {}): Book => ({
  id, title: id, author: "", format: "pdf", driveId: "d" + id, shelf: "active",
  position: 0, page: 1, pages: 200, bookmarks: [], tags: [], addedAt: 1, ...over,
});

describe("which books can give you today's pages", () => {
  it("skips books with no length, and books you have finished", () => {
    const list = candidates([
      book("ok"),
      book("nopages", { pages: 0 }),
      book("nolength", { pages: undefined }),
      book("done", { page: 200, pages: 200 }),
    ]);
    expect(list.map(b => b.id)).toEqual(["ok"]);
  });

  it("keeps a paper book, which has no file but does have pages", () => {
    expect(candidates([book("p", { format: "paper", driveId: undefined })]).map(b => b.id)).toEqual(["p"]);
  });

  it("keeps a book that is only on this device, with Drive not connected yet", () => {
    expect(candidates([book("local", { driveId: undefined })]).map(b => b.id)).toEqual(["local"]);
  });

  it("only reaches into Reserve when nothing is being read", () => {
    const reading = book("reading"), reserve = book("reserve", { shelf: "reserve" });
    expect(candidates([reading, reserve]).map(b => b.id)).toEqual(["reading"]);
    expect(candidates([reserve]).map(b => b.id)).toEqual(["reserve"]);
  });

  it("ignores finished books", () => {
    expect(candidates([book("f", { shelf: "finished" })])).toHaveLength(0);
  });
});

describe("picking today's pages", () => {
  it("takes turns between books, a different one each day", () => {
    const books = [book("a", { addedAt: 1 }), book("b", { addedAt: 2 }), book("c", { addedAt: 3 })];
    const picks = ["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04"].map(d => pickReading(books, d, 5)!.bookId);
    expect(new Set(picks).size).toBe(3);
    expect(picks[0]).toBe(picks[3]); // and comes round again
  });

  it("gives the same answer on every device for the same day", () => {
    const books = [book("a", { addedAt: 1 }), book("b", { addedAt: 2 })];
    expect(pickReading(books, "2026-03-01", 5)!.bookId).toBe(pickReading([...books].reverse(), "2026-03-01", 5)!.bookId);
  });

  it("starts where you stopped and runs for the pages you asked for", () => {
    const pick = pickReading([book("a", { page: 40 })], "2026-03-01", 10)!;
    expect([pick.from, pick.to]).toEqual([40, 49]);
    expect(pageCount(pick)).toBe(10);
  });

  it("never runs past the end of the book", () => {
    const pick = pickReading([book("a", { page: 196, pages: 200 })], "2026-03-01", 10)!;
    expect([pick.from, pick.to]).toEqual([196, 200]);
  });

  it("calls it starting a book, not continuing one, when you have not begun", () => {
    expect(pickReading([book("a")], "2026-03-01", 5)!.kind).toBe("start");
    expect(pickReading([book("a", { page: 30 })], "2026-03-01", 5)!.kind).toBe("continue");
  });

  it("passes over a book you asked to swap away from", () => {
    const books = [book("a", { addedAt: 1 }), book("b", { addedAt: 2 })];
    const first = pickReading(books, "2026-03-01", 5)!;
    expect(pickReading(books, "2026-03-01", 5, [first.bookId])!.bookId).not.toBe(first.bookId);
  });

  it("stays on the one book you have rather than refusing, when it is the only one", () => {
    expect(pickReading([book("a")], "2026-03-01", 5, ["a"])!.bookId).toBe("a");
  });

  it("gives nothing when the shelves are empty", () => {
    expect(pickReading([], "2026-03-01", 5)).toBeNull();
  });
});

describe("keeping today's pages in step", () => {
  const pick: DailyPick = { id: "2026-03-01", bookId: "a", from: 10, to: 19, kind: "continue" };

  it("moves them when you have read elsewhere and not yet today", () => {
    const next = alignReading(pick, book("a", { page: 60 }), false, 10)!;
    expect([next.from, next.to]).toEqual([60, 69]);
  });

  it("leaves them alone once you have read today, so your progress still shows", () => {
    expect(alignReading(pick, book("a", { page: 60 }), true, 10)).toBeNull();
  });

  it("does nothing when your place has not moved", () => {
    expect(alignReading(pick, book("a", { page: 10 }), false, 10)).toBeNull();
  });
});

describe("where Continue opens, and when today is done", () => {
  const pick: DailyPick = { id: "d", bookId: "a", from: 10, to: 19, kind: "continue" };

  it("opens where you are when that is inside today's pages", () => {
    expect(resumePage(pick, book("a", { page: 14 }))).toBe(14);
  });

  it("opens the first of today's pages when you are somewhere else entirely", () => {
    expect(resumePage(pick, book("a", { page: 150 }))).toBe(10);
  });

  it("is done once you have moved past the last of them", () => {
    expect(readingDone(pick, book("a", { page: 19 }), 0)).toBe(true);
    expect(readingDone(pick, book("a", { page: 12 }), 0)).toBe(false);
  });

  it("is also done if you read that many pages, wherever they were", () => {
    expect(readingDone(pick, book("a", { page: 10 }), 10)).toBe(true);
  });

  it("estimates a couple of minutes a page", () => {
    expect(minutesFor(pick)).toBe(20);
    expect(minutesFor({ from: 1, to: 1 })).toBe(2);
  });
});
