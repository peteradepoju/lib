import { strToU8, unzipSync, zipSync } from "fflate";

// Spreadsheets, read and written here rather than by a library.
//
// SheetJS is the obvious choice and the one most apps reach for, but the build published to npm
// is years behind and carries a known prototype-pollution hole, and this reads files other people
// made. An .xlsx is a zip of XML; the part that matters is small enough to do properly.

export interface Cell {
  /** What was typed, or what the formula worked out to. */
  value: string;
  /** The formula itself, without its leading "=", when the cell holds one. */
  formula?: string;
  /** Numbers are kept as numbers so they are still numbers when written back. */
  number?: boolean;
}

export interface Sheet { name: string; rows: Cell[][] }
export interface Workbook { sheets: Sheet[] }

export class SheetError extends Error {}

const decoder = new TextDecoder();
const text = (files: Record<string, Uint8Array>, path: string) => (files[path] ? decoder.decode(files[path]) : "");

/** Letters to a column number: A is 0, Z is 25, AA is 26. */
export function columnOf(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** And back again, for writing. */
export function columnName(index: number): string {
  let n = index + 1, out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export const rowOf = (ref: string): number => Number(ref.match(/\d+$/)?.[0] ?? "1") - 1;

const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");

export const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    // Characters XML simply cannot carry, which a pasted cell sometimes contains.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

/** The strings a workbook keeps in one place and points at from its cells. */
function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const si of xml.match(/<si\b[\s\S]*?<\/si>/g) ?? []) {
    // A single run, or several when part of the text was styled differently.
    const parts = [...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => unescapeXml(m[1]));
    out.push(parts.join(""));
  }
  return out;
}

export function readXlsx(data: ArrayBuffer | Uint8Array): Workbook {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(data instanceof Uint8Array ? data : new Uint8Array(data)); }
  catch { throw new SheetError("That file is not a spreadsheet lib can read."); }

  const workbook = text(files, "xl/workbook.xml");
  if (!workbook) throw new SheetError("That file is not an .xlsx spreadsheet.");
  const strings = sharedStrings(text(files, "xl/sharedStrings.xml"));

  // Sheet names in order, and which file each one's contents live in.
  const rels = text(files, "xl/_rels/workbook.xml.rels");
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
    target.set(m[1], m[2].replace(/^\/?xl\//, "").replace(/^\//, ""));
  }

  const sheets: Sheet[] = [];
  const named = [...workbook.matchAll(/<sheet\b[^>]*\/?>/g)].map(m => m[0]);
  named.forEach((tag, i) => {
    const name = unescapeXml(tag.match(/name="([^"]*)"/)?.[1] ?? `Sheet ${i + 1}`);
    const id = tag.match(/r:id="([^"]+)"/)?.[1];
    const path = (id && target.get(id)) || `worksheets/sheet${i + 1}.xml`;
    const xml = text(files, `xl/${path}`);
    sheets.push({ name, rows: xml ? readSheet(xml, strings) : [] });
  });

  if (!sheets.length) throw new SheetError("That spreadsheet has no sheets in it.");
  return { sheets };
}

function readSheet(xml: string, strings: string[]): Cell[][] {
  const rows: Cell[][] = [];
  for (const rowXml of xml.match(/<row\b[\s\S]*?(?:\/>|<\/row>)/g) ?? []) {
    const rowIndex = Number(rowXml.match(/\br="(\d+)"/)?.[1] ?? rows.length + 1) - 1;
    const cells: Cell[] = [];
    for (const cellXml of rowXml.match(/<c\b[\s\S]*?(?:\/>|<\/c>)/g) ?? []) {
      const ref = cellXml.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = cellXml.match(/\bt="([^"]+)"/)?.[1] ?? "n";
      const formula = cellXml.match(/<f[^>]*>([\s\S]*?)<\/f>/)?.[1];
      const raw = cellXml.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1];
      const inline = cellXml.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/)?.[1];

      let value = "";
      if (type === "s" && raw !== undefined) value = strings[Number(raw)] ?? "";
      else if (type === "inlineStr" && inline !== undefined) value = unescapeXml(inline);
      else if (type === "b" && raw !== undefined) value = raw === "1" ? "TRUE" : "FALSE";
      else if (raw !== undefined) value = unescapeXml(raw);

      const cell: Cell = { value, ...(formula ? { formula: unescapeXml(formula) } : {}), ...(type === "n" && raw !== undefined ? { number: true } : {}) };
      if (ref) cells[columnOf(ref)] = cell;
      else cells.push(cell);
    }
    for (let i = 0; i < cells.length; i++) cells[i] ??= { value: "" };
    rows[rowIndex] = cells;
  }
  for (let i = 0; i < rows.length; i++) rows[i] ??= [];
  return rows;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
__SHEETS__
<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

/** A workbook written back out, keeping the values, the formulas and the sheet names. */
export function writeXlsx(book: Workbook): Blob {
  if (!book.sheets.length) throw new SheetError("A spreadsheet needs at least one sheet.");

  // Every string goes in the shared table, as Excel itself does.
  const strings: string[] = [];
  const indexOf = new Map<string, number>();
  const intern = (s: string) => {
    let i = indexOf.get(s);
    if (i === undefined) { i = strings.length; strings.push(s); indexOf.set(s, i); }
    return i;
  };

  const sheetXml = book.sheets.map(sheet => {
    const rows = sheet.rows.map((cells, r) => {
      const written = (cells ?? []).map((cell, c) => {
        if (!cell || (!cell.value && !cell.formula)) return "";
        const ref = `${columnName(c)}${r + 1}`;
        const f = cell.formula ? `<f>${escapeXml(cell.formula)}</f>` : "";
        const looksNumeric = cell.number || (cell.value !== "" && !Number.isNaN(Number(cell.value)));
        if (looksNumeric) return `<c r="${ref}">${f}<v>${escapeXml(cell.value)}</v></c>`;
        return `<c r="${ref}" t="s">${f}<v>${intern(cell.value)}</v></c>`;
      }).join("");
      return written ? `<row r="${r + 1}">${written}</row>` : "";
    }).join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  });

  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(CONTENT_TYPES.replace("__SHEETS__",
      book.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("\n"))),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${
      book.sheets.map((s, i) => `<sheet name="${escapeXml(s.name.slice(0, 31) || `Sheet${i + 1}`)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")
    }</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
      book.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")
    }<Relationship Id="rIdStrings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    // Excel insists on two fills, whatever the file uses: index 0 "none" and index 1 "gray125" are
    // reserved, and a stylesheet with only one of them is reported as a corrupt workbook. The
    // "Normal" cell style is the default every cell inherits, and openpyxl warns when it is absent.
    "xl/styles.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
  };
  book.sheets.forEach((_, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml[i]); });
  files["xl/sharedStrings.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${
    strings.map(s => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join("")
  }</sst>`);

  const zipped = zipSync(files);
  return new Blob([zipped.slice().buffer as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/** The widest row, so a grid knows how many columns to draw. */
export const widthOf = (sheet: Sheet) => sheet.rows.reduce((n, r) => Math.max(n, (r ?? []).length), 1);

/** A sheet as comma-separated values, which is what most things want it as. */
export function sheetToCsv(sheet: Sheet): string {
  const width = widthOf(sheet);
  return sheet.rows.map(row =>
    Array.from({ length: width }, (_, c) => {
      const v = (row ?? [])[c]?.value ?? "";
      return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    }).join(","),
  ).join("\n");
}
