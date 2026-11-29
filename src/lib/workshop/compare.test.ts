import { describe, expect, it } from "vitest";
import { compareAsMarkdown, comparePages, diffWords } from "./compare";

const kinds = (changes: ReturnType<typeof diffWords>) => changes.map(c => `${c.kind[0]}:${c.text.trim()}`).filter(c => !c.endsWith(":"));

describe("what changed in a line", () => {
  it("sees nothing when nothing changed", () => {
    expect(diffWords("the same words", "the same words").every(c => c.kind === "same")).toBe(true);
  });

  it("finds a word put in", () => {
    expect(kinds(diffWords("the quick fox", "the quick brown fox"))).toContain("a:brown");
  });

  it("finds a word taken out", () => {
    expect(kinds(diffWords("the quick brown fox", "the quick fox"))).toContain("r:brown");
  });

  it("keeps what both still share, rather than calling it all new", () => {
    const changes = diffWords("one two three four", "one two THREE four");
    expect(changes.some(c => c.kind === "same" && c.text.includes("one two"))).toBe(true);
    expect(changes.some(c => c.kind === "same" && c.text.includes("four"))).toBe(true);
  });

  it("copes with one side being empty", () => {
    expect(kinds(diffWords("", "all new"))).toEqual(["a:all new"]);
    expect(kinds(diffWords("all gone", ""))).toEqual(["r:all gone"]);
  });

  it("calls it all changed when the two share nothing", () => {
    const changes = diffWords("alpha beta", "gamma delta");
    expect(changes.some(c => c.kind === "same")).toBe(false);
  });
});

describe("two documents, page by page", () => {
  it("leaves out the pages that are the same", () => {
    const result = comparePages(["one", "two", "three"], ["one", "TWO", "three"]);
    expect(result.pages.map(p => p.page)).toEqual([2]);
    expect(result.same).toBe(2);
  });

  it("counts what went in and what came out", () => {
    const result = comparePages(["the cat sat"], ["the big cat sat down"]);
    expect(result.added).toBe(2);
    expect(result.removed).toBe(0);
  });

  it("treats a page that only one of them has as all new, or all gone", () => {
    expect(comparePages(["a"], ["a", "brand new page"]).pages[0].page).toBe(2);
    expect(comparePages(["a", "gone page"], ["a"]).pages[0].removed).toBe(2);
  });

  it("does not care about spacing a layout changed", () => {
    expect(comparePages(["the  same\n words"], ["the same words"]).pages).toHaveLength(0);
  });

  it("says so plainly when the two are the same", () => {
    expect(compareAsMarkdown(comparePages(["x"], ["x"]), ["a.pdf", "b.pdf"])).toContain("The two are the same.");
  });

  it("marks what went in and what came out, for reading", () => {
    const md = compareAsMarkdown(comparePages(["the cat"], ["the big cat"]), ["before.pdf", "after.pdf"]);
    expect(md).toContain("before.pdf → after.pdf");
    expect(md).toContain("**+");
  });
});
