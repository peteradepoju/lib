import { describe, expect, it } from "vitest";
import { partsFromLabels, parsePartLines, partMinutes } from "./parts";
import type { Passage } from "./search-index";

const p = (page: number, label?: string): Passage => ({ page, text: `words on ${page}`, label });

describe("a book's own chapters", () => {
  it("turns runs of one chapter into one part, ending where the next begins", () => {
    const parts = partsFromLabels("b", [p(1, "One"), p(2, "One"), p(3, "One"), p(4, "Two"), p(5, "Two"), p(9, "Three"), p(10, "Three")], 12);
    expect(parts.map(x => [x.title, x.from, x.to])).toEqual([
      ["One", 1, 3],
      ["Two", 4, 8],
      ["Three", 9, 12],
    ]);
  });

  it("gives up when the book has no chapter names, rather than inventing one part for all of it", () => {
    expect(partsFromLabels("b", [p(1), p(2), p(3)], 10)).toEqual([]);
  });

  it("gives up on a book that is one single chapter: that is the same as no map at all", () => {
    expect(partsFromLabels("b", [p(1, "All of it"), p(2, "All of it")], 9)).toEqual([]);
  });

  it("folds a sliver of front matter into what follows it, not into its own reading day", () => {
    // "Title page" is one page — nobody's day ends there.
    const parts = partsFromLabels("b", [p(1, "Title page"), p(2, "Chapter one"), p(8, "Chapter two"), p(20, "End")], 30);
    expect(parts.map(x => x.title)).toEqual(["Chapter one", "Chapter two", "End"]);
    expect(parts[0].from).toBe(1);
  });

  it("numbers the parts in order, so the plan can walk them", () => {
    const parts = partsFromLabels("b", [p(1, "a"), p(5, "b"), p(9, "c")], 14);
    expect(parts.map(x => x.n)).toEqual([0, 1, 2]);
    expect(parts.map(x => x.id)).toEqual(["b:0", "b:1", "b:2"]);
  });
});

describe("reading Lima's list of parts", () => {
  it("takes plain lines", () => {
    const parts = parsePartLines("b", "1 — Beginnings\n30 — The argument turns\n80 — What follows", 120);
    expect(parts.map(x => [x.from, x.to, x.title])).toEqual([
      [1, 29, "Beginnings"],
      [30, 79, "The argument turns"],
      [80, 120, "What follows"],
    ]);
  });

  it("survives a model that numbers, bullets and pads its list", () => {
    const parts = parsePartLines("b", "Here you go:\n\n1. p. 1 - Opening\n* 40: Middle\n- Page 90 — Close\n\nHope that helps.", 100);
    expect(parts.map(x => x.title)).toEqual(["Opening", "Middle", "Close"]);
  });

  it("drops a page beyond the end of the book rather than planning days that do not exist", () => {
    const parts = parsePartLines("b", "1 — Start\n50 — Middle\n900 — Nowhere", 100);
    expect(parts.map(x => x.from)).toEqual([1, 50]);
  });

  it("drops a line that goes backwards, which is a mis-read line and not a part", () => {
    const parts = parsePartLines("b", "1 — Start\n60 — Middle\n30 — Backwards\n80 — End", 100);
    expect(parts.map(x => x.from)).toEqual([1, 60, 80]);
  });

  it("returns nothing when it could only find one part, which is not a map", () => {
    expect(parsePartLines("b", "all of it is one thing\n1 — Everything", 100)).toEqual([]);
  });

  it("strips quotes a model puts round its titles", () => {
    expect(parsePartLines("b", '1 — "Opening"\n20 — “Closing”', 40).map(x => x.title)).toEqual(["Opening", "Closing"]);
  });
});

describe("how long a part takes", () => {
  it("counts both end pages", () => {
    expect(partMinutes({ from: 10, to: 10 })).toBe(2);
    expect(partMinutes({ from: 1, to: 10 })).toBe(20);
  });
});

describe("the end of a book", () => {
  it("gives the last chapter the rest of the book, instead of its own first page", () => {
    // Without this the last chapter is one page long, short enough to be folded away, and every
    // book quietly loses its ending.
    const parts = partsFromLabels("b", [p(1, "One"), p(40, "Two"), p(90, "Three")], 140);
    expect(parts[parts.length - 1]).toMatchObject({ title: "Three", from: 90, to: 140 });
  });

  it("does the same for Lima's list", () => {
    const parts = parsePartLines("b", "1 — One\n40 — Two\n90 — Three", 140);
    expect(parts[parts.length - 1]).toMatchObject({ title: "Three", from: 90, to: 140 });
  });
});
