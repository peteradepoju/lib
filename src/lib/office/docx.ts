import { escapeXml } from "./xlsx";

// Documents. Reading is done by mammoth, which turns a .docx into clean HTML and is the best
// thing there is at it; writing is done by the `docx` library. What the two cannot carry between
// them is said plainly rather than lost quietly.

/**
 * A piece of a document.
 *
 * A table keeps `text` as well as its rows — the first row joined up — so that anything written
 * against the older shape of this type still reads something sensible rather than nothing.
 */
export type DocBlock =
  | { kind: "h1" | "h2" | "h3" | "p" | "li" | "quote"; text: string; bold?: boolean; italic?: boolean; rows?: undefined }
  | { kind: "table"; rows: string[][]; text: string; bold?: boolean; italic?: boolean };
export interface Doc { blocks: DocBlock[]; warnings: string[] }

export class DocError extends Error {}

/** What a .docx holds that cannot survive being read in and written back out. */
export const LOSSES = [
  ["w:ins", "tracked insertions"],
  ["w:del", "tracked deletions"],
  ["w:comment", "comments"],
  ["w:footnoteReference", "footnotes"],
  ["w:endnoteReference", "endnotes"],
  ["w:sectPr", "page setup and sections"],
  ["w:headerReference", "headers"],
  ["w:footerReference", "footers"],
] as const;

/** Looks inside the file for the things that will not come back, so the Study can warn first. */
export function lossesIn(xml: string): string[] {
  const found: string[] = [];
  for (const [tag, what] of LOSSES) {
    if (new RegExp(`<${tag}\\b`).test(xml) && !found.includes(what)) found.push(what);
  }
  return found;
}

/** mammoth's HTML, turned into the blocks the Study edits and writes back. */
export function blocksFromHtml(html: string): DocBlock[] {
  const blocks: DocBlock[] = [];
  const strip = (s: string) =>
    s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/\s+/g, " ").trim();

  // A table's cells are themselves paragraphs, so the table has to come out before the sweep below
  // reaches them — otherwise every cell arrives as a loose line and the table is gone. Each one is
  // set aside and a marker left in its place, so the blocks still come back in the order they were.
  const tables: string[][][] = [];
  html = html.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_, body: string) => {
    const rows = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map(r => [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => strip(c[1])))
      .filter(r => r.length);
    if (!rows.length) return "";
    tables.push(rows);
    return `<p>\u0000${tables.length - 1}\u0000</p>`;
  });

  const re = /<(h1|h2|h3|h4|h5|h6|p|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const tag = m[1].toLowerCase();
    const inner = m[2];
    const text = strip(inner);
    if (!text) continue;
    const marker = /^\u0000(\d+)\u0000$/.exec(text);
    if (marker) {
      const rows = tables[Number(marker[1])];
      blocks.push({ kind: "table", rows, text: rows[0].join(" | ") });
      continue;
    }
    const kind: DocBlock["kind"] = tag === "li" ? "li"
      : tag === "blockquote" ? "quote"
      : tag === "p" ? "p"
      : tag === "h1" ? "h1" : tag === "h2" ? "h2" : "h3";
    blocks.push({
      kind, text,
      ...(/<(strong|b)\b/i.test(inner) ? { bold: true } : {}),
      ...(/<(em|i)\b/i.test(inner) ? { italic: true } : {}),
    });
  }
  return blocks;
}

/** The blocks as HTML again, for showing and editing. */
export function htmlFromBlocks(blocks: DocBlock[]): string {
  return blocks.map(b => {
    if (b.kind === "table") {
      const row = (cells: string[], tag: "td" | "th") =>
        `<tr>${cells.map(c => `<${tag}>${escapeXml(c)}</${tag}>`).join("")}</tr>`;
      const [head, ...rest] = b.rows;
      return `<table>${row(head, "th")}${rest.map(r => row(r, "td")).join("")}</table>`;
    }
    const inner = `${b.bold ? "<strong>" : ""}${b.italic ? "<em>" : ""}${escapeXml(b.text)}${b.italic ? "</em>" : ""}${b.bold ? "</strong>" : ""}`;
    const tag = b.kind === "quote" ? "blockquote" : b.kind;
    return `<${tag}>${inner}</${tag}>`;
  }).join("\n");
}

/** And as plain words, for a conversion that only wants the words. */
export const textFromBlocks = (blocks: DocBlock[]) =>
  blocks.map(b => (b.kind === "li" ? `• ${b.text}` : b.text)).join("\n\n");

/** Writes a .docx, keeping the headings, the lists and the quotes. */
export async function writeDocx(blocks: DocBlock[], title?: string): Promise<Blob> {
  const {
    AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
  } = await import("docx");
  const paragraphs = blocks.map(b => {
    if (b.kind === "table") {
      // The first row is the header: bold, and repeated if the table runs over a page.
      return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: b.rows.map((row, i) => new TableRow({
          tableHeader: i === 0,
          children: row.map(cell => new TableCell({
            children: [new Paragraph({ children: [new TextRun({ text: cell, bold: i === 0 })] })],
          })),
        })),
      });
    }
    const run = new TextRun({ text: b.text, bold: b.bold, italics: b.italic });
    if (b.kind === "h1") return new Paragraph({ children: [run], heading: HeadingLevel.HEADING_1 });
    if (b.kind === "h2") return new Paragraph({ children: [run], heading: HeadingLevel.HEADING_2 });
    if (b.kind === "h3") return new Paragraph({ children: [run], heading: HeadingLevel.HEADING_3 });
    if (b.kind === "li") return new Paragraph({ children: [run], bullet: { level: 0 } });
    if (b.kind === "quote") return new Paragraph({ children: [run], indent: { left: 720 }, alignment: AlignmentType.LEFT });
    return new Paragraph({ children: [run] });
  });
  const doc = new Document({
    title: title ?? "Document",
    creator: "lib",
    sections: [{ children: paragraphs.length ? paragraphs : [new Paragraph({ children: [new TextRun("")] })] }],
  });
  const blob = await Packer.toBlob(doc);
  return blob;
}

/** Reads a .docx into blocks, and says what it had to leave behind. */
export async function readDocx(file: Blob): Promise<Doc> {
  const buffer = await file.arrayBuffer();
  let html = "";
  const warnings: string[] = [];
  try {
    const mammoth = await import("mammoth");
    const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
    html = result.value;
    for (const m of result.messages ?? []) if (m.message) warnings.push(m.message);
  } catch {
    throw new DocError("That file could not be read as a Word document. It may be the older .doc form, which lib cannot open.");
  }
  const blocks = blocksFromHtml(html);
  if (!blocks.length) throw new DocError("That document has no text in it that lib can read.");

  // Look in the raw XML for what the round trip will not carry.
  try {
    const { unzipSync } = await import("fflate");
    const files = unzipSync(new Uint8Array(buffer));
    const body = files["word/document.xml"];
    if (body) {
      const lost = lossesIn(new TextDecoder().decode(body));
      for (const what of lost) warnings.push(`This document has ${what}, which will not survive being saved from here.`);
    }
  } catch { /* if it cannot be looked into, the warning is simply not given */ }

  return { blocks, warnings: [...new Set(warnings)] };
}
