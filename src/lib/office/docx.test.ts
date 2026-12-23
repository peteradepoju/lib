import { describe, expect, it } from "vitest";
import { blocksFromHtml, htmlFromBlocks } from "./docx";


describe("a table in a Word document", () => {
  const HTML = "<h1>Costs</h1><table><tr><th>Item</th><th>Cost</th></tr>"
    + "<tr><td><p>Seats</p></td><td><p>1,440.00</p></td></tr></table><p>After it.</p>";

  it("comes back whole, instead of one loose line per cell", () => {
    const blocks = blocksFromHtml(HTML);
    expect(blocks.map(b => b.kind)).toEqual(["h1", "table", "p"]);
    expect(blocks[1].rows).toEqual([["Item", "Cost"], ["Seats", "1,440.00"]]);
  });

  it("keeps its place in the document", () => {
    expect(blocksFromHtml(HTML)[2].text).toBe("After it.");
  });

  it("survives being shown and read again", () => {
    const once = blocksFromHtml(HTML);
    expect(blocksFromHtml(htmlFromBlocks(once))).toEqual(once);
  });

  it("is left out when it holds nothing", () => {
    expect(blocksFromHtml("<table></table><p>Only this.</p>").map(b => b.kind)).toEqual(["p"]);
  });

  it("does not disturb a document that has no table in it", () => {
    expect(blocksFromHtml("<h1>A</h1><p>B</p><ul><li>C</li></ul>").map(b => b.kind)).toEqual(["h1", "p", "li"]);
  });
});
