import { describe, expect, it } from "vitest";
import { deckPrompt, parseDeck } from "./deck";

const OUTLINE = `
TITLE: Ownership and Access
SUBTITLE: What Catalyst owns, and how access ends

SECTION: What is covered

SLIDE: Catalyst Materials
- Source code, its history, tests and database design
- All data held or processed in Catalyst Ops
-- Client, contact and payment records
-- The sample data made for Catalyst
NOTES: This is the widest of the definitions. Everything made in the course of the work is caught by it.

SLIDE: Credentials
- Passwords, API keys, access tokens
- Recovery codes
NOTES: Worth pausing here. Credentials are singled out because losing them is how access survives a departure.
`;

describe("reading back the outline Lima writes", () => {
  const { title, slides } = parseDeck(OUTLINE);

  it("opens with a title slide carrying the subtitle", () => {
    expect(title).toBe("Ownership and Access");
    expect(slides[0]).toMatchObject({
      title: "Ownership and Access",
      layout: "title",
      body: ["What Catalyst owns, and how access ends"],
    });
  });

  it("makes a divider of its own out of a section", () => {
    expect(slides[1]).toMatchObject({ title: "What is covered", layout: "section" });
    expect(slides[1].bullets ?? []).toHaveLength(0);
  });

  it("keeps sub-points under the point they sit beneath", () => {
    expect(slides[2].bullets).toEqual([
      { text: "Source code, its history, tests and database design", level: 0 },
      { text: "All data held or processed in Catalyst Ops", level: 0 },
      { text: "Client, contact and payment records", level: 1 },
      { text: "The sample data made for Catalyst", level: 1 },
    ]);
  });

  it("gives every slide its words in plain form too, for anything that only knows about those", () => {
    expect(slides[2].body[0]).toBe("Source code, its history, tests and database design");
  });

  it("keeps what the speaker is to say", () => {
    expect(slides[2].notes).toMatch(/widest of the definitions/);
    expect(slides[3].notes).toMatch(/^Worth pausing here\./);
  });

  it("builds the deck in the order it was written", () => {
    expect(slides.map(s => s.layout)).toEqual(["title", "section", "bullets", "bullets"]);
  });
});

describe("an outline that does not come back perfectly", () => {
  it("ignores a preamble, which is the commonest way it goes wrong", () => {
    const { slides } = parseDeck("Certainly! Here is your deck:\n\nTITLE: A Talk\nSLIDE: One\n- a point\n");
    expect(slides.map(s => s.title)).toEqual(["A Talk", "One"]);
  });

  it("strips the decoration a model adds when it forgets not to", () => {
    const { slides } = parseDeck("**TITLE:** A Talk\n## SLIDE: One\n* a point\n");
    expect(slides[0].title).toBe("A Talk");
    expect(slides[1].body).toEqual(["a point"]);
  });

  it("reads indentation as a sub-point when the dashes do not say so", () => {
    const { slides } = parseDeck("SLIDE: One\n- top\n  - under it\n");
    expect(slides[0].bullets).toEqual([{ text: "top", level: 0 }, { text: "under it", level: 1 }]);
  });

  it("gathers a note that runs over several lines", () => {
    const { slides } = parseDeck("SLIDE: One\n- a point\nNOTES: First sentence.\nAnd the rest of it.\n");
    expect(slides[0].notes).toBe("First sentence. And the rest of it.");
  });

  it("does not let a stray note swallow the next slide", () => {
    const { slides } = parseDeck("SLIDE: One\nNOTES: Something.\n\nSLIDE: Two\n- a point\n");
    expect(slides.map(s => s.title)).toEqual(["One", "Two"]);
    expect(slides[0].notes).toBe("Something.");
  });

  it("finds a home for bullets that arrive before any slide title", () => {
    const { slides } = parseDeck("- an orphan\n- another\n");
    expect(slides).toHaveLength(1);
    expect(slides[0].body).toEqual(["an orphan", "another"]);
  });

  it("gives back nothing rather than something broken when the answer is useless", () => {
    expect(parseDeck("").slides).toEqual([]);
    expect(parseDeck("I am afraid I cannot help with that.").slides).toEqual([]);
  });

  it("drops an empty slide rather than writing a blank one", () => {
    expect(parseDeck("SLIDE:\nSLIDE: Real\n- a point\n").slides.map(s => s.title)).toEqual(["Real"]);
  });
});

describe("what Lima is asked", () => {
  it("asks for a count that follows the length chosen", () => {
    expect(deckPrompt("f.pdf", "words", "brief", "")).toMatch(/about 8 slides/);
    expect(deckPrompt("f.pdf", "words", "thorough", "")).toMatch(/about 22 slides/);
  });

  it("passes on who the talk is for, and says nothing when nobody was named", () => {
    expect(deckPrompt("f.pdf", "words", "standard", "new engineers")).toMatch(/It is for: new engineers/);
    expect(deckPrompt("f.pdf", "words", "standard", "   ")).not.toMatch(/It is for/);
  });

  it("carries the document's name and its words", () => {
    const p = deckPrompt("Agreement.pdf", "THE WORDS OF THE DOCUMENT", "standard", "");
    expect(p).toMatch(/called Agreement\.pdf/);
    expect(p).toMatch(/THE WORDS OF THE DOCUMENT/);
  });
});
