import { load, pagesOf } from "../workshop/pdf-ops";
import { ToolError } from "../workshop/types";
import { readDocx, writeDocx, type DocBlock } from "./docx";
import { readPptx, writePptx, type Slide } from "./pptx";
import { readXlsx, sheetToCsv, writeXlsx, type Cell, type Sheet } from "./xlsx";

// The six conversions between PDF and the Office formats.
//
// These are the only part of lib where having no server costs real fidelity, and the tools say so.
// Going into a PDF, the words and their shape come across and the styling does not. Coming out of
// one, the layout has to be guessed at, because a PDF records where ink went, not what it meant.

const A4 = [595.28, 841.89] as const;
const MARGIN = 56;

/** Words laid onto PDF pages, wrapped and flowed, with headings a little larger. */
export async function blocksToPdf(blocks: DocBlock[], title: string): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create();
  const body = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const italic = await doc.embedFont(StandardFonts.TimesRomanItalic);

  let page = doc.addPage([A4[0], A4[1]]);
  let y = A4[1] - MARGIN;
  const width = A4[0] - MARGIN * 2;

  const newPage = () => { page = doc.addPage([A4[0], A4[1]]); y = A4[1] - MARGIN; };

  for (const block of blocks) {
    const size = block.kind === "h1" ? 22 : block.kind === "h2" ? 17 : block.kind === "h3" ? 14 : 11.5;
    const font = block.kind.startsWith("h") || block.bold ? bold : block.italic ? italic : body;
    const indent = block.kind === "quote" || block.kind === "li" ? 18 : 0;
    const text = block.kind === "li" ? `•  ${block.text}` : block.text;
    const lines = wrap(text, font, size, width - indent);
    const leading = size * 1.45;

    if (block.kind.startsWith("h") && y < A4[1] - MARGIN) y -= leading * 0.5;
    for (const line of lines) {
      if (y - leading < MARGIN) newPage();
      page.drawText(line, { x: MARGIN + indent, y: y - size, size, font, color: rgb(0.1, 0.1, 0.1) });
      y -= leading;
    }
    y -= leading * 0.35;
  }

  doc.setTitle(title);
  doc.setCreator("lib");
  const bytes = await doc.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" });
}

/** Breaks a line to fit, by measuring it rather than by counting characters. */
export function wrap(text: string, font: { widthOfTextAtSize(t: string, s: number): number }, size: number, max: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= max) { line = next; continue; }
      if (line) out.push(line);
      // A single word too long for the line is broken rather than left to run off the page.
      if (font.widthOfTextAtSize(word, size) > max) {
        let piece = "";
        for (const ch of word) {
          if (font.widthOfTextAtSize(piece + ch, size) > max) { out.push(piece); piece = ch; }
          else piece += ch;
        }
        line = piece;
      } else line = word;
    }
    out.push(line);
  }
  return out.length ? out : [""];
}

export async function docxToPdf(file: Blob, name: string): Promise<Blob> {
  const doc = await readDocx(file);
  return blocksToPdf(doc.blocks, name.replace(/\.docx$/i, ""));
}

export async function xlsxToPdf(file: Blob, name: string): Promise<Blob> {
  const book = readXlsx(await file.arrayBuffer());
  const blocks: DocBlock[] = [];
  for (const sheet of book.sheets) {
    blocks.push({ kind: "h2", text: sheet.name });
    const rows = sheet.rows.map(row => (row ?? []).map(c => c?.value ?? "").join("   "));
    for (const row of rows) if (row.trim()) blocks.push({ kind: "p", text: row });
  }
  if (!blocks.length) throw new ToolError("That spreadsheet has nothing in it.");
  return blocksToPdf(blocks, name.replace(/\.xlsx$/i, ""));
}

