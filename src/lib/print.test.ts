import { describe, expect, it } from "vitest";
import { describeRange, highlightsToPrint, parseRange, printableAsText, PrintError } from "./print";
import type { Book, Highlight } from "./model";

const book = (over: Partial<Book> = {}): Book => ({
  id: "b1", title: "Confessions", author: "Augustine", format: "pdf", shelf: "active",
  position: 0, page: 1, pages: 200, bookmarks: [], tags: [], addedAt: 1, ...over,
});
const hl = (over: Partial<Highlight>): Highlight =>
  ({ id: "h", bookId: "b1", page: 1, text: "some words", color: "yellow", at: 1, ...over });

describe("reading a page range the way a person types one", () => {
  it("takes a single page", () => expect(parseRange("12", 200)).toEqual([12]));
  it("takes a span", () => expect(parseRange("3-6", 200)).toEqual([3, 4, 5, 6]));
  it("takes an en dash, because that is what a book uses", () => expect(parseRange("3–5", 200)).toEqual([3, 4, 5]));
  it("takes several, however they are separated", () => {
    expect(parseRange("4, 9 15-17", 200)).toEqual([4, 9, 15, 16, 17]);
  });
  it("sorts them and drops repeats", () => expect(parseRange("9, 3, 3, 4-5", 200)).toEqual([3, 4, 5, 9]));
  it("turns a backwards span the right way round", () => expect(parseRange("8-5", 200)).toEqual([5, 6, 7, 8]));
  it("stops at the end of the book", () => expect(parseRange("198-500", 200)).toEqual([198, 199, 200]));
  it("ignores page nought, a stray minus, and anything that is not a page at all", () => {
    expect(parseRange("0, -4, abc, 7", 200)).toEqual([7]);
  });
  it("gives nothing for nothing", () => expect(parseRange("   ", 200)).toEqual([]));
});

describe("saying a range back", () => {
  it("joins what runs together and lists what does not", () => {
    expect(describeRange([1, 2, 3, 7, 9, 10])).toBe("1–3, 7, 9–10");
  });
  it("says a single page plainly", () => expect(describeRange([5])).toBe("5"));
  it("says nothing when there is nothing", () => expect(describeRange([])).toBe("nothing"));
});

describe("printing what you marked", () => {
  it("puts them in page order, with notes and the colour named", () => {
    const sheet = highlightsToPrint(book(), [
      hl({ id: "b", page: 40, text: "later words" }),
      hl({ id: "a", page: 12, text: "earlier words", note: "worth keeping", color: "green" }),
    ]);
    expect(sheet.blocks.map(b => b.page)).toEqual([12, 40]);
    expect(sheet.blocks[0].note).toBe("worth keeping");
    expect(sheet.blocks[0].colour).toBe("Green");
    expect(sheet.subtitle).toContain("Augustine");
    expect(sheet.subtitle).toContain("2 highlights");
  });

  it("says so rather than printing an empty sheet", () => {
    expect(() => highlightsToPrint(book(), [])).toThrow(PrintError);
  });

  it("counts one highlight as one", () => {
    expect(highlightsToPrint(book(), [hl({})]).subtitle).toContain("1 highlight");
  });
});

describe("keeping it as words", () => {
  it("carries the page and the note through", () => {
    const text = printableAsText(highlightsToPrint(book(), [hl({ page: 12, note: "a thought" })]));
    expect(text).toContain("Confessions");
    expect(text).toContain("Note: a thought");
    expect(text).toContain("[page 12, yellow]");
  });
});
