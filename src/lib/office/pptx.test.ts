import { describe, expect, it } from "vitest";
import { readPptx, SlideError, writePptx } from "./pptx";
import { rowsFromText, wrap } from "./convert";

describe("a deck, written and read back", () => {
  const deck = {
    slides: [
      { title: "On Libraries", body: ["A library is an order laid upon books.", "Not a heap of them."] },
      { title: "Keeping", body: ["Shelves", "Sections", "A catalogue"] },
    ],
  };

  it("keeps every slide, its title and its words", async () => {
    const blob = writePptx(deck);
    const back = readPptx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.slides).toHaveLength(2);
    expect(back.slides[0].title).toBe("On Libraries");
    expect(back.slides[0].body).toEqual(deck.slides[0].body);
    expect(back.slides[1].body).toEqual(["Shelves", "Sections", "A catalogue"]);
  });

  it("keeps the slides in order", async () => {
    const blob = writePptx(deck);
    const back = readPptx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.slides.map(s => s.title)).toEqual(["On Libraries", "Keeping"]);
  });

  it("keeps characters XML would otherwise choke on", async () => {
    const blob = writePptx({ slides: [{ title: 'Fish & "Chips" <here>', body: ["a < b & c"] }] });
    const back = readPptx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.slides[0].title).toBe('Fish & "Chips" <here>');
    expect(back.slides[0].body[0]).toBe("a < b & c");
  });

  it("copes with a slide that has a title and nothing else", async () => {
    const blob = writePptx({ slides: [{ title: "Just a title", body: [] }] });
    const back = readPptx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.slides[0].title).toBe("Just a title");
  });

  it("refuses a deck with no slides, and a file that is not one", () => {
    expect(() => writePptx({ slides: [] })).toThrow(SlideError);
    expect(() => readPptx(new TextEncoder().encode("not a zip"))).toThrow(SlideError);
  });
});

describe("breaking a line to fit", () => {
  // A stand-in for a real font: every character the same width.
  const font = { widthOfTextAtSize: (t: string, s: number) => t.length * s * 0.5 };

  it("breaks between words, not through them, and fills each line", () => {
    // Each character is 5 wide here, so 50 holds ten of them: "three four" fits exactly.
    expect(wrap("one two three four", font, 10, 50)).toEqual(["one two", "three four"]);
    expect(wrap("one two three four five", font, 10, 40)).toEqual(["one two", "three", "four", "five"]);
  });

  it("keeps a line that already fits", () => {
    expect(wrap("short", font, 10, 200)).toEqual(["short"]);
  });

  it("breaks a single word too long for the line rather than letting it run off", () => {
    const lines = wrap("supercalifragilistic", font, 10, 50);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("")).toBe("supercalifragilistic");
  });

  it("keeps the paragraph breaks it was given", () => {
    expect(wrap("one\ntwo", font, 10, 200)).toEqual(["one", "two"]);
  });

  it("gives one empty line for nothing, rather than nothing at all", () => {
    expect(wrap("", font, 10, 100)).toEqual([""]);
  });
});

describe("finding columns in a page of text", () => {
  it("takes a run of spaces for a column edge", () => {
    expect(rowsFromText("Title     Year   Rating")).toEqual([["Title", "Year", "Rating"]]);
  });

  it("leaves a sentence alone, because single spaces are not columns", () => {
    expect(rowsFromText("a normal sentence of prose")).toEqual([["a normal sentence of prose"]]);
  });

  it("skips the blank lines between rows", () => {
    expect(rowsFromText("a  b\n\n\nc  d")).toEqual([["a", "b"], ["c", "d"]]);
  });

  it("keeps a row that has fewer columns than the others", () => {
    expect(rowsFromText("a  b  c\nd  e")).toEqual([["a", "b", "c"], ["d", "e"]]);
  });
});
