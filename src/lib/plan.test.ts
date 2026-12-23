import { describe, expect, it } from "vitest";
import { dayBooks, dayDone, dayMinutes, dayPages, nextStint, partsAhead, pickFromStints, planDay, stintsOf } from "./daily";
import type { Book, BookPart, DailyPick } from "./model";

const book = (id: string, over: Partial<Book> = {}): Book => ({
  id, title: id, author: "", format: "pdf", driveId: "d" + id, shelf: "active",
  position: 0, page: 1, pages: 200, bookmarks: [], tags: [], addedAt: 1, ...over,
});

/** Parts of equal length, so the arithmetic in a test is obvious. */
const parts = (bookId: string, edges: [number, number, string][]): BookPart[] =>
  edges.map(([from, to, title], n) => ({ id: `${bookId}:${n}`, bookId, n, from, to, title }));

// 2 minutes a page: a 10-page part is 20 minutes.
const ten = (id: string) => parts(id, [
  [1, 10, "First"], [11, 20, "Second"], [21, 30, "Third"], [31, 40, "Fourth"], [41, 50, "Fifth"],
]);

const DAY = "2026-01-01";

describe("a day built out of parts", () => {
  it("fills the budget with whole parts and stops", () => {
    const stints = planDay([book("a", { pages: 50 })], ten("a"), DAY, 40);
    expect(stints.map(s => [s.title, s.from, s.to])).toEqual([["First", 1, 10], ["Second", 11, 20]]);
  });

  it("never cuts a part in half, even when half of it is all that fits", () => {
    const stints = planDay([book("a", { pages: 50 })], ten("a"), DAY, 25);
    // 25 minutes buys a part and a quarter. It takes the one part and leaves the rest.
    expect(stints).toHaveLength(1);
    expect(stints[0].to).toBe(10);
  });

  it("gives a whole part even when the part is longer than the entire day", () => {
    // Splitting is the one thing this must not do, so a long part simply becomes the day.
    const long = parts("a", [[1, 60, "One very long chapter"]]);
    const stints = planDay([book("a", { pages: 60 })], long, DAY, 30);
    expect(stints).toEqual([{ bookId: "a", from: 1, to: 60, title: "One very long chapter" }]);
  });

  it("joins the part you are in where you actually are, not at its beginning", () => {
    const stints = planDay([book("a", { pages: 50, page: 15 })], ten("a"), DAY, 20);
    expect(stints[0]).toMatchObject({ from: 15, to: 20, title: "Second" });
  });

  it("carries on into another book when the first one runs out of parts", () => {
    const a = book("a", { pages: 20, page: 11, addedAt: 1 });
    const b = book("b", { pages: 50, addedAt: 2 });
    const stints = planDay([a, b], [...parts("a", [[1, 10, "A one"], [11, 20, "A two"]]), ...ten("b")], DAY, 60);
    expect(stints.map(s => s.bookId)).toEqual(["a", "b", "b"]);
    expect(dayBooks(pickFromStints(DAY, stints, [a, b])!)).toEqual(["a", "b"]);
  });

  it("gives nothing when no candidate book has been mapped, so the page count can stand in", () => {
    expect(planDay([book("a")], [], DAY, 30)).toEqual([]);
  });

  it("passes over a book you asked it to skip", () => {
    const a = book("a", { pages: 50, addedAt: 1 });
    const b = book("b", { pages: 50, addedAt: 2 });
    const all = [...ten("a"), ...ten("b")];
    expect(planDay([a, b], all, DAY, 20, ["a"]).every(s => s.bookId === "b")).toBe(true);
  });

  it("ignores parts you have already read past", () => {
    const stints = planDay([book("a", { pages: 50, page: 31 })], ten("a"), DAY, 40);
    expect(stints.map(s => s.title)).toEqual(["Fourth", "Fifth"]);
  });

  it("ends the day when the book does, rather than reaching for a part that is not there", () => {
    const stints = planDay([book("a", { pages: 50, page: 41 })], ten("a"), DAY, 60);
    expect(stints).toEqual([{ bookId: "a", from: 41, to: 50, title: "Fifth" }]);
  });
});

describe("what a day adds up to", () => {
  const pick = pickFromStints(DAY, planDay([book("a", { pages: 50 })], ten("a"), DAY, 40), [book("a")])!;

  it("counts every page of every stint", () => {
    expect(dayPages(pick)).toBe(20);
    expect(dayMinutes(pick)).toBe(40);
  });

  it("mirrors the first stint, so anything that only knows one book still works", () => {
    expect([pick.bookId, pick.from, pick.to]).toEqual(["a", 1, 10]);
  });

  it("reads a day stored before parts existed as a single stint", () => {
    const old: DailyPick = { id: DAY, bookId: "a", from: 5, to: 14, kind: "continue" };
    expect(stintsOf(old)).toEqual([{ bookId: "a", from: 5, to: 14 }]);
    expect(dayPages(old)).toBe(10);
  });
});

describe("where you are in a day", () => {
  const stints = planDay([book("a", { pages: 50 })], ten("a"), DAY, 40);
  const pick = pickFromStints(DAY, stints, [book("a")])!;

  it("carries on with the first stint you have not finished", () => {
    expect(nextStint(pick, [book("a", { page: 1 })])?.title).toBe("First");
    expect(nextStint(pick, [book("a", { page: 11 })])?.title).toBe("Second");
  });

  it("is done only when every stint is behind you", () => {
    expect(dayDone(pick, [book("a", { page: 11 })])).toBe(false);
    expect(dayDone(pick, [book("a", { page: 20 })])).toBe(false);
    expect(dayDone(pick, [book("a", { page: 21 })])).toBe(true);
  });

  it("is not done when a second book's stint is untouched", () => {
    const a = book("a", { pages: 20, page: 21, addedAt: 1 });
    const b = book("b", { pages: 50, page: 1, addedAt: 2 });
    const two = pickFromStints(DAY, [
      { bookId: "a", from: 11, to: 20, title: "A two" },
      { bookId: "b", from: 1, to: 10, title: "B one" },
    ], [a, b])!;
    expect(dayDone(two, [a, b])).toBe(false);
    expect(dayDone(two, [a, book("b", { pages: 50, page: 11 })])).toBe(true);
  });
});

describe("parts still ahead of you", () => {
  it("keeps the part you are inside, because you have not finished it", () => {
    expect(partsAhead(ten("a"), "a", 15).map(p => p.title)).toEqual(["Second", "Third", "Fourth", "Fifth"]);
  });

  it("keeps them in the book's order, whatever order they were stored in", () => {
    const shuffled = [...ten("a")].reverse();
    expect(partsAhead(shuffled, "a", 1).map(p => p.n)).toEqual([0, 1, 2, 3, 4]);
  });
});
