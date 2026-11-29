import type { PDFDocument, PDFPage } from "@cantoo/pdf-lib";
import { openPdf } from "../books/pdf";
import { parseRange } from "../print";
import { ToolError } from "./types";

// The work itself, on the PDFs. pdf-lib copies real pages between documents, so a page that comes
// out of a book is the page, not a picture of it — the words in it are still words.

export async function lib() {
  return import("@cantoo/pdf-lib");
}

/** Opens a PDF for working on. */
export async function load(blob: Blob, name = "that file") {
  const { PDFDocument } = await lib();
  try {
    return await PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false });
  } catch {
    throw new ToolError(`${name} could not be opened. It may be damaged, or locked with a password.`);
  }
}

export async function save(doc: PDFDocument): Promise<Blob> {
  doc.setProducer("lib");
  doc.setModificationDate(new Date());
  const bytes = await doc.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" });
}

/** The pages a person asked for, as indexes, checked against the document. */
export function pagesOf(doc: PDFDocument, range: string, whenEmpty: "all" | "none" = "all"): number[] {
  const count = doc.getPageCount();
  const clean = range.trim();
  if (!clean) return whenEmpty === "all" ? Array.from({ length: count }, (_, i) => i) : [];
  const chosen = parseRange(clean, count).map(n => n - 1);
  if (!chosen.length) throw new ToolError(`None of those pages are in a document of ${count}.`);
  return chosen;
}

/** A new document holding the chosen pages of another, in the order given. */
export async function take(doc: PDFDocument, indexes: number[]): Promise<PDFDocument> {
  const { PDFDocument } = await lib();
  const out = await PDFDocument.create();
  const copied = await out.copyPages(doc, indexes);
  for (const p of copied) out.addPage(p);
  carryTitle(doc, out);
  return out;
}

export function carryTitle(from: PDFDocument, to: PDFDocument) {
  try {
    const title = from.getTitle();
    if (title) to.setTitle(title);
    const author = from.getAuthor();
    if (author) to.setAuthor(author);
  } catch { /* some documents have no information at all */ }
}

/** Degrees, as pdf-lib wants them: a multiple of 90, between 0 and 270. */
export const turn = (page: PDFPage, degrees: number) => {
  const current = page.getRotation().angle;
  return (((current + degrees) % 360) + 360) % 360;
};

/**
 * Every page drawn to a picture, at a chosen width. Used for turning a PDF into images, and for
 * squeezing a scanned one, where the pages are pictures already.
 */
export async function renderPages(
  blob: Blob,
  opts: { width?: number; quality?: number; type?: "image/jpeg" | "image/png"; pages?: number[] },
  progress?: (done: number, total: number) => void,
): Promise<{ page: number; blob: Blob; width: number; height: number }[]> {
  const { pdf, close } = await openPdf(await blob.arrayBuffer());
  try {
    const wanted = opts.pages?.length ? opts.pages : Array.from({ length: pdf.numPages }, (_, i) => i + 1);
    const out: { page: number; blob: Blob; width: number; height: number }[] = [];
    for (const [i, n] of wanted.entries()) {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = opts.width ? opts.width / base.width : 1.5;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d")!;
      // White behind: a PDF page is transparent, and a JPEG with no background goes black.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, viewport }).promise;
      const picture = await new Promise<Blob | null>(r => canvas.toBlob(r, opts.type ?? "image/jpeg", opts.quality ?? 0.85));
      if (picture) out.push({ page: n, blob: picture, width: canvas.width, height: canvas.height });
      canvas.width = 0; canvas.height = 0;
      progress?.(i + 1, wanted.length);
    }
    return out;
  } finally { void close(); }
}

/** Pictures bound into a PDF, one to a page, each page the size of its picture. */
export async function picturesToPdf(
  pictures: { blob: Blob; width?: number; height?: number }[],
  fit: "page" | "a4" = "page",
): Promise<Blob> {
  const { PDFDocument } = await lib();
  const doc = await PDFDocument.create();
  const A4 = [595.28, 841.89] as const;
  for (const picture of pictures) {
    const bytes = new Uint8Array(await picture.blob.arrayBuffer());
    const type = picture.blob.type || "";
    const image = /png/i.test(type) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes).catch(() => doc.embedPng(bytes));
    if (fit === "a4") {
      const page = doc.addPage([A4[0], A4[1]]);
      const scale = Math.min((A4[0] - 40) / image.width, (A4[1] - 40) / image.height);
      const w = image.width * scale, h = image.height * scale;
      page.drawImage(image, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
    } else {
      const page = doc.addPage([image.width, image.height]);
      page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    }
  }
  doc.setCreator("lib");
  const out = await doc.save();
  return new Blob([out.slice().buffer as ArrayBuffer], { type: "application/pdf" });
}

