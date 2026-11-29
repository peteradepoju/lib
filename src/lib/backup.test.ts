import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { BACKUP_VERSION, BackupError, booksAsCsv, highlightsAsMarkdown, makeBackup, readBackup, restoreBackup } from "./backup";
import type { Book, Highlight } from "./model";
import { _reset, create, get, put } from "./store";

const book = (id: string, over: Partial<Book> = {}): Book => ({
  id, title: `Book ${id}`, author: "An Author", format: "pdf", shelf: "active",
  position: 0, page: 1, pages: 100, bookmarks: [], tags: [], addedAt: 1, ...over,
});

beforeEach(() => _reset());

describe("taking the library out", () => {
  it("carries the catalogue and says what is in it", () => {
    create("books", book("a"));
    create("books", book("b"));
    create("highlights", { id: "h1", bookId: "a", page: 3, text: "words", color: "yellow", at: 1 } as Highlight);
    const b = makeBackup();
    expect(b.app).toBe("lib");
    expect(b.counts.books).toBe(2);
    expect(b.counts.highlights).toBe(1);
    expect(b.data.books).toBeDefined();
  });

  it("does not count what has been deleted", () => {
    create("books", book("a"));
    put("books", "a", { deleted: true } as never);
    expect(makeBackup().counts.books).toBe(0);
  });
});

describe("letting a backup back in", () => {
  it("refuses a file that is not one of ours", () => {
    expect(() => readBackup("not json at all")).toThrow(BackupError);
    expect(() => readBackup(JSON.stringify({ app: "something-else", data: {} }))).toThrow(BackupError);
    expect(() => readBackup(JSON.stringify({ app: "lib" }))).toThrow(BackupError);
  });

  it("refuses one written by a newer lib than this", () => {
    const newer = JSON.stringify({ app: "lib", v: BACKUP_VERSION + 1, data: {} });
    expect(() => readBackup(newer)).toThrow(/newer lib/);
  });

  it("takes one of ours", () => {
    create("books", book("a"));
    const text = JSON.stringify(makeBackup());
    expect(readBackup(text).counts.books).toBe(1);
  });

  it("puts back what is missing", async () => {
    create("books", book("a", { title: "Confessions" }));
    const saved = JSON.parse(JSON.stringify(makeBackup()));
    _reset();
    expect(get("books", "a")).toBeUndefined();
    await restoreBackup(saved);
    expect(get("books", "a")!.title).toBe("Confessions");
  });

  it("never undoes something newer than the backup", async () => {
    create("books", book("a", { title: "Old name" }));
    const saved = JSON.parse(JSON.stringify(makeBackup()));
    put("books", "a", { title: "New name" });
    await restoreBackup(saved);
    // The newer edit stands: a restore puts back what is gone, it does not turn time back.
    expect(get("books", "a")!.title).toBe("New name");
  });

  it("leaves books the backup never knew about alone", async () => {
    create("books", book("a"));
    const saved = JSON.parse(JSON.stringify(makeBackup()));
    create("books", book("b", { title: "Added later" }));
    await restoreBackup(saved);
    expect(get("books", "b")!.title).toBe("Added later");
  });

  it("brings a deleted book back as deleted, not as a book", async () => {
    create("books", book("a"));
    put("books", "a", { deleted: true } as never);
    const saved = JSON.parse(JSON.stringify(makeBackup()));
    _reset();
    await restoreBackup(saved);
    expect(get("books", "a")).toBeUndefined();
  });
});

describe("what you marked, as something readable", () => {
  it("groups by book, in page order, with notes and the colour", () => {
    const books = [book("a", { title: "Confessions", author: "Augustine" })];
    const md = highlightsAsMarkdown(books, [
      { id: "h2", bookId: "a", page: 40, text: "later", color: "green", at: 2 } as Highlight,
      { id: "h1", bookId: "a", page: 12, text: "earlier", color: "yellow", note: "a thought", at: 1 } as Highlight,
    ]);
    expect(md).toContain("## Confessions — Augustine");
    expect(md.indexOf("earlier")).toBeLessThan(md.indexOf("later"));
    expect(md).toContain("**Note:** a thought");
    expect(md).toContain("page 12 · yellow");
  });

  it("leaves out a book with nothing marked in it", () => {
    const md = highlightsAsMarkdown([book("a"), book("b", { title: "Untouched" })],
      [{ id: "h", bookId: "a", page: 1, text: "x", color: "yellow", at: 1 } as Highlight]);
    expect(md).not.toContain("Untouched");
  });
});

describe("the catalogue as a table", () => {
  it("quotes a title with a comma in it rather than breaking the row", () => {
    const csv = booksAsCsv([book("a", { title: 'Hello, "friend"', tags: ["x", "y"] })]);
    const row = csv.split("\n")[1];
    expect(row).toContain('"Hello, ""friend"""');
    expect(row).toContain("x; y");
  });

  it("writes dates as dates and leaves blanks blank", () => {
    const csv = booksAsCsv([book("a", { addedAt: Date.parse("2026-03-01T00:00:00Z") })]);
    expect(csv).toContain("2026-03-01");
    expect(csv.split("\n")[1].endsWith(",")).toBe(true); // no review
  });
});
