import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { addTurn, describeDay, finishLecture, lecturePrompt, partsFor, partsGiven, turnsFor } from "./lecture";
import type { Book, DailyPick } from "./model";
import { _reset, all, create, get } from "./store";

const book = (over: Partial<Book> = {}): Book => ({
  id: "b1", title: "Confessions", author: "Augustine", format: "pdf", driveId: "d1", shelf: "active",
  position: 0, page: 10, pages: 200, bookmarks: [], tags: [], addedAt: 1, ...over,
});
const pick = (over: Partial<DailyPick> = {}): DailyPick => ({ id: "2026-03-01", bookId: "b1", from: 10, to: 19, kind: "continue", ...over });
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

beforeEach(() => _reset());

describe("how long a lecture should be", () => {
  it("gives a short reading few parts and a long one more", () => {
    expect(partsFor(words(400))).toBe(2);
    expect(partsFor(words(2000))).toBe(4);
  });

  it("never asks for none, and never runs away with itself", () => {
    expect(partsFor("")).toBe(2);
    expect(partsFor(words(100_000))).toBe(8);
  });
});

describe("what Lima is told to say next", () => {
  const source = words(2000); // about four parts

  it("opens by saying what the reading covers", () => {
    const p = lecturePrompt(book(), pick(), source, []);
    expect(p).toMatch(/Begin\./);
    expect(p).toMatch(/pages 10 to 19 of Confessions by Augustine/);
  });

  it("says which part comes next, so she carries on rather than starting again", () => {
    create("lectures", { id: "t1", pickId: "2026-03-01", bookId: "b1", role: "lima", text: "Part one.", at: 1 });
    const p = lecturePrompt(book(), pick(), source, turnsFor("2026-03-01"));
    expect(p).toMatch(/Teach part 2 of about 4/);
    expect(p).toContain("Part one.");
  });

  it("asks for a close rather than another part when she is at the end", () => {
    for (let i = 1; i <= 4; i++) create("lectures", { id: `t${i}`, pickId: "2026-03-01", bookId: "b1", role: "lima", text: `Part ${i}.`, at: i });
    const p = lecturePrompt(book(), pick(), source, turnsFor("2026-03-01"));
    expect(p).toMatch(/last part/);
    expect(p).toMatch(/end of today's reading/);
  });

  it("answers a question instead of carrying on, when stopped", () => {
    create("lectures", { id: "t1", pickId: "2026-03-01", bookId: "b1", role: "lima", text: "Part one.", at: 1 });
    const p = lecturePrompt(book(), pick(), source, turnsFor("2026-03-01"), "What does he mean by restless?");
    expect(p).toMatch(/stopped you to ask: What does he mean by restless\?/);
    expect(p).not.toMatch(/Teach part/);
  });

  it("says a single page as a page, not a range of one", () => {
    expect(lecturePrompt(book(), pick({ from: 7, to: 7 }), source, [])).toMatch(/is page 7 of/);
  });

  it("carries the reading itself, so she teaches from it rather than from memory", () => {
    expect(lecturePrompt(book(), pick(), "the restless heart", [])).toContain("the restless heart");
  });
});

describe("the lecture so far", () => {
  it("keeps only this day's turns, in the order they happened", () => {
    addTurn("day-a", "b1", "lima", "first");
    addTurn("day-b", "b1", "lima", "elsewhere");
    addTurn("day-a", "b1", "me", "a question");
    expect(turnsFor("day-a").map(t => t.text)).toEqual(["first", "a question"]);
  });

  it("counts only what Lima said, not what you asked", () => {
    addTurn("d", "b1", "lima", "one");
    addTurn("d", "b1", "me", "why?");
    addTurn("d", "b1", "lima", "because");
    expect(partsGiven(turnsFor("d"))).toBe(2);
  });
});

describe("finishing", () => {
  it("counts the day's pages as read and moves your place past them", () => {
    create("books", book());
    create("daily", pick());
    finishLecture(pick(), book());
    expect(get("daily", "2026-03-01")!.lecturedAt).toBeTruthy();
    expect(get("books", "b1")!.page).toBe(20);
    expect(all("readingLog")[0].pages).toBe(10);
  });

  it("does not push your place past the end of the book", () => {
    const b = book({ page: 195, pages: 200 });
    create("books", b);
    finishLecture(pick({ from: 195, to: 200 }), b);
    expect(get("books", "b1")!.page).toBe(200);
  });
});

describe("questions do not carry the lecture along", () => {
  it("counts a taught part but not an answer", () => {
    addTurn("d", "b1", "lima", "part one");
    addTurn("d", "b1", "me", "why?");
    addTurn("d", "b1", "lima", "because of this", true);
    addTurn("d", "b1", "me", "and this?");
    addTurn("d", "b1", "lima", "and because of that", true);
    expect(partsGiven(turnsFor("d"))).toBe(1);
  });

  it("still asks for the next part after several questions", () => {
    const source = words(2000); // about four parts
    addTurn("2026-03-01", "b1", "lima", "part one");
    for (let i = 0; i < 3; i++) {
      addTurn("2026-03-01", "b1", "me", `question ${i}`);
      addTurn("2026-03-01", "b1", "lima", `answer ${i}`, true);
    }
    expect(lecturePrompt(book(), pick(), source, turnsFor("2026-03-01"))).toMatch(/Teach part 2 of about 4/);
  });
});

describe("the lecture sent back to Lima", () => {
  const turn = (i: number, role: "lima" | "me", answer = false) =>
    ({ id: `t${i}`, pickId: "d", bookId: "b1", role, text: `turn ${i}`, at: i, ...(answer ? { answer: true } : {}) });

  it("sends the lot while the lecture is short", async () => {
    const { transcriptForPrompt } = await import("./lecture");
    const turns = [turn(1, "lima"), turn(2, "me"), turn(3, "lima", true)];
    expect(transcriptForPrompt(turns, 6)).toHaveLength(3);
  });

  it("keeps the opening and the most recent, once it is long", async () => {
    const { transcriptForPrompt } = await import("./lecture");
    const turns = [turn(1, "lima"), ...Array.from({ length: 12 }, (_, i) => turn(i + 2, i % 2 ? "lima" : "me", true))];
    const sent = transcriptForPrompt(turns, 6);
    expect(sent).toHaveLength(7);
    expect(sent[0].id).toBe("t1");               // the opening, where she said what the reading covers
    expect(sent.at(-1)!.id).toBe(turns.at(-1)!.id); // and where she is now
  });

  it("does not send the opening twice when it is still recent", async () => {
    const { transcriptForPrompt } = await import("./lecture");
    const turns = Array.from({ length: 7 }, (_, i) => turn(i + 1, i === 0 ? "lima" : "me"));
    const sent = transcriptForPrompt(turns, 6);
    expect(new Set(sent.map(t => t.id)).size).toBe(sent.length);
  });

  it("stops a long lecture from growing the prompt without end", async () => {
    const { transcriptForPrompt } = await import("./lecture");
    const many = Array.from({ length: 200 }, (_, i) => turn(i + 1, i % 2 ? "lima" : "me", true));
    expect(transcriptForPrompt(many, 6).length).toBeLessThanOrEqual(7);
  });
});

describe("a day of several parts", () => {
  const pick = (stints: { bookId: string; from: number; to: number; title?: string }[]): DailyPick => ({
    id: "2026-01-01", bookId: stints[0].bookId, from: stints[0].from, to: stints[0].to,
    kind: "continue", stints,
  });

  it("names the parts rather than reciting a page range", () => {
    expect(describeDay(pick([
      { bookId: "a", from: 1, to: 12, title: "The pear tree" },
      { bookId: "a", from: 13, to: 24, title: "Carthage" },
    ]))).toBe("“The pear tree” (pages 1 to 12) and then “Carthage” (pages 13 to 24)");
  });

  it("falls back to pages when the day has no names, and spans the whole day", () => {
    expect(describeDay(pick([
      { bookId: "a", from: 1, to: 12 },
      { bookId: "a", from: 13, to: 24 },
    ]))).toBe("pages 1 to 24");
  });

  it("reads a day stored before parts existed", () => {
    const old: DailyPick = { id: "d", bookId: "a", from: 5, to: 5, kind: "continue" };
    expect(describeDay(old)).toBe("page 5");
  });
});

describe("closing a lecture that covered several books", () => {
  const bk = (id: string, pages: number): Book => ({
    id, title: id, author: "", format: "pdf", driveId: "d", shelf: "active",
    position: 0, page: 1, pages, bookmarks: [], tags: [], addedAt: 1,
  });

  it("moves your place on in every book the day touched, not just the first", () => {
    const a = bk("a", 100), b = bk("b", 100);
    create("books", a); create("books", b);
    finishLecture({
      id: "2026-02-02", bookId: "a", from: 1, to: 10, kind: "continue",
      stints: [{ bookId: "a", from: 1, to: 10 }, { bookId: "b", from: 20, to: 30 }],
    }, [a, b]);
    expect(get("books", "a")?.page).toBe(11);
    expect(get("books", "b")?.page).toBe(31);
  });
});
