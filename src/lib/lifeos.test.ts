import { describe, expect, it } from "vitest";
import { findBook, summarise } from "./lifeos";
import type { Book } from "./model";

const book = (p: Partial<Book> & { id: string; title: string }): Book => ({
  author: "", format: "pdf", shelf: "active", position: 0, page: 1, bookmarks: [], tags: [],
  addedAt: 0, ...p,
});

describe("what lib tells Life OS", () => {
  it("leads with the book you are actually in", () => {
    const s = summarise([
      book({ id: "a", title: "Deep Work", author: "Cal Newport", pages: 300, page: 150, lastReadAt: 20 }),
      book({ id: "b", title: "Middlemarch", pages: 800, page: 40, lastReadAt: 10 }),
      book({ id: "c", title: "Untouched" }),
    ], 4, 12);
    expect(s.headline).toBe("reading Deep Work (50%)");
    expect(s.counts).toEqual({
      reading: 2, "not started": 1, "finished this year": 4, "the year's goal": 12, "books in all": 3,
    });
    expect(s.things[0].title).toBe("Deep Work — Cal Newport");
    expect(s.things[0].status).toBe("50% in");
  });

  it("says plainly when nothing is open, and when there is nothing at all", () => {
    expect(summarise([book({ id: "c", title: "Untouched" })], 0, 12).headline).toBe("nothing open");
    expect(summarise([], 0, 12).headline).toBe("no books yet");
  });

  it("leaves deleted books out of every count", () => {
    const s = summarise([book({ id: "a", title: "Gone", deleted: true, lastReadAt: 5 })], 0, 12);
    expect(s.counts["books in all"]).toBe(0);
    expect(s.things).toHaveLength(0);
  });

  it("sends the most recently read first, at most twenty", () => {
    const many = Array.from({ length: 30 }, (_, i) => book({ id: `b${i}`, title: `t${i}`, lastReadAt: i }));
    const s = summarise(many, 0, 12);
    expect(s.things).toHaveLength(20);
    expect(s.things[0].title).toBe("t29");
  });
});

describe("which book a request means", () => {
  const books = [
    book({ id: "b1", title: "Deep Work" }),
    book({ id: "b2", title: "The Gift of Therapy" }),
    book({ id: "b3", title: "The Gift" }),
  ];

  it("takes an id as an id, and an exact title over a loose match", () => {
    expect(findBook({ id: "b1" }, books)).toMatchObject({ id: "b1" });
    expect(findBook({ title: "the gift" }, books)).toMatchObject({ id: "b3" });
  });

  it("matches part of a title when only one book can be meant", () => {
    expect(findBook({ title: "therapy" }, books)).toMatchObject({ id: "b2" });
  });

  it("refuses when more than one book could be meant", () => {
    expect(findBook({ title: "Gift of" }, books)).toMatchObject({ id: "b2" });
    expect(findBook({ title: "the" }, books)).toEqual({ refused: '"the" matches 2 books here.' });
  });

  it("refuses rather than guessing when nothing matches", () => {
    expect(findBook({ id: "nope" }, books)).toEqual({ refused: "Nothing here with the id nope." });
    expect(findBook({}, books)).toEqual({ refused: "Which book? Neither an id nor a title matched." });
  });
});
