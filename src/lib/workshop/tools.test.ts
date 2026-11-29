import { describe, expect, it } from "vitest";
import { pageToLines, readyCount, toolById, TOOLS, toolsIn } from "./tools";
import { GROUPS } from "./types";

/**
 * iLovePDF's own thirty-two, by the id each is given here. Written out rather than counted, so
 * that losing one is a failing test with a name on it rather than a number going down by one.
 */
const ILOVEPDF = [
  "merge", "split", "compress", "pdf-to-word", "word-to-pdf", "pdf-to-powerpoint",
  "powerpoint-to-pdf", "pdf-to-excel", "excel-to-pdf", "edit-pdf", "pdf-to-jpg", "jpg-to-pdf",
  "sign", "watermark", "rotate", "html-to-pdf", "unlock", "protect", "organize", "pdf-to-pdfa",
  "repair", "page-numbers", "scan-to-pdf", "ocr", "compare", "redact", "crop", "remove",
  "forms", "summarise", "pdf-to-markdown", "translate",
];

describe("the bench", () => {
  it("has every one of iLovePDF's thirty-two", () => {
    expect(ILOVEPDF).toHaveLength(32);
    const here = new Set(TOOLS.map(t => t.id));
    const missing = ILOVEPDF.filter(id => !here.has(id));
    expect(missing).toEqual([]);
  });

  it("may have more of its own, but never fewer", () => {
    expect(TOOLS.length).toBeGreaterThanOrEqual(32);
  });

  it("gives every tool a name, a blurb and a group that exists", () => {
    const groups = new Set(GROUPS.map(g => g[0]));
    for (const t of TOOLS) {
      expect(t.name, t.id).toBeTruthy();
      expect(t.blurb, t.id).toBeTruthy();
      expect(groups.has(t.group), `${t.id} is in "${t.group}"`).toBe(true);
    }
  });

  it("gives every tool its own id", () => {
    expect(new Set(TOOLS.map(t => t.id)).size).toBe(TOOLS.length);
  });

  it("either does the work or says plainly that it does not yet", () => {
    for (const t of TOOLS) {
      expect(!!t.run !== !!t.soon, `${t.id} must have either a run or a note`).toBe(true);
    }
  });

  it("gives every option a starting value, so nothing begins empty by accident", () => {
    for (const t of TOOLS) {
      for (const o of t.options ?? []) {
        expect(o.value, `${t.id}.${o.id}`).toBeDefined();
        if (o.kind === "select") {
          expect((o.choices ?? []).map(c => c[0]), `${t.id}.${o.id}`).toContain(o.value);
        }
      }
    }
  });

  it("only hides an option behind another option that exists", () => {
    for (const t of TOOLS) {
      for (const o of t.options ?? []) {
        if (!o.when) continue;
        const [dependsOn, needs] = o.when;
        const other = (t.options ?? []).find(x => x.id === dependsOn);
        expect(other, `${t.id}.${o.id} waits on ${dependsOn}`).toBeDefined();
        expect((other!.choices ?? []).map(c => c[0]), `${t.id}.${o.id}`).toContain(needs);
      }
    }
  });

  it("finds a tool by its id, and nothing by a made-up one", () => {
    expect(toolById("merge")?.name).toBe("Merge PDF");
    expect(toolById("nonsense")).toBeUndefined();
  });

  it("puts every tool in exactly one group's list", () => {
    const counted = GROUPS.reduce((n, g) => n + toolsIn(g[0]).length, 0);
    expect(counted).toBe(TOOLS.length);
  });

  it("counts the ones that are ready", () => {
    expect(readyCount()).toBe(TOOLS.filter(t => !t.soon).length);
    expect(readyCount()).toBeGreaterThan(10);
  });
});

describe("words off a page", () => {
  const item = (str: string, y: number, height: number) => ({ str, transform: [1, 0, 0, height, 0, y], height });

  it("joins pieces that sit on the same line", () => {
    expect(pageToLines([item("Hello ", 700, 10), item("world", 700, 10)], false)).toEqual(["Hello world"]);
  });

  it("puts lines in reading order, top first", () => {
    expect(pageToLines([item("second", 600, 10), item("first", 700, 10)], false)).toEqual(["first", "second"]);
  });

  it("takes the larger line for a heading when Markdown is wanted", () => {
    const lines = pageToLines([item("A Title", 700, 20), item("some body text", 650, 10), item("more body text", 600, 10)], true);
    expect(lines[0]).toBe("# A Title");
    expect(lines[1]).toBe("some body text");
  });

  it("marks nothing as a heading in plain text", () => {
    const lines = pageToLines([item("A Title", 700, 20), item("body", 650, 10), item("more", 600, 10)], false);
    expect(lines.every(l => !l.startsWith("#"))).toBe(true);
  });

  it("leaves out the empty lines a page is full of", () => {
    expect(pageToLines([item("   ", 700, 10), item("real", 650, 10)], false)).toEqual(["real"]);
  });
});
