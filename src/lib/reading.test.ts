import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { localDay, type Book } from "./model";
import {
  addPdfHighlight, addTextHighlight, highlightsFor, logReading, markFinished,
  readingStreak, saveProgress, secondsByDay, setHighlightNote, toggleBookmark,
} from "./reading";
import { DEVICE, _reset, all, create, get } from "./store";

const book = (id: string, over: Partial<Book> = {}) =>
  create("books", { id, title: id, author: "", format: "pdf", shelf: "active", position: 0, page: 1, bookmarks: [], tags: [], addedAt: 1, ...over } as Book);

const dayBefore = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return localDay(d); };

beforeEach(() => _reset());

describe("keeping your place", () => {
  it("saves the page and starts the clock the first time", () => {
    book("b1");
    saveProgress("b1", 42);
    const b = get("books", "b1")!;
    expect(b.page).toBe(42);
    expect(b.startedAt).toBeTruthy();
    expect(b.lastReadAt).toBeTruthy();
  });

  it("does not move the start date on later readings", () => {
    book("b1", { startedAt: 1000 });
    saveProgress("b1", 10);
    expect(get("books", "b1")!.startedAt).toBe(1000);
  });

  it("writes nothing when the page has not changed", () => {
    book("b1", { page: 7 });
    saveProgress("b1", 7);
    expect(get("books", "b1")!.lastReadAt).toBeUndefined();
  });
});

describe("the reading log", () => {
  it("adds time to today rather than replacing it", () => {
    logReading("b1", 60, 2);
    logReading("b1", 30, 1);
    const row = all("readingLog")[0];
    expect(row.seconds).toBe(90);
    expect(row.pages).toBe(3);
  });

  it("keeps one record per device, so two devices cannot overwrite each other", () => {
    logReading("b1", 60, 1);
    expect(all("readingLog")[0].id).toBe(`b1:${localDay()}:${DEVICE}`);
    // What another device's record looks like after it syncs in.
    create("readingLog", { id: `b1:${localDay()}:other`, bookId: "b1", day: localDay(), seconds: 120, pages: 4 });
    expect(secondsByDay().get(localDay())).toBe(180);
  });

  it("ignores an empty stretch", () => {
    logReading("b1", 0, 0);
    expect(all("readingLog")).toHaveLength(0);
  });
});

describe("the streak", () => {
  it("counts days in a row up to today", () => {
    const days = new Map([[localDay(), 100], [dayBefore(1), 100], [dayBefore(2), 100]]);
    expect(readingStreak(days)).toBe(3);
  });

  it("does not break just because today has not happened yet", () => {
    const days = new Map([[dayBefore(1), 100], [dayBefore(2), 100]]);
    expect(readingStreak(days)).toBe(2);
  });

  it("stops at a gap", () => {
    const days = new Map([[localDay(), 100], [dayBefore(1), 100], [dayBefore(3), 100]]);
    expect(readingStreak(days)).toBe(2);
  });

  it("is zero when nothing has been read", () => {
    expect(readingStreak(new Map())).toBe(0);
  });
});

describe("highlights", () => {
  it("keeps boxes for a PDF and a character range for a reflowable book", () => {
    addPdfHighlight("b1", 3, [[0.1, 0.2, 0.3, 0.02]], "a line", "yellow");
    addTextHighlight("b1", 5, 2, 7, 10, 24, "another line", "green", "worth remembering");
    const [pdf, text] = highlightsFor("b1");
    expect(pdf.rects).toHaveLength(1);
    expect(pdf.ch).toBeUndefined();
    expect(text.from).toBe(10);
    expect(text.note).toBe("worth remembering");
  });

  it("sorts by page, then by when they were made", () => {
    addPdfHighlight("b1", 9, [], "late", "yellow");
    addPdfHighlight("b1", 2, [], "early", "yellow");
    expect(highlightsFor("b1").map(h => h.text)).toEqual(["early", "late"]);
  });

  it("keeps one book's highlights out of another's", () => {
    addPdfHighlight("b1", 1, [], "mine", "yellow");
    addPdfHighlight("b2", 1, [], "theirs", "yellow");
    expect(highlightsFor("b1").map(h => h.text)).toEqual(["mine"]);
  });

  it("can have its note cleared, not just changed", () => {
    const h = addPdfHighlight("b1", 1, [], "x", "yellow", "first thought");
    setHighlightNote(h.id, "   ");
    expect(get("highlights", h.id)!.note).toBe("");
  });
});

describe("bookmarks and finishing", () => {
  it("adds, keeps in order, and takes away again", () => {
    book("b1");
    expect(toggleBookmark("b1", 12)).toBe(true);
    toggleBookmark("b1", 4);
    expect(get("books", "b1")!.bookmarks).toEqual([4, 12]);
    expect(toggleBookmark("b1", 12)).toBe(false);
    expect(get("books", "b1")!.bookmarks).toEqual([4]);
  });

  it("moves a finished book to the right shelf and dates it", () => {
    book("b1");
    markFinished("b1");
    const b = get("books", "b1")!;
    expect(b.shelf).toBe("finished");
    expect(b.finishedAt).toBeTruthy();
  });
});
