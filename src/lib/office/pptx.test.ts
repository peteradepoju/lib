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

describe("a deck with sections, sub-points and notes", () => {
  const deck = {
    slides: [
      { title: "Ownership and Access", body: ["What Catalyst owns"], layout: "title" as const },
      { title: "What is covered", body: [], layout: "section" as const },
      {
        title: "Catalyst Materials",
        body: ["Source code", "Client records"],
        bullets: [{ text: "Source code", level: 0 }, { text: "Client records", level: 1 }],
        notes: "This is the widest of the definitions.",
        layout: "bullets" as const,
      },
    ],
  };

  const parts = async () => {
    const { unzipSync } = await import("fflate");
    return unzipSync(new Uint8Array(await writePptx(deck).arrayBuffer()));
  };

  it("comes back with every slide and its words", async () => {
    const back = readPptx(new Uint8Array(await writePptx(deck).arrayBuffer()));
    expect(back.slides.map(s => s.title)).toEqual(["Ownership and Access", "What is covered", "Catalyst Materials"]);
    expect(back.slides[2].body).toEqual(["Source code", "Client records"]);
  });

  it("brings the speaker's notes back with the slide they belong to", async () => {
    const back = readPptx(new Uint8Array(await writePptx(deck).arrayBuffer()));
    expect(back.slides[2].notes).toBe("This is the widest of the definitions.");
    expect(back.slides[0].notes).toBeUndefined();
  });

  it("remembers which points sat under which", async () => {
    const back = readPptx(new Uint8Array(await writePptx(deck).arrayBuffer()));
    expect(back.slides[2].bullets).toEqual([{ text: "Source code" }, { text: "Client records", level: 1 }]);
  });

  it("writes a notes part only for the slide that has notes", async () => {
    const files = Object.keys(await parts());
    expect(files).toContain("ppt/notesSlides/notesSlide3.xml");
    expect(files).not.toContain("ppt/notesSlides/notesSlide1.xml");
    expect(files).toContain("ppt/notesMasters/notesMaster1.xml");
  });

  it("declares every part it writes, which is what a reader checks first", async () => {
    const files = await parts();
    const types = new TextDecoder().decode(files["[Content_Types].xml"]);
    for (const path of Object.keys(files)) {
      if (!path.endsWith(".xml") || path === "[Content_Types].xml" || path.includes("_rels")) continue;
      expect(types, path).toContain(`PartName="/${path}"`);
    }
  });

  it("points at its notes master, and the slide points at its notes", async () => {
    const files = await parts();
    const read = (p: string) => new TextDecoder().decode(files[p]);
    expect(read("ppt/presentation.xml")).toContain("<p:notesMasterIdLst>");
    expect(read("ppt/_rels/presentation.xml.rels")).toContain("notesMasters/notesMaster1.xml");
    expect(read("ppt/slides/_rels/slide3.xml.rels")).toContain("notesSlides/notesSlide3.xml");
    expect(read("ppt/slides/_rels/slide1.xml.rels")).not.toContain("notesSlide");
    // The notes part must point back at its slide, or PowerPoint cannot pair them up.
    expect(read("ppt/notesSlides/_rels/notesSlide3.xml.rels")).toContain("../slides/slide3.xml");
  });

  it("leaves the notes master out entirely when nothing has notes", async () => {
    const { unzipSync } = await import("fflate");
    const plain = writePptx({ slides: [{ title: "Alone", body: ["a point"] }] });
    const files = Object.keys(unzipSync(new Uint8Array(await plain.arrayBuffer())));
    expect(files.some(f => f.includes("notes"))).toBe(false);
  });

  it("writes xml that is at least well formed, tag for tag", async () => {
    // Not a schema check — but an unclosed tag is the way a hand-written part goes wrong, and it
    // is the difference between a deck that opens and one PowerPoint calls corrupt.
    for (const [path, bytes] of Object.entries(await parts())) {
      if (!path.endsWith(".xml") && !path.endsWith(".rels")) continue;
      const xml = new TextDecoder().decode(bytes);
      const stack: string[] = [];
      for (const [, closing, name, selfish] of xml.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)[^>]*?(\/?)>/g)) {
        if (/^<\?|^<!/.test(name)) continue;
        if (selfish) continue;
        if (closing) expect(stack.pop(), `${path}: </${name}>`).toBe(name);
        else stack.push(name);
      }
      expect(stack, `${path}: left open`).toEqual([]);
    }
  });

  it("gives a title slide its subtitle and a section slide nothing but its name", async () => {
    const files = await parts();
    const read = (p: string) => new TextDecoder().decode(files[p]);
    expect(read("ppt/slides/slide1.xml")).toContain('type="ctrTitle"');
    expect(read("ppt/slides/slide1.xml")).toContain("What Catalyst owns");
    expect(read("ppt/slides/slide2.xml")).not.toContain('type="body"');
  });
});
