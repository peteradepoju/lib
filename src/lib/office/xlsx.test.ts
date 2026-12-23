import { describe, expect, it } from "vitest";
import { columnName, columnOf, escapeXml, readXlsx, rowOf, SheetError, sheetToCsv, widthOf, writeXlsx, type Workbook } from "./xlsx";

const book = (): Workbook => ({
  sheets: [{
    name: "Books",
    rows: [
      [{ value: "Title" }, { value: "Year" }, { value: "Rating" }],
      [{ value: "Confessions" }, { value: "397", number: true }, { value: "5", number: true }],
      [{ value: 'Hello, "friend"' }, { value: "1559", number: true }, { value: "4", number: true }],
      [{ value: "Total" }, { value: "", formula: "SUM(B2:B3)" }],
    ],
  }],
});

describe("columns and rows", () => {
  it("reads a column letter as a number", () => {
    expect(columnOf("A1")).toBe(0);
    expect(columnOf("Z9")).toBe(25);
    expect(columnOf("AA1")).toBe(26);
    expect(columnOf("BC12")).toBe(54);
  });

  it("writes one back again", () => {
    for (const i of [0, 25, 26, 54, 701, 702]) expect(columnOf(`${columnName(i)}1`)).toBe(i);
  });

  it("reads the row number", () => {
    expect(rowOf("A1")).toBe(0);
    expect(rowOf("AA120")).toBe(119);
  });
});

describe("writing a workbook and reading it back", () => {
  it("round-trips everything that was put in", async () => {
    const blob = writeXlsx(book());
    const back = readXlsx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.sheets).toHaveLength(1);
    expect(back.sheets[0].name).toBe("Books");
    const rows = back.sheets[0].rows;
    expect(rows[0].map(c => c.value)).toEqual(["Title", "Year", "Rating"]);
    expect(rows[1][0].value).toBe("Confessions");
    expect(rows[1][1].value).toBe("397");
  });

  it("keeps a string that has quotes and commas in it exactly", async () => {
    const blob = writeXlsx(book());
    const back = readXlsx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.sheets[0].rows[2][0].value).toBe('Hello, "friend"');
  });

  it("keeps a formula as a formula", async () => {
    const blob = writeXlsx(book());
    const back = readXlsx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.sheets[0].rows[3][1].formula).toBe("SUM(B2:B3)");
  });

  it("keeps several sheets, in order", async () => {
    const blob = writeXlsx({ sheets: [
      { name: "First", rows: [[{ value: "a" }]] },
      { name: "Second", rows: [[{ value: "b" }]] },
    ] });
    const back = readXlsx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.sheets.map(s => s.name)).toEqual(["First", "Second"]);
    expect(back.sheets[1].rows[0][0].value).toBe("b");
  });

  it("keeps a gap in the middle of a row as a gap", async () => {
    const blob = writeXlsx({ sheets: [{ name: "S", rows: [[{ value: "a" }, { value: "" }, { value: "c" }]] }] });
    const back = readXlsx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.sheets[0].rows[0][2].value).toBe("c");
  });

  it("refuses to write a workbook with no sheets", () => {
    expect(() => writeXlsx({ sheets: [] })).toThrow(SheetError);
  });

  it("says plainly when a file is not a spreadsheet", () => {
    expect(() => readXlsx(new TextEncoder().encode("this is not a zip"))).toThrow(SheetError);
  });

  it("trims a sheet name to what the format allows", async () => {
    const blob = writeXlsx({ sheets: [{ name: "x".repeat(60), rows: [[{ value: "a" }]] }] });
    const back = readXlsx(new Uint8Array(await blob.arrayBuffer()));
    expect(back.sheets[0].name.length).toBeLessThanOrEqual(31);
  });
});

describe("the small parts", () => {
  it("escapes what XML cannot carry, and drops what it cannot carry at all", () => {
    expect(escapeXml('a & b < c > "d"')).toBe("a &amp; b &lt; c &gt; &quot;d&quot;");
    expect(escapeXml("clean\u0000text")).toBe("cleantext");
  });

  it("measures a sheet by its widest row", () => {
    expect(widthOf({ name: "s", rows: [[{ value: "a" }], [{ value: "a" }, { value: "b" }, { value: "c" }]] })).toBe(3);
  });

  it("writes a sheet out as comma-separated values, quoting what needs it", () => {
    const csv = sheetToCsv({ name: "s", rows: [[{ value: "a,b" }, { value: "plain" }], [{ value: 'say "hi"' }]] });
    expect(csv.split("\n")[0]).toBe('"a,b",plain');
    expect(csv.split("\n")[1]).toBe('"say ""hi""",');
  });
});

describe("the stylesheet Excel insists on", () => {
  const parts = async () => {
    const { unzipSync } = await import("fflate");
    const bytes = new Uint8Array(await writeXlsx({ sheets: [{ name: "S", rows: [[{ value: "a" }]] }] }).arrayBuffer());
    return unzipSync(bytes);
  };
  const styles = async () => new TextDecoder().decode((await parts())["xl/styles.xml"]);

  it("keeps both reserved fills, or Excel calls the workbook corrupt", async () => {
    const xml = await styles();
    expect(xml).toContain('<fills count="2">');
    expect(xml).toContain('patternType="none"');
    expect(xml).toContain('patternType="gray125"');
  });

  it("names the default cell style every cell inherits", async () => {
    expect(await styles()).toContain('<cellStyle name="Normal" xfId="0" builtinId="0"/>');
  });

  it("gives its formats explicit ids rather than leaving them to be guessed", async () => {
    expect(await styles()).toContain('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');
  });

  it("points every relationship at a part that is in the file", async () => {
    const files = await parts();
    for (const path of Object.keys(files)) {
      if (!path.endsWith(".rels")) continue;
      const base = path === "_rels/.rels" ? "" : path.slice(0, path.indexOf("/_rels/"));
      for (const [, target] of new TextDecoder().decode(files[path]).matchAll(/Target="([^"]+)"/g)) {
        const out: string[] = [];
        for (const p of `${base}/${target}`.split("/")) p === ".." ? out.pop() : p && p !== "." && out.push(p);
        expect(Object.keys(files), `${path} -> ${target}`).toContain(out.join("/"));
      }
    }
  });
});
