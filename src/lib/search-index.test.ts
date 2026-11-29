import { describe, expect, it } from "vitest";
import { buildIndex, searchIndexes, snippet, tokenise } from "./search-index";

const passages = (texts: string[], page0 = 1) => texts.map((text, i) => ({ page: page0 + i, text }));

describe("breaking text into words", () => {
  it("lowercases and drops the words that say nothing", () => {
    expect(tokenise("The Grace of God is Sufficient")).toEqual(["grace", "god", "sufficient"]);
  });

  it("keeps words inside apostrophes but not the apostrophes", () => {
    expect(tokenise("'Tis Calvin's own word")).toEqual(["tis", "calvin's", "word"]); // "own" is a stopword
  });

  it("drops stray page numbers but keeps real ones like years", () => {
    expect(tokenise("page 7 of 1559")).toEqual(["page", "1559"]);
  });

  it("copes with other alphabets rather than throwing them away", () => {
    expect(tokenise("χάρις and Gnade")).toEqual(["χάρις", "gnade"]);
  });
});

describe("finding the right passage", () => {
  const book = buildIndex("b1", passages([
    "Grace is the free favour of God toward sinners, unearned and unrepayable.",
    "The weather in Geneva was cold that winter and the roads were poor.",
    "Of grace we may say further that it precedes every good work in us.",
  ]));

  it("finds the passages that actually mention the thing", () => {
    const hits = searchIndexes([book], "grace");
    expect(hits.map(h => h.passage.page)).toEqual([1, 3]);
  });

  it("prefers a passage that answers more of the question", () => {
    const hits = searchIndexes([book], "grace favour sinners");
    expect(hits[0].passage.page).toBe(1);
  });

  it("gives nothing back for a question about something not in the book", () => {
    expect(searchIndexes([book], "submarines")).toHaveLength(0);
  });

  it("ignores a question made only of common words", () => {
    expect(searchIndexes([book], "the of and is")).toHaveLength(0);
  });

  it("counts a word worth less when it is in every passage", () => {
    const common = buildIndex("b2", passages(["grace here", "grace there", "grace everywhere"]));
    const rare = buildIndex("b3", passages(["grace alone", "nothing to see", "nothing at all"]));
    const hits = searchIndexes([common, rare], "grace");
    // The book where "grace" is rare has the more telling passage.
    expect(hits[0].bookId).toBe("b3");
  });

  it("searches across several books at once and says which is which", () => {
    const other = buildIndex("b4", passages(["Grace abounding to the chief of sinners."], 40));
    const hits = searchIndexes([book, other], "grace sinners");
    expect(new Set(hits.map(h => h.bookId))).toEqual(new Set(["b1", "b4"]));
    expect(hits.find(h => h.bookId === "b4")!.passage.page).toBe(40);
  });

  it("returns no more than it was asked for", () => {
    const big = buildIndex("b5", passages(Array.from({ length: 50 }, () => "grace and more grace")));
    expect(searchIndexes([big], "grace", 5)).toHaveLength(5);
  });

  it("keeps the page number the passage really came from", () => {
    const later = buildIndex("b6", passages(["nothing", "the grace of it"], 100));
    expect(searchIndexes([later], "grace")[0].passage.page).toBe(101);
  });
});

describe("showing a piece of what was found", () => {
  const long = "a".repeat(400) + " the doctrine of grace " + "b".repeat(400);

  it("cuts around the match rather than from the start", () => {
    const s = snippet(long, ["grace"]);
    expect(s).toContain("grace");
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(true);
  });

  it("gives the opening when nothing matched", () => {
    expect(snippet("A short passage.", ["missing"])).toBe("A short passage.");
  });

  it("does not add dots to something already short", () => {
    expect(snippet("Grace.", ["grace"])).toBe("Grace.");
  });
});

