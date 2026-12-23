import { describe, expect, it } from "vitest";
import { parseMarkdown, structurePrompt, tablesFrom, toMarkdown } from "./structure";

const kinds = (md: string) => parseMarkdown(md).map(b => b.kind);
/** The first block, insisted upon as a table, so the rows can be looked at. */
const table = (md: string) => {
  const [block] = parseMarkdown(md);
  if (block?.kind !== "table") throw new Error(`expected a table, got ${block?.kind ?? "nothing"}`);
  return block;
};
const texts = (md: string) => parseMarkdown(md).map(b => b.text);

describe("giving a document its shape back", () => {
  it("reads headings at the level they were written", () => {
    expect(kinds("# One\n## Two\n### Three")).toEqual(["h1", "h2", "h3"]);
  });

  it("does not go deeper than the three levels a document can write", () => {
    expect(kinds("#### Four\n##### Five")).toEqual(["h3", "h3"]);
  });

  it("joins the lines of a paragraph, which is the whole point of the exercise", () => {
    expect(texts("A sentence that was\nbroken across two lines.")).toEqual(["A sentence that was broken across two lines."]);
  });

  it("keeps two paragraphs apart", () => {
    expect(texts("First one.\n\nSecond one.")).toEqual(["First one.", "Second one."]);
  });

  it("takes a list however it was marked", () => {
    expect(kinds("- a\n* b\n+ c\n1. d\n2) e")).toEqual(["li", "li", "li", "li", "li"]);
    expect(texts("1. first\n2. second")).toEqual(["first", "second"]);
  });

  it("takes a quotation", () => {
    expect(parseMarkdown("> said so")).toEqual([{ kind: "quote", text: "said so" }]);
  });

  it("drops the decoration rather than leaving it in the words", () => {
    expect(texts("**bold** and *slanted* and `code` and [a link](http://x)"))
      .toEqual(["bold and slanted and code and a link"]);
  });

  it("leaves a rule out instead of making a paragraph of it", () => {
    expect(kinds("one\n\n---\n\ntwo")).toEqual(["p", "p"]);
  });
});

describe("tables, which are what a spreadsheet is after", () => {
  const TABLE = "| Item | Cost |\n| --- | --- |\n| Paper | 12 |\n| Ink | 40 |";

  it("reads a table into rows", () => {
    expect(table(TABLE).rows).toEqual([["Item", "Cost"], ["Paper", "12"], ["Ink", "40"]]);
  });

  it("reads one written without the outer bars", () => {
    expect(table("Item | Cost\n--- | ---\nPaper | 12").rows).toEqual([["Item", "Cost"], ["Paper", "12"]]);
  });

  it("takes the alignment row Markdown allows", () => {
    expect(table("| A | B |\n|:--- | ---:|\n| 1 | 2 |").rows).toEqual([["A", "B"], ["1", "2"]]);
  });

  it("squares off a ragged row, which would otherwise make a sheet that does not line up", () => {
    expect(table("| A | B | C |\n| --- | --- | --- |\n| 1 |").rows[1]).toEqual(["1", "", ""]);
  });

  it("does not take a sentence with a bar in it for a table", () => {
    expect(kinds("this | that, and nothing under it")).toEqual(["p"]);
  });

  it("names each table from the heading above it", () => {
    expect(tablesFrom(parseMarkdown(`## What it cost\n${TABLE}`))[0].name).toBe("What it cost");
  });

  it("numbers a table that has no heading of its own", () => {
    expect(tablesFrom(parseMarkdown(TABLE))[0].name).toBe("Table 1");
  });

  it("does not give one heading to two tables", () => {
    const found = tablesFrom(parseMarkdown(`## Costs\n${TABLE}\n\n${TABLE}`));
    expect(found.map(t => t.name)).toEqual(["Costs", "Table 2"]);
  });

  it("ends a table where the prose starts again", () => {
    const blocks = parseMarkdown(`${TABLE}\n\nAnd a sentence after it.`);
    expect(blocks.map(b => b.kind)).toEqual(["table", "p"]);
  });
});

describe("the ways a model strays from what it was asked", () => {
  it("does not swallow the document in a code fence", () => {
    expect(texts("```\nkept\n```\nalso kept")).toEqual(["kept", "also kept"]);
  });

  it("ignores blank lines at either end", () => {
    expect(parseMarkdown("\n\n\nonly this\n\n\n")).toHaveLength(1);
  });

  it("gives back nothing for nothing", () => {
    expect(parseMarkdown("")).toEqual([]);
    expect(parseMarkdown("   \n\n  ")).toEqual([]);
  });
});

describe("back to Markdown again", () => {
  it("survives the round trip", () => {
    const md = "# Title\n\nA paragraph.\n\n- a point\n\n> a quotation\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n";
    expect(parseMarkdown(toMarkdown(parseMarkdown(md)))).toEqual(parseMarkdown(md));
  });
});

describe("what Lima is told", () => {
  it("forbids summarising in the strongest terms it can", () => {
    const p = structurePrompt("f.pdf", "words", false);
    expect(p).toMatch(/Do not summarise/);
    expect(p).toMatch(/mend words split with a/);
  });

  it("asks for the tables alone when that is all that is wanted", () => {
    expect(structurePrompt("f.pdf", "words", true)).toMatch(/Give nothing but the tables/);
    expect(structurePrompt("f.pdf", "words", false)).not.toMatch(/Give nothing but the tables/);
  });

  it("carries the name and the words", () => {
    expect(structurePrompt("Deed.pdf", "THE PAGES", false)).toMatch(/From Deed\.pdf/);
    expect(structurePrompt("Deed.pdf", "THE PAGES", false)).toMatch(/THE PAGES/);
  });
});

describe("a word split at the end of a line", () => {
  it("is mended, because Lima is asked to and may not", () => {
    expect(texts("returns at the close of employ-\nment, or earlier.")).toEqual(["returns at the close of employment, or earlier."]);
  });

  it("is left alone where the hyphen is doing real work", () => {
    expect(texts("a well-\nKnown name")).toEqual(["a well- Known name"]);
    expect(texts("the figure -\n40 degrees")).toEqual(["the figure - 40 degrees"]);
  });

  it("leaves a blank line after a list, so what follows is not swallowed by it", () => {
    expect(toMarkdown(parseMarkdown("- a point\n\n> a quotation"))).toContain("- a point\n\n> a quotation");
  });
});
