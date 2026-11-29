import { bookDoc } from "./actions";
import { download } from "./download";
import { epubPages } from "./books/epub";
import { openPdf, pageText } from "./books/pdf";
import { pageAtWord } from "./lima";
import { colorName, type Book, type Highlight } from "./model";

export { download };
import { bookFile } from "./sync";

// The Print Room. Taking a few pages out of a book, the way a library's photocopier does.

export class PrintError extends Error {}

/** A page range the person typed: "12", "12-20", "4, 9, 15-18". */
export function parseRange(input: string, max: number): number[] {
  const out = new Set<number>();
  for (const part of input.split(/[,\s]+/).filter(Boolean)) {
    const span = part.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (span) {
      const [a, b] = [Number(span[1]), Number(span[2])].sort((x, y) => x - y);
      for (let n = Math.max(1, a); n <= Math.min(max, b); n++) out.add(n);
      continue;
    }
    const one = Number(part);
    if (Number.isInteger(one) && one >= 1 && one <= max) out.add(one);
  }
  return [...out].sort((a, b) => a - b);
}

/** How a range reads back, so you can see what you asked for: [1,2,3,7] becomes "1–3, 7". */
export function describeRange(pages: number[]): string {
  if (!pages.length) return "nothing";
  const parts: string[] = [];
  let start = pages[0], prev = pages[0];
  for (const n of pages.slice(1)) {
    if (n === prev + 1) { prev = n; continue; }
    parts.push(start === prev ? `${start}` : `${start}–${prev}`);
    start = prev = n;
  }
  parts.push(start === prev ? `${start}` : `${start}–${prev}`);
  return parts.join(", ");
}

/**
 * The chosen pages of a PDF, as a PDF of their own. The real pages, not a picture of them, so
 * the text in them is still text.
 */
export async function extractPages(book: Book, pages: number[]): Promise<Blob> {
  if (book.format !== "pdf" && book.format !== "scan") throw new PrintError("Only a PDF's own pages can be taken out whole.");
  if (!pages.length) throw new PrintError("Choose at least one page.");
  const blob = await bookFile(book.id);
  if (!blob) throw new PrintError("This book's file isn't on this device, and Drive isn't reachable.");

  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const source = await PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const wanted = pages.filter(n => n >= 1 && n <= source.getPageCount()).map(n => n - 1);
  if (!wanted.length) throw new PrintError("None of those pages are in this book.");
  const copied = await out.copyPages(source, wanted);
  for (const p of copied) out.addPage(p);

  out.setTitle(`${book.title} — ${describeRange(pages)}`);
  if (book.author) out.setAuthor(book.author);
  out.setCreator("lib");
  // pdf-lib hands back a plain Uint8Array; a Blob wants a view onto an ordinary ArrayBuffer.
  const bytes = await out.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" });
}

export interface Printable { title: string; subtitle: string; blocks: { heading?: string; text: string; note?: string; colour?: string; page: number }[] }

/** The words of chosen pages, laid out for printing — which is how a reflowable book is printed. */
export async function passagesToPrint(book: Book, pages: number[]): Promise<Printable> {
  if (!pages.length) throw new PrintError("Choose at least one page.");
  const wanted = new Set(pages);

  if (book.format === "epub") {
    const doc = await bookDoc(book.id);
    if (!doc) throw new PrintError("This book's text isn't on this device yet. Open it once and try again.");
    const count = (s: string) => s.match(/\S+/g)?.length ?? 0;
    const totalWords = doc.chapters.reduce((n, c) => n + c.paras.reduce((m, p) => m + count(p), 0), 0);
    const totalPages = book.pages ?? epubPages(totalWords);
    const blocks: Printable["blocks"] = [];
    let before = 0, lastChapter = "";
    for (const ch of doc.chapters) {
      for (const p of ch.paras) {
        const page = pageAtWord(before, totalWords, totalPages);
        if (wanted.has(page)) {
          blocks.push({ text: p, page, ...(ch.title !== lastChapter ? { heading: ch.title } : {}) });
          lastChapter = ch.title;
        }
        before += count(p);
      }
    }
    if (!blocks.length) throw new PrintError("There are no words on those pages.");
    return { title: book.title, subtitle: `${book.author ? `${book.author} · ` : ""}${describeRange(pages)}`, blocks };
  }

  const blob = await bookFile(book.id);
  if (!blob) throw new PrintError("This book's file isn't on this device, and Drive isn't reachable.");
  const { pdf, close } = await openPdf(await blob.arrayBuffer());
  try {
    const blocks: Printable["blocks"] = [];
    for (const n of pages) {
      if (n < 1 || n > pdf.numPages) continue;
      const text = (await pageText(pdf, n)).trim();
      if (text) blocks.push({ heading: `Page ${n}`, text, page: n });
    }
    if (!blocks.length) throw new PrintError("There are no words on those pages. They may be pictures, so print the pages themselves instead.");
    return { title: book.title, subtitle: `${book.author ? `${book.author} · ` : ""}${describeRange(pages)}`, blocks };
  } finally { void close(); }
}

/** Your highlights from one book, laid out for printing. */
export function highlightsToPrint(book: Book, highlights: Highlight[]): Printable {
  if (!highlights.length) throw new PrintError("There are no highlights in this book yet.");
  return {
    title: book.title,
    subtitle: `${book.author ? `${book.author} · ` : ""}${highlights.length} highlight${highlights.length === 1 ? "" : "s"}`,
    blocks: [...highlights]
      .sort((a, b) => a.page - b.page || a.at - b.at)
      .map(h => ({ text: h.text, page: h.page, note: h.note, colour: colorName(h.color) })),
  };
}

/** The same thing as plain words, for keeping rather than printing. */
export function printableAsText(p: Printable): string {
  const lines = [p.title, p.subtitle, ""];
  for (const b of p.blocks) {
    if (b.heading) lines.push("", b.heading, "");
    lines.push(b.text);
    if (b.note) lines.push(`  Note: ${b.note}`);
    lines.push(`  [page ${b.page}${b.colour ? `, ${b.colour.toLowerCase()}` : ""}]`, "");
  }
  return lines.join("\n");
}