export async function pptxToPdf(file: Blob, name: string): Promise<Blob> {
  const deck = readPptx(await file.arrayBuffer());
  const { PDFDocument, StandardFonts, rgb } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const body = await doc.embedFont(StandardFonts.Helvetica);
  // One landscape page a slide, which is what a deck printed out looks like.
  const W = 792, H = 594;
  for (const slide of deck.slides) {
    const page = doc.addPage([W, H]);
    let y = H - 72;
    for (const line of wrap(slide.title, bold, 26, W - 144)) {
      page.drawText(line, { x: 72, y: y - 26, size: 26, font: bold, color: rgb(0.1, 0.1, 0.1) });
      y -= 34;
    }
    y -= 20;
    for (const item of slide.body) {
      if (!item.trim()) continue;
      for (const line of wrap(`•  ${item}`, body, 15, W - 160)) {
        if (y < 60) break;
        page.drawText(line, { x: 84, y: y - 15, size: 15, font: body, color: rgb(0.2, 0.2, 0.2) });
        y -= 22;
      }
    }
  }
  doc.setTitle(name.replace(/\.pptx$/i, ""));
  const bytes = await doc.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" });
}

/** The words of a PDF, page by page, for the conversions that come out of one. */
async function pdfPages(file: Blob, range: string): Promise<{ page: number; text: string }[]> {
  const { openPdf, pageText } = await import("../books/pdf");
  const doc = await load(file, "that PDF");
  const chosen = pagesOf(doc, range).map(i => i + 1);
  const { pdf, close } = await openPdf(await file.arrayBuffer());
  try {
    const out: { page: number; text: string }[] = [];
    for (const n of chosen) out.push({ page: n, text: (await pageText(pdf, n)).trim() });
    return out;
  } finally { void close(); }
}

const hasWords = (pages: { text: string }[]) => pages.some(p => p.text.length > 20);
const NO_WORDS = "There are no words in this PDF to work from. If it is a scan, the Workshop's OCR will read it first.";

export async function pdfToDocx(file: Blob, name: string, range: string): Promise<Blob> {
  const pages = await pdfPages(file, range);
  if (!hasWords(pages)) throw new ToolError(NO_WORDS);
  const blocks: DocBlock[] = [];
  for (const { page, text } of pages) {
    for (const para of text.split(/\n\s*\n/).map(p => p.replace(/\s+/g, " ").trim()).filter(Boolean)) {
      // A short line on its own, in title case, is most likely a heading.
      const looksLikeHeading = para.length < 70 && !/[.!?]$/.test(para) && /^[A-Z0-9]/.test(para);
      blocks.push({ kind: looksLikeHeading ? "h2" : "p", text: para });
    }
    void page;
  }
  return writeDocx(blocks, name.replace(/\.pdf$/i, ""));
}

/**
 * Rows out of a PDF. Where a page's lines hold runs of two or more spaces, those gaps are taken
 * for column edges — which is how a table laid out with spacing comes back as columns rather than
 * as one long sentence per row.
 */
export function rowsFromText(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.replace(/\s+$/, "");
    if (!trimmed.trim()) continue;
    const cells = trimmed.split(/\s{2,}/).map(c => c.trim()).filter((c, i, a) => c !== "" || i < a.length - 1);
    rows.push(cells.length ? cells : [trimmed.trim()]);
  }
  return rows;
}

export async function pdfToXlsx(file: Blob, name: string, range: string): Promise<Blob> {
  const pages = await pdfPages(file, range);
  if (!hasWords(pages)) throw new ToolError(NO_WORDS);
  const sheets: Sheet[] = pages.map(({ page, text }) => ({
    name: `Page ${page}`.slice(0, 31),
    rows: rowsFromText(text).map(cells => cells.map((value): Cell => ({
      value, ...(value !== "" && !Number.isNaN(Number(value)) ? { number: true } : {}),
    }))),
  })).filter(s => s.rows.length);
  if (!sheets.length) throw new ToolError(NO_WORDS);
  void name;
  return writeXlsx({ sheets });
}

export async function pdfToPptx(file: Blob, name: string, range: string): Promise<Blob> {
  const pages = await pdfPages(file, range);
  if (!hasWords(pages)) throw new ToolError(NO_WORDS);
  const slides: Slide[] = pages.map(({ page, text }) => {
    const lines = text.split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    return { title: lines[0]?.slice(0, 90) || `Page ${page}`, body: lines.slice(1, 12) };
  });
  void name;
  return writePptx({ slides });
}

/** A spreadsheet as comma-separated values, which some things want instead. */
export async function xlsxToCsv(file: Blob): Promise<{ name: string; text: string }[]> {
  const book = readXlsx(await file.arrayBuffer());
  return book.sheets.map(s => ({ name: `${s.name}.csv`, text: sheetToCsv(s) }));
}