describe("cutting a reflowable book into passages", () => {
  it("keeps the chapter each passage came from and numbers them in order", async () => {
    const { passagesFromChapters } = await import("./lima");
    const long = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
    const out = passagesFromChapters([
      { title: "One", paras: [long(200), long(200), long(50)] },
      { title: "Two", paras: [long(100)] },
    ], 320);
    expect(out.map(p => p.label)).toEqual(["One", "One", "Two"]);
    // Pages follow where the words actually are, so they climb but need not climb by one:
    // a short chapter can share a page with the one before it, exactly as the reader shows it.
    expect(out[0].page).toBe(1);
    expect(out.map(p => p.page)).toEqual([...out.map(p => p.page)].sort((a, b) => a - b));
  });

  it("does not drop the last few paragraphs of a chapter", async () => {
    const { passagesFromChapters } = await import("./lima");
    const out = passagesFromChapters([{ title: "Only", paras: ["a short closing thought"] }], 320);
    expect(out).toHaveLength(1);
    expect(out[0].text).toBe("a short closing thought");
  });

  it("skips a chapter with nothing in it rather than making an empty passage", async () => {
    const { passagesFromChapters } = await import("./lima");
    expect(passagesFromChapters([{ title: "Empty", paras: [] }], 320)).toHaveLength(0);
  });
});

describe("spreading the answer across the shelves", () => {
  const many = buildIndex("busy", passages(Array.from({ length: 20 }, (_, i) => `grace appears here again, passage ${i}`)));
  const one = buildIndex("quiet", passages(["a single mention of grace"], 5));

  it("gives every book that mentions it a place, before any book gets a second helping", () => {
    const hits = searchIndexes([many, one], "grace", 6, 3);
    expect(hits.some(h => h.bookId === "quiet")).toBe(true);
    // The share each book is allowed comes first; only then is the rest filled in.
    expect(hits.slice(0, 4).filter(h => h.bookId === "busy").length).toBeLessThanOrEqual(3);
  });

  it("fills the room left over rather than returning less than was asked for", () => {
    expect(searchIndexes([many, one], "grace", 6, 3)).toHaveLength(6);
    expect(searchIndexes([many], "grace", 6, 3)).toHaveLength(6);
  });

  it("never returns the same passage twice", () => {
    const hits = searchIndexes([many], "grace", 10, 3);
    const seen = hits.map(h => `${h.bookId}:${h.passage.page}`);
    expect(new Set(seen).size).toBe(seen.length);
  });
});

describe("the pages Lima cites and the pages the reader shows", () => {
  /** The reader's own arithmetic, repeated here so the two are held to the same rule. */
  const readerPage = (wordsBefore: number, totalWords: number, totalPages: number) =>
    Math.max(1, Math.min(totalPages, Math.round((wordsBefore / totalWords) * totalPages) + 1));

  it("agree all the way through a long book", async () => {
    const { passagesFromChapters } = await import("./lima");
    const { epubPages } = await import("./books/epub");
    const para = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
    // Chapters of uneven length, which is what pulled the two apart before.
    const chapters = [
      { title: "One", paras: Array.from({ length: 12 }, () => para(170)) },
      { title: "Two", paras: Array.from({ length: 5 }, () => para(90)) },
      { title: "Three", paras: Array.from({ length: 20 }, () => para(200)) },
    ];
    const totalWords = chapters.reduce((n, c) => n + c.paras.reduce((m, p) => m + p.split(" ").length, 0), 0);
    const totalPages = epubPages(totalWords);
    const passages = passagesFromChapters(chapters);

    // Walk the book, tracking the real word offset of each passage.
    let before = 0;
    for (const p of passages) {
      expect(p.page).toBe(readerPage(before, totalWords, totalPages));
      before += p.text.split(" ").length;
    }
  });

  it("never cites a page beyond the end of the book", async () => {
    const { passagesFromChapters } = await import("./lima");
    const { epubPages } = await import("./books/epub");
    const chapters = [{ title: "Only", paras: Array.from({ length: 40 }, () => Array.from({ length: 200 }, (_, i) => `w${i}`).join(" ")) }];
    const totalPages = epubPages(40 * 200);
    for (const p of passagesFromChapters(chapters)) {
      expect(p.page).toBeGreaterThanOrEqual(1);
      expect(p.page).toBeLessThanOrEqual(totalPages);
    }
  });
});
